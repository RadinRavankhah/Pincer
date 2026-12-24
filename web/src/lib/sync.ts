import type { Project } from '@pincer/shared'

/**
 * Fingerprint of everything the user owns in a project, ignoring rev/updatedAt and the
 * transient background-job fields on assets (proxy / sprite / waveform states + files).
 * Used to tell "a media job finished" apart from "someone else edited this project".
 */
export function userContentFingerprint(project: Project): string {
  return JSON.stringify({
    name: project.name,
    canvas: project.canvas,
    assets: project.assets.map((asset) => ({
      id: asset.id,
      kind: asset.kind,
      name: asset.name,
      file: asset.file,
      sizeBytes: asset.sizeBytes,
      duration: asset.duration,
      width: asset.width,
      height: asset.height,
      fps: asset.fps,
      hasAudio: asset.hasAudio,
    })),
    shots: project.shots,
    audioClips: project.audioClips,
    sound: project.sound,
    text: project.text,
    captions: project.captions,
    export: project.export,
  })
}

/** Copies fresh media-job states/files from `server` onto `local`, keeping local edits. */
export function mergeAssetJobs(server: Project, local: Project): Project {
  const serverAssets = new Map(server.assets.map((asset) => [asset.id, asset]))
  let changed = false
  const assets = local.assets.map((asset) => {
    const fresh = serverAssets.get(asset.id)
    if (!fresh) return asset
    const same =
      asset.proxy.state === fresh.proxy.state &&
      asset.proxy.file === fresh.proxy.file &&
      asset.sprite.state === fresh.sprite.state &&
      asset.sprite.file === fresh.sprite.file &&
      asset.sprite.cols === fresh.sprite.cols &&
      asset.sprite.rows === fresh.sprite.rows &&
      asset.waveform.state === fresh.waveform.state &&
      asset.waveform.file === fresh.waveform.file
    if (same) return asset
    changed = true
    return {
      ...asset,
      proxy: fresh.proxy,
      sprite: fresh.sprite,
      waveform: fresh.waveform,
    }
  })
  return changed ? { ...local, assets } : local
}

export function hasPendingMedia(project: Project): boolean {
  return project.assets.some((asset) => {
    const states = [asset.proxy.state, asset.sprite.state, asset.waveform.state]
    return states.some((state) => state === 'pending' || state === 'building')
  })
}
