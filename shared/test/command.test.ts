import { describe, expect, it } from 'vitest'
import { buildExportCommand } from '../src/ffmpeg/command'
import { createEmptyProject, type Project } from '../src/project'
import {
  audioAsset,
  audioClip,
  cleanProject,
  imageAsset,
  SAMPLE_TEXT,
  sampleProject,
  shot,
  sourceClip,
  videoAsset,
} from './fixtures'

const PREFIX = ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1']

function extra(project: ReturnType<typeof buildExportCommand>, name: string): string {
  const file = project.extraFiles.find((candidate) => candidate.name === name)
  if (!file) throw new Error(`missing extra file ${name}`)
  return file.content
}

function baseProject(): Project {
  return createEmptyProject({ id: 'p_cmd', name: 'Command test' })
}

describe('buildExportCommand — fast path', () => {
  it('stream-copies a clean trim-only cut and ignores linked source clips', () => {
    const result = buildExportCommand(cleanProject())
    expect(result.fast).toBe(true)
    expect(result.presetId).toBe('mp4-1080')
    expect(result.outputName).toBe('clean-cut.mp4')
    expect(result.filterGraph).toBe('')
    expect(result.args).toEqual([
      ...PREFIX,
      '-f',
      'concat',
      '-safe',
      '0',
      '-i',
      'concat.txt',
      '-c',
      'copy',
      '-movflags',
      '+faststart',
      'clean-cut.mp4',
    ])
    expect(result.extraFiles).toEqual([
      {
        name: 'concat.txt',
        content: "file 'media/coastline.mp4'\ninpoint 1.00\noutpoint 6.00\n",
      },
    ])
  })

  it('lists contiguous shots with source in/out points', () => {
    const project = cleanProject()
    project.assets.push({
      ...project.assets[0]!,
      id: 'a_second',
      name: 'second.mp4',
      file: 'media/second.mp4',
    })
    project.shots[0]!.srcOut = 4
    project.audioClips[0]!.srcOut = 4
    project.shots.push(shot({ id: 's_2', assetId: 'a_second', start: 3, srcIn: 0.5, srcOut: 3.25 }))
    project.audioClips.push(
      sourceClip({
        id: 'src_s_2',
        assetId: 'a_second',
        start: 3,
        srcIn: 0.5,
        srcOut: 3.25,
        linkedShotId: 's_2',
      }),
    )
    const result = buildExportCommand(project)
    expect(result.fast).toBe(true)
    expect(extra(result, 'concat.txt')).toBe(
      [
        "file 'media/coastline.mp4'",
        'inpoint 1.00',
        'outpoint 4.00',
        "file 'media/second.mp4'",
        'inpoint 0.50',
        'outpoint 3.25',
        '',
      ].join('\n'),
    )
  })
})

describe('buildExportCommand — guards', () => {
  it('refuses an empty project', () => {
    expect(() => buildExportCommand(baseProject())).toThrow(/empty project/i)
  })

  it('requires audio for MP3 and a visual for GIF', () => {
    const textOnly = baseProject()
    textOnly.text = { ...SAMPLE_TEXT, start: 0, end: 2 }
    expect(() => buildExportCommand({ ...textOnly, export: { presetId: 'mp3' } })).toThrow(
      /no unmuted audio/i,
    )
    const silent = baseProject()
    silent.audioClips = []
    silent.assets.push(audioAsset({ id: 'a_m', file: 'media/m.mp3' }))
    silent.audioClips.push(audioClip({ id: 'ac_m', assetId: 'a_m', srcOut: 2, muted: true }))
    silent.export.presetId = 'mp3'
    expect(() => buildExportCommand(silent)).toThrow(/no unmuted audio/i)

    const audioOnly = baseProject()
    audioOnly.assets.push(audioAsset({ id: 'a_m', file: 'media/m.mp3' }))
    audioOnly.audioClips.push(audioClip({ id: 'ac_m', assetId: 'a_m', srcOut: 2 }))
    audioOnly.export.presetId = 'gif'
    expect(() => buildExportCommand(audioOnly)).toThrow(
      /needs a video, still, text overlay or caption/i,
    )
  })
})

