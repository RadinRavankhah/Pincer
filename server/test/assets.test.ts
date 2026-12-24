import {
  copyFileSync,
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'
import { type Asset, makeLook, newId, type Project } from '@pincer/shared'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { assetFromProbe } from '../src/services/assetService'
import { probeFile } from '../src/services/ffprobe'
import { generateAudio, generateImage, generateVideo, multipartFile } from './helpers/media'
import { waitFor } from './helpers/poll'
import { authHeaders, startTestServer, type TestServer, tickingClock } from './helpers/server'

let fixturesDir = ''
let fullClip = ''
let smallClip = ''
let silentClip = ''
let longClip = ''
let audioFile = ''
let imageFile = ''
let junkFile = ''
let emptyFile = ''

let server: TestServer

beforeAll(() => {
  fixturesDir = mkdtempSync(join(tmpdir(), 'pincer-asset-fixtures-'))
  fullClip = generateVideo(fixturesDir, {
    width: 1920,
    height: 1080,
    duration: 1,
    fps: 30,
    name: 'full.mp4',
  })
  smallClip = generateVideo(fixturesDir, {
    width: 320,
    height: 180,
    duration: 1,
    fps: 30,
    name: 'small.mp4',
  })
  silentClip = generateVideo(fixturesDir, {
    width: 320,
    height: 180,
    duration: 0.8,
    fps: 30,
    withAudio: false,
    name: 'silent.mp4',
  })
  longClip = generateVideo(fixturesDir, { width: 1280, height: 720, duration: 6, name: 'long.mp4' })
  audioFile = generateAudio(fixturesDir, { duration: 1.2, name: 'music.m4a' })
  imageFile = generateImage(fixturesDir, 'still.png')
  junkFile = join(fixturesDir, 'bad.mp4')
  writeFileSync(junkFile, 'this is definitely not a video', 'utf8')
  emptyFile = join(fixturesDir, 'empty.mp4')
  writeFileSync(emptyFile, '')
})

afterAll(() => {
  rmSync(fixturesDir, { recursive: true, force: true })
})

beforeEach(async () => {
  server = await startTestServer({ now: tickingClock() })
})

afterEach(async () => {
  await server.close()
})

function projectDir(srv: TestServer, id: string): string {
  for (const entry of readdirSync(srv.projectsDir)) {
    const dir = join(srv.projectsDir, entry)
    try {
      const doc = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as { id?: string }
      if (doc.id === id) return dir
    } catch {
      // not a project folder
    }
  }
  throw new Error(`project dir not found for ${id}`)
}

async function uploadClip(
  projectId: string,
  filePath: string,
  fileName: string = basename(filePath),
): Promise<{ asset: Asset; rev: number }> {
  const mp = multipartFile(filePath, { fileName })
  const res = await server.api('POST', `/api/projects/${projectId}/assets`, mp.payload, mp.headers)
  expect(res.statusCode, res.raw).toBe(201)
  return res.body as unknown as { asset: Asset; rev: number }
}

async function getProject(id: string): Promise<Project> {
  const res = await server.api('GET', `/api/projects/${id}`)
  expect(res.statusCode).toBe(200)
  return res.body as unknown as Project
}

function waitForAsset(
  projectId: string,
  assetId: string,
  predicate: (asset: Asset) => boolean,
): Promise<Asset> {
  return waitFor(
    async () => {
      const res = await server.api('GET', `/api/projects/${projectId}`)
      if (res.statusCode !== 200) return null
      const project = res.body as unknown as Project
      const asset = project.assets.find((candidate) => candidate.id === assetId)
      return asset && predicate(asset) ? asset : null
    },
    { label: `asset ${assetId} condition`, timeoutMs: 45_000 },
  )
}

function rawGet(url: string, headers: Record<string, string> = {}) {
  return server.app.inject({ method: 'GET', url, headers: { ...authHeaders(), ...headers } })
}

describe('asset import & background media jobs', () => {
  it('imports a 1080p clip and builds its proxy and filmstrip in the background', async () => {
    const project = await server.createProject('Import test')
    const { asset, rev } = await uploadClip(project.id, fullClip)

    expect(asset.id).toMatch(/^a_[a-z0-9]{10}$/)
    expect(asset).toMatchObject({
      kind: 'video',
      name: 'full.mp4',
      file: 'media/full.mp4',
      sizeBytes: statSync(fullClip).size,
      width: 1920,
      height: 1080,
      fps: 30,
      hasAudio: true,
    })
    expect(asset.duration).toBeGreaterThan(0.9)
    expect(asset.duration).toBeLessThan(1.2)
    expect(asset.proxy).toEqual({ state: 'pending' })
    expect(asset.sprite).toEqual({ state: 'pending', cols: 10, rows: 1 })
    expect(asset.waveform).toEqual({ state: 'pending' })
    expect(rev).toBe(1)

    const dir = projectDir(server, project.id)
    const stored = join(dir, 'media', 'full.mp4')
    expect(existsSync(stored)).toBe(true)
    expect(readFileSync(stored).equals(readFileSync(fullClip))).toBe(true)
    expect(readdirSync(join(dir, 'media'))).toEqual(['full.mp4'])

    const ready = await waitForAsset(
      project.id,
      asset.id,
      (candidate) =>
        candidate.proxy.state === 'ready' &&
        candidate.sprite.state === 'ready' &&
        candidate.waveform.state === 'ready',
    )
    expect(ready.waveform).toMatchObject({ state: 'ready' })
    expect(ready.proxy.file).toBe(`.cache/proxies/${asset.id}.mp4`)
    expect(ready.sprite).toEqual({
      state: 'ready',
      cols: 10,
      rows: 1,
      file: `.cache/sprites/${asset.id}.jpg`,
    })

    const proxyPath = join(dir, '.cache', 'proxies', `${asset.id}.mp4`)
    expect(existsSync(proxyPath)).toBe(true)
    const proxyInfo = await probeFile(proxyPath)
    expect(proxyInfo).toMatchObject({ kind: 'video', width: 1280, height: 720, hasAudio: true })

    const sprite = await rawGet(`/api/projects/${project.id}/assets/${asset.id}/sprite`)
    expect(sprite.statusCode).toBe(200)
    expect(sprite.headers['content-type']).toBe('image/jpeg')
    expect(sprite.rawPayload[0]).toBe(0xff)
    expect(sprite.rawPayload[1]).toBe(0xd8)
  })

  it('imports audio and image assets with the right kinds and lazy artifacts', async () => {
    const project = await server.createProject('Audio and image')

    const audio = await uploadClip(project.id, audioFile, 'music.m4a')
    expect(audio.asset).toMatchObject({
      kind: 'audio',
      name: 'music.m4a',
      width: 0,
      height: 0,
      fps: 0,
      hasAudio: true,
    })
    expect(audio.asset.proxy.state).toBe('none')
    expect(audio.asset.sprite.state).toBe('none')
    expect(audio.asset.waveform.state).toBe('pending')

    const readyAudio = await waitForAsset(
      project.id,
      audio.asset.id,
      (candidate) => candidate.waveform.state === 'ready',
    )
    expect(readyAudio.waveform.file).toBe(`.cache/waveforms/${audio.asset.id}.json`)

    const wave = await server.api(
      'GET',
      `/api/projects/${project.id}/assets/${audio.asset.id}/waveform`,
    )
    expect(wave.statusCode).toBe(200)
    const peaks = wave.body.peaks as number[]
    expect(peaks).toHaveLength(400)
    expect(Math.max(...peaks)).toBe(1)

    const audioProxy = await server.api(
      'GET',
      `/api/projects/${project.id}/assets/${audio.asset.id}/proxy`,
    )
    expect(audioProxy.statusCode).toBe(404)
    expect(audioProxy.body.error).toBe('proxy_unavailable')
    const audioSprite = await server.api(
      'GET',
      `/api/projects/${project.id}/assets/${audio.asset.id}/sprite`,
    )
    expect(audioSprite.body.error).toBe('sprite_unavailable')

    const image = await uploadClip(project.id, imageFile, 'still.png')
    expect(image.asset).toMatchObject({
      kind: 'image',
      width: 160,
      height: 90,
      fps: 0,
      hasAudio: false,
      duration: 0,
    })
    expect(image.asset.proxy.state).toBe('none')
    expect(image.asset.sprite.state).toBe('none')
    expect(image.asset.waveform.state).toBe('none')
    const imageFileResponse = await rawGet(
      `/api/projects/${project.id}/assets/${image.asset.id}/file`,
    )
    expect(imageFileResponse.statusCode).toBe(200)
    expect(imageFileResponse.headers['content-type']).toBe('image/png')
    expect(imageFileResponse.rawPayload.equals(readFileSync(imageFile))).toBe(true)
    const imageWave = await server.api(
      'GET',
      `/api/projects/${project.id}/assets/${image.asset.id}/waveform`,
    )
    expect(imageWave.body.error).toBe('waveform_unavailable')
  })

  it('uniquifies duplicate file names instead of overwriting', async () => {
    const project = await server.createProject('Duplicates')
    const first = await uploadClip(project.id, silentClip, 'dup.mp4')
    const second = await uploadClip(project.id, silentClip, 'dup.mp4')
    expect(first.asset.file).toBe('media/dup.mp4')
    expect(second.asset.file).toBe('media/dup-2.mp4')
    expect(first.asset.name).toBe('dup.mp4')
    expect(second.asset.name).toBe('dup-2.mp4')
    const dir = projectDir(server, project.id)
    expect(existsSync(join(dir, 'media', 'dup.mp4'))).toBe(true)
    expect(existsSync(join(dir, 'media', 'dup-2.mp4'))).toBe(true)
  })

  it('rejects unreadable, empty, missing and oversized uploads without leftovers', async () => {
    const project = await server.createProject('Bad uploads')
    const dir = projectDir(server, project.id)

    const junk = multipartFile(junkFile, { fileName: 'bad.mp4' })
    const junkRes = await server.api(
      'POST',
      `/api/projects/${project.id}/assets`,
      junk.payload,
      junk.headers,
    )
    expect(junkRes.statusCode).toBe(400)
    expect(junkRes.body.error).toBe('unreadable_media')

    const empty = multipartFile(emptyFile, { fileName: 'empty.mp4' })
    const emptyRes = await server.api(
      'POST',
      `/api/projects/${project.id}/assets`,
      empty.payload,
      empty.headers,
    )
    expect(emptyRes.statusCode).toBe(400)
    expect(emptyRes.body.error).toBe('empty_file')

    const notMultipart = await server.api('POST', `/api/projects/${project.id}/assets`, {
      hello: 'world',
    })
    expect(notMultipart.statusCode).toBe(400)
    expect(notMultipart.body.error).toBe('no_file')

    const wrongField = multipartFile(smallClip, { fieldName: 'video' })
    const wrongFieldRes = await server.api(
      'POST',
      `/api/projects/${project.id}/assets`,
      wrongField.payload,
      wrongField.headers,
    )
    expect(wrongFieldRes.statusCode).toBe(400)
    expect(wrongFieldRes.body.error).toBe('no_file')

    const missingProject = multipartFile(smallClip)
    const missingRes = await server.api(
      'POST',
      '/api/projects/p_missing000/assets',
      missingProject.payload,
      missingProject.headers,
    )
    expect(missingRes.statusCode).toBe(404)
    expect(missingRes.body.error).toBe('project_not_found')

    expect(readdirSync(join(dir, 'media'))).toEqual([])
    expect((await getProject(project.id)).assets).toEqual([])

    expect(statSync(smallClip).size).toBeGreaterThan(2048)
    const tiny = await startTestServer({ maxUploadBytes: 2048, now: tickingClock() })
    try {
      const capped = await tiny.createProject('Tiny cap')
      const mp = multipartFile(smallClip)
      const tooBig = await tiny.api(
        'POST',
        `/api/projects/${capped.id}/assets`,
        mp.payload,
        mp.headers,
      )
      expect(tooBig.statusCode).toBe(413)
      expect(tooBig.body.error).toBe('file_too_large')
      const cappedDoc = await tiny.api('GET', `/api/projects/${capped.id}`)
      expect((cappedDoc.body as unknown as Project).assets).toEqual([])
      const cappedDir = projectDir(tiny, capped.id)
      expect(readdirSync(join(cappedDir, 'media'))).toEqual([])
    } finally {
      await tiny.close()
    }
  })
})

describe('asset delete', () => {
  it('deletes an unused clip and refuses to delete a clip in use', async () => {
    const project = await server.createProject('Delete test')
    const dir = projectDir(server, project.id)
    const image = await uploadClip(project.id, imageFile, 'still.png')
    const filePath = join(dir, 'media', 'still.png')
    expect(existsSync(filePath)).toBe(true)

    const removed = await server.api(
      'DELETE',
      `/api/projects/${project.id}/assets/${image.asset.id}`,
    )
    expect(removed.statusCode).toBe(200)
    expect(removed.body).toMatchObject({ ok: true })
    expect(existsSync(filePath)).toBe(false)
    expect((await getProject(project.id)).assets).toEqual([])
    const gone = await server.api(
      'GET',
      `/api/projects/${project.id}/assets/${image.asset.id}/file`,
    )
    expect(gone.statusCode).toBe(404)
    expect(gone.body.error).toBe('asset_not_found')

    const second = await uploadClip(project.id, silentClip, 'used.mp4')
    await waitForAsset(
      project.id,
      second.asset.id,
      (candidate) => candidate.proxy.state === 'ready' && candidate.sprite.state === 'ready',
    )
    const doc = await getProject(project.id)
    doc.shots.push({
      id: newId('s'),
      assetId: second.asset.id,
      start: 0,
      srcIn: 0,
      srcOut: 0.5,
      speed: 1,
      pitch: true,
      look: { preset: 'Original', ...makeLook('Original') },
      transition: null,
    })
    const saved = await server.api('PUT', `/api/projects/${project.id}`, {
      rev: doc.rev,
      project: doc,
    })
    expect(saved.statusCode, saved.raw).toBe(200)

    const inUse = await server.api(
      'DELETE',
      `/api/projects/${project.id}/assets/${second.asset.id}`,
    )
    expect(inUse.statusCode).toBe(409)
    expect(inUse.body.error).toBe('asset_in_use')
    expect(existsSync(join(dir, 'media', 'used.mp4'))).toBe(true)
    expect((await getProject(project.id)).assets).toHaveLength(1)

    const unknown = await server.api('DELETE', `/api/projects/${project.id}/assets/a_missing000`)
    expect(unknown.statusCode).toBe(404)
    expect(unknown.body.error).toBe('asset_not_found')
  })
})

describe('media routes', () => {
  it('serves originals and proxies with Range support', async () => {
    const project = await server.createProject('Range test')
    const { asset } = await uploadClip(project.id, smallClip)
    await waitForAsset(project.id, asset.id, (candidate) => candidate.proxy.state === 'ready')
    const original = readFileSync(smallClip)
    const url = `/api/projects/${project.id}/assets/${asset.id}/file`

    const full = await rawGet(url)
    expect(full.statusCode).toBe(200)
    expect(full.headers['content-type']).toBe('video/mp4')
    expect(full.headers['accept-ranges']).toBe('bytes')
    expect(Number(full.headers['content-length'])).toBe(original.length)
    expect(full.rawPayload.equals(original)).toBe(true)

    const head = await rawGet(url, { range: 'bytes=0-9' })
    expect(head.statusCode).toBe(206)
    expect(head.headers['content-range']).toBe(`bytes 0-9/${original.length}`)
    expect(head.headers['content-length']).toBe('10')
    expect(head.rawPayload.equals(original.subarray(0, 10))).toBe(true)

    const open = await rawGet(url, { range: 'bytes=10-' })
    expect(open.statusCode).toBe(206)
    expect(open.headers['content-range']).toBe(`bytes 10-${original.length - 1}/${original.length}`)
    expect(open.rawPayload.equals(original.subarray(10))).toBe(true)

    const suffix = await rawGet(url, { range: 'bytes=-5' })
    expect(suffix.statusCode).toBe(206)
    expect(suffix.rawPayload.equals(original.subarray(original.length - 5))).toBe(true)

    const bad = await rawGet(url, { range: `bytes=${original.length}-` })
    expect(bad.statusCode).toBe(416)
    expect(bad.headers['content-range']).toBe(`bytes */${original.length}`)
    expect(bad.json()).toEqual({ error: 'range_not_satisfiable' })

    const dir = projectDir(server, project.id)
    const proxyBytes = readFileSync(join(dir, '.cache', 'proxies', `${asset.id}.mp4`))
    const proxyUrl = `/api/projects/${project.id}/assets/${asset.id}/proxy`
    const proxyFull = await rawGet(proxyUrl)
    expect(proxyFull.statusCode).toBe(200)
    expect(proxyFull.headers['content-type']).toBe('video/mp4')
    expect(proxyFull.rawPayload.equals(proxyBytes)).toBe(true)
    const proxyRange = await rawGet(proxyUrl, { range: 'bytes=0-3' })
    expect(proxyRange.statusCode).toBe(206)
    expect(proxyRange.headers['content-length']).toBe('4')
    expect(proxyRange.rawPayload.equals(proxyBytes.subarray(0, 4))).toBe(true)

    const unknown = await rawGet(`/api/projects/${project.id}/assets/a_missing000/file`)
    expect(unknown.statusCode).toBe(404)
    expect(unknown.json().error).toBe('asset_not_found')
  })

  it('lazily builds missing artifacts, returns 202 while building and recovers from failures', async () => {
    const project = await server.createProject('Lazy build')
    const dir = projectDir(server, project.id)
    copyFileSync(longClip, join(dir, 'media', 'long.mp4'))
    const info = await probeFile(longClip)
    const asset = assetFromProbe({
      id: newId('a'),
      name: 'long.mp4',
      file: 'media/long.mp4',
      sizeBytes: statSync(longClip).size,
      info,
    })
    const doc = await getProject(project.id)
    doc.assets.push(asset)
    expect(
      (await server.api('PUT', `/api/projects/${project.id}`, { rev: doc.rev, project: doc }))
        .statusCode,
    ).toBe(200)

    const first = await server.api('GET', `/api/projects/${project.id}/assets/${asset.id}/proxy`)
    expect(first.statusCode).toBe(202)
    expect(first.body).toEqual({ state: 'building' })
    await waitForAsset(project.id, asset.id, (candidate) => candidate.proxy.state === 'ready')
    const got = await rawGet(`/api/projects/${project.id}/assets/${asset.id}/proxy`)
    expect(got.statusCode).toBe(200)
    expect(got.headers['content-type']).toBe('video/mp4')
    expect(got.rawPayload.length).toBeGreaterThan(1000)

    const broken = assetFromProbe({
      id: newId('a'),
      name: 'gone.mp4',
      file: 'media/gone.mp4',
      sizeBytes: 10,
      info,
    })
    const doc2 = await getProject(project.id)
    doc2.assets.push(broken)
    expect(
      (await server.api('PUT', `/api/projects/${project.id}`, { rev: doc2.rev, project: doc2 }))
        .statusCode,
    ).toBe(200)
    const firstTry = await server.api(
      'GET',
      `/api/projects/${project.id}/assets/${broken.id}/proxy`,
    )
    expect(firstTry.statusCode).toBe(202)
    const failed = await waitForAsset(
      project.id,
      broken.id,
      (candidate) => candidate.proxy.state === 'failed',
    )
    expect(failed.proxy.file).toBeUndefined()
    const secondTry = await server.api(
      'GET',
      `/api/projects/${project.id}/assets/${broken.id}/proxy`,
    )
    expect(secondTry.statusCode).toBe(202)
  })

  it('cancels jobs and leaves no partial cache files when an asset is deleted mid-build', async () => {
    const project = await server.createProject('Cancel build')
    const dir = projectDir(server, project.id)
    copyFileSync(longClip, join(dir, 'media', 'long.mp4'))
    const info = await probeFile(longClip)
    const asset = assetFromProbe({
      id: newId('a'),
      name: 'long.mp4',
      file: 'media/long.mp4',
      sizeBytes: statSync(longClip).size,
      info,
    })
    const doc = await getProject(project.id)
    doc.assets.push(asset)
    expect(
      (await server.api('PUT', `/api/projects/${project.id}`, { rev: doc.rev, project: doc }))
        .statusCode,
    ).toBe(200)

    const first = await server.api('GET', `/api/projects/${project.id}/assets/${asset.id}/proxy`)
    expect(first.statusCode).toBe(202)
    await waitForAsset(project.id, asset.id, (candidate) => candidate.proxy.state === 'building')

    const deleted = await server.api('DELETE', `/api/projects/${project.id}/assets/${asset.id}`)
    expect(deleted.statusCode).toBe(200)
    expect(deleted.body).toMatchObject({ ok: true })
    await new Promise((resolve) => setTimeout(resolve, 500))

    const leftovers: string[] = []
    for (const sub of ['proxies', 'sprites', 'waveforms']) {
      const subDir = join(dir, '.cache', sub)
      if (existsSync(subDir)) {
        for (const name of readdirSync(subDir)) leftovers.push(`${sub}/${name}`)
      }
    }
    expect(leftovers).toEqual([])
    expect(existsSync(join(dir, 'media', 'long.mp4'))).toBe(false)
    expect(readdirSync(join(dir, 'media'))).toEqual([])
    expect((await getProject(project.id)).assets).toEqual([])
  })
})