describe('buildExportCommand — full sample render', () => {
  const result = buildExportCommand(sampleProject())

  it('is not the fast path and names the output after the project', () => {
    expect(result.fast).toBe(false)
    expect(result.presetId).toBe('mp4-1080')
    expect(result.outputName).toBe('untitled-cut.mp4')
    expect(result.args.slice(0, 5)).toEqual(PREFIX)
    expect(result.args.at(-1)).toBe('untitled-cut.mp4')
  })

  it('builds normalized video chains and transitions from absolute starts', () => {
    expect(result.filterGraph).toContain(
      '[0:v]trim=start=0:end=11.8,setpts=PTS-STARTPTS,fps=30,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=yuv420p[v0]',
    )
    expect(result.filterGraph).toContain(
      '[v0][v1]xfade=transition=fade:duration=0.6:offset=11.2[vrun0s1]',
    )
    expect(result.filterGraph).toContain('[vrun0s1][v2]concat=n=2:v=1:a=0[vrun0s2]')
  })

  it('joins linked source audio across transitions and mixes music with ducking', () => {
    expect(result.filterGraph).toContain('[aBase0][aBase1]acrossfade=d=0.6:c1=tri:c2=tri[arun0s1]')
    expect(result.filterGraph).toContain('[arun0s1][aBase2]concat=n=2:v=0:a=1[arun0s2]')
    expect(result.filterGraph).toContain('volume=0.32')
    expect(result.filterGraph).toContain('[aBase3]adelay=0:all=1[adelay3]')
    expect(result.filterGraph).toContain('[voicePad0]asplit=2[voiceKeep][voiceSc]')
    expect(result.filterGraph).toContain(
      '[musicPad0][voiceSc]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=350[duck]',
    )
    expect(result.filterGraph).toContain('[amix]alimiter=limit=0.95[aout]')
    expect(result.filterGraph).not.toContain('loudnorm')
  })

  it('draws text and captions, with extras', () => {
    expect(result.filterGraph).toContain(
      'drawtext=fontfile=font.ttf:textfile=title.txt:expansion=none:',
    )
    expect(result.filterGraph).toContain('subtitles=captions.ass[vout]')
    expect(extra(result, 'title.txt')).toBe(SAMPLE_TEXT.text)
    expect(extra(result, 'captions.ass')).toContain('Dialogue:')
  })
})

describe('buildExportCommand — gaps, stills and non-video timelines', () => {
  it('renders gaps as black segments and stills as looped images', () => {
    const project = baseProject()
    project.assets = [
      imageAsset({ id: 'a_img', file: 'media/still.png' }),
      videoAsset({ id: 'a_silent', file: 'media/silent.mp4', hasAudio: false, duration: 10 }),
    ]
    project.shots = [
      shot({
        id: 's_img',
        assetId: 'a_img',
        start: 0,
        srcIn: 0,
        srcOut: 4,
        speed: 1,
        pitch: false,
      }),
      shot({ id: 's_vid', assetId: 'a_silent', start: 6, srcIn: 0, srcOut: 2 }),
    ]
    project.export.presetId = 'mp4-720'
    const result = buildExportCommand(project)
    expect(result.args.join(' ')).toContain('-loop 1 -framerate 30 -t 4 -i media/still.png')
    expect(result.filterGraph).toContain(
      '[0:v]trim=start=0:end=4,setpts=PTS-STARTPTS,fps=30,scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,setsar=1,format=yuv420p[v0]',
    )
    expect(result.filterGraph).toContain(
      'color=c=black:s=1280x720:r=30:d=2,setsar=1,format=yuv420p[vgap0]',
    )
    expect(result.filterGraph).toContain('concat=n=3:v=1:a=0[vcomp]')
    expect(result.filterGraph).toContain('[vcomp]null[vout]')
  })

  it('renders an audio-only MP4 over a black canvas', () => {
    const project = baseProject()
    project.assets = [audioAsset({ id: 'a_m', file: 'media/m.mp3', duration: 10 })]
    project.audioClips = [audioClip({ id: 'ac_m', assetId: 'a_m', start: 1, srcOut: 3 })]
    const result = buildExportCommand(project)
    expect(result.filterGraph).toContain(
      'color=c=black:s=1920x1080:r=30:d=4,setsar=1,format=yuv420p[vblack]',
    )
    expect(result.filterGraph).toContain('[vblack]null[vout]')
    expect(result.filterGraph).toContain('adelay=1000:all=1')
    expect(result.args).toContain('[vout]')
    expect(result.args).toContain('[aout]')
  })

  it('renders audio-only MP3 without visual inputs', () => {
    const project = baseProject()
    project.assets = [audioAsset({ id: 'a_m', file: 'media/m.mp3', duration: 10 })]
    project.audioClips = [audioClip({ id: 'ac_m', assetId: 'a_m', start: 0, srcOut: 3 })]
    project.export.presetId = 'mp3'
    const result = buildExportCommand(project)
    expect(result.args.join(' ')).not.toContain('-i media/still')
    expect(result.filterGraph).not.toContain('color=c=black')
    expect(result.filterGraph).not.toContain('vout')
    expect(result.args.join(' ')).toContain(
      '-map [aout] -vn -c:a libmp3lame -b:a 192k -ar 48000 command-test.mp3',
    )
  })

  it('letterboxes a contained still with pad instead of cropping', () => {
    const project = baseProject()
    project.export.presetId = 'mp4-720'
    project.assets = [imageAsset({ id: 'a_square', file: 'media/square.png' })]
    project.shots = [
      shot({
        id: 's_square',
        assetId: 'a_square',
        start: 0,
        srcIn: 0,
        srcOut: 4,
        speed: 1,
        pitch: false,
        fit: 'contain',
      }),
    ]
    const result = buildExportCommand(project)
    expect(result.filterGraph).toContain(
      '[0:v]trim=start=0:end=4,setpts=PTS-STARTPTS,fps=30,scale=1280:720:force_original_aspect_ratio=decrease,pad=1280:720:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p[v0]',
    )
    expect(result.filterGraph).not.toContain('force_original_aspect_ratio=increase')
  })

  it('renders text-only and caption-only MP4s on black', () => {
    const textProject = baseProject()
    textProject.text = { ...SAMPLE_TEXT, start: 0, end: 3, text: 'Only text' }
    textProject.export.presetId = 'mp4-720'
    const textResult = buildExportCommand(textProject)
    expect(textResult.filterGraph).toContain(
      'color=c=black:s=1280x720:r=30:d=3,setsar=1,format=yuv420p[vblack]',
    )
    expect(textResult.filterGraph).toContain('drawtext=fontfile=font.ttf')
    expect(extra(textResult, 'title.txt')).toBe('Only text')

    const captionsProject = baseProject()
    captionsProject.captions = {
      style: 'Clean',
      cues: [{ start: 0, end: 2, text: 'Caption only' }],
    }
    captionsProject.export.presetId = 'mp4-720'
    const captionsResult = buildExportCommand(captionsProject)
    expect(captionsResult.filterGraph).toContain('subtitles=captions.ass')
    expect(extra(captionsResult, 'captions.ass')).toContain('Caption only')

    const gifProject = baseProject()
    gifProject.text = { ...SAMPLE_TEXT, start: 0, end: 2 }
    gifProject.export.presetId = 'gif'
    expect(buildExportCommand(gifProject).presetId).toBe('gif')
  })
})

describe('buildExportCommand — separate audio clips', () => {
  it('mutes a linked source clip and falls back to silence', () => {
    const project = cleanProject()
    project.audioClips[0]!.muted = true
    project.export.presetId = 'mp4-720'
    const result = buildExportCommand(project)
    expect(result.filterGraph).toContain('anullsrc=r=48000:cl=stereo')
    expect(result.filterGraph).not.toContain('[0:a]atrim')
    expect(result.args.join(' ')).not.toContain('-ss 1.00 -to 6.00 -i media/coastline.mp4 -ss')
  })

  it('delays unlinked source audio independently and extends total', () => {
    const project = cleanProject()
    project.audioClips[0]!.linkedShotId = null
    project.audioClips[0]!.start = 2
    project.export.presetId = 'mp4-720'
    const result = buildExportCommand(project)
    // Shot is 0–5; audio is 2–7, so the cut grows to 7 s.
    expect(result.filterGraph).toContain(
      'color=c=black:s=1280x720:r=30:d=2,setsar=1,format=yuv420p[vgap0]',
    )
    expect(result.filterGraph).toContain('adelay=2000:all=1')
    expect(result.filterGraph).toContain('atrim=start=0:end=7,asetpts=PTS-STARTPTS')
    expect(result.filterGraph).not.toContain('acrossfade')
  })

  it('mixes positioned music clips with volume and optional ducking', () => {
    const project = cleanProject()
    project.assets.push(audioAsset({ id: 'a_m', file: 'media/m.mp3', duration: 20 }))
    project.audioClips.push(
      audioClip({ id: 'ac_m', assetId: 'a_m', start: 1, srcOut: 3, volume: 0.5 }),
    )
    project.export.presetId = 'mp4-720'
    project.sound.ducking = true
    const result = buildExportCommand(project)
    expect(result.filterGraph).toContain('volume=0.5')
    expect(result.filterGraph).toContain('adelay=1000:all=1')
    expect(result.filterGraph).toContain('sidechaincompress')
    expect(result.filterGraph).not.toContain('loudnorm')

    project.sound.ducking = false
    const noDuck = buildExportCommand(project)
    expect(noDuck.filterGraph).not.toContain('sidechaincompress')
    expect(noDuck.filterGraph).toContain('amix=inputs=2:duration=first')
  })
})
