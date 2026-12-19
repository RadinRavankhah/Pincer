import { makeLook } from '../src/looks'
import type { Asset, Captions, Project, Shot, ShotLook, TextOverlay } from '../src/project'

export const NOW = '2026-12-20T10:00:00.000Z'

export function lookFor(preset: string): ShotLook {
  return { preset, ...makeLook(preset) }
}

export function videoAsset(over: Partial<Asset> = {}): Asset {
  return {
    id: 'a_coast',
    kind: 'video',
    name: 'coastline.mp4',
    file: 'media/coastline.mp4',
    sizeBytes: 41_000_000,
    duration: 14,
    width: 1920,
    height: 1080,
    fps: 30,
    hasAudio: true,
    proxy: { state: 'ready', file: '.cache/proxy-a_coast.mp4' },
    sprite: { state: 'ready', cols: 10, rows: 1, file: '.cache/sprite-a_coast.jpg' },
    waveform: { state: 'none' },
    ...over,
  }
}

export function audioAsset(over: Partial<Asset> = {}): Asset {
  return {
    id: 'a_music',
    kind: 'audio',
    name: 'music-bed.mp3',
    file: 'media/music-bed.mp3',
    sizeBytes: 4_100_000,
    duration: 34,
    width: 0,
    height: 0,
    fps: 0,
    hasAudio: true,
    proxy: { state: 'none' },
    sprite: { state: 'none', cols: 0, rows: 0 },
    waveform: { state: 'ready', file: '.cache/wave-a_music.json' },
    ...over,
  }
}

export function shot(over: Partial<Shot> = {}): Shot {
  return {
    id: 's_1',
    assetId: 'a_coast',
    srcIn: 0.8,
    srcOut: 12.6,
    speed: 1,
    pitch: true,
    look: lookFor('Original'),
    transition: null,
    ...over,
  }
}

export const SAMPLE_CUES: Captions['cues'] = [
  { start: 0.6, end: 3.6, text: 'We got to the coast just before sunset.' },
  { start: 3.79, end: 7.6, text: 'The light was doing that thing.' },
  { start: 12.4, end: 15.6, text: 'Then we walked the boardwalk.' },
  { start: 20.8, end: 24.2, text: 'Coffee on the roof to finish.' },
  { start: 25.0, end: 27.1, text: 'Same day, three views.' },
]

export const SAMPLE_TEXT: TextOverlay = {
  text: 'a quiet evening',
  style: 'Clean',
  size: 46,
  color: '#F2ECDF',
  x: 0.5,
  y: 0.21,
  start: 1.4,
  end: 6.8,
}

/** Mirrors the clickable prototype's sample cut (before the camera paths etc. are materialised). */
export function sampleProject(): Project {
  return {
    version: 1,
    id: 'p_sample0001',
    rev: 7,
    name: 'Untitled cut',
    createdAt: NOW,
    updatedAt: NOW,
    canvas: { ratio: '16:9', fps: 30, ratioChanged: false },
    assets: [
      videoAsset(),
      videoAsset({
        id: 'a_board',
        name: 'boardwalk.mov',
        file: 'media/boardwalk.mov',
        duration: 10,
        sizeBytes: 28_000_000,
      }),
      videoAsset({
        id: 'a_roof',
        name: 'rooftop-dusk.mp4',
        file: 'media/rooftop-dusk.mp4',
        duration: 16,
        sizeBytes: 52_000_000,
      }),
      audioAsset(),
    ],
    shots: [
      shot({ id: 's_1', assetId: 'a_coast', srcIn: 0.8, srcOut: 12.6 }),
      shot({
        id: 's_2',
        assetId: 'a_board',
        srcIn: 1.2,
        srcOut: 9.5,
        transition: 'crossfade',
      }),
      shot({ id: 's_3', assetId: 'a_roof', srcIn: 0.4, srcOut: 12.8 }),
    ],
    music: { assetId: 'a_music', volume: 0.32 },
    sound: { originalVolume: 0.8, ducking: true, normalize: false },
    text: SAMPLE_TEXT,
    captions: { style: 'Clean', cues: SAMPLE_CUES },
    export: { presetId: 'mp4-1080' },
  }
}

/** A cut with nothing to re-encode: one clean trim, 16:9, default audio, MP4 1080p. */
export function cleanProject(): Project {
  return {
    version: 1,
    id: 'p_clean0001',
    rev: 0,
    name: 'Clean cut',
    createdAt: NOW,
    updatedAt: NOW,
    canvas: { ratio: '16:9', fps: 30, ratioChanged: false },
    assets: [videoAsset()],
    shots: [shot({ id: 's_1', srcIn: 1, srcOut: 6 })],
    music: null,
    sound: { originalVolume: 1, ducking: false, normalize: false },
    text: null,
    captions: null,
    export: { presetId: 'mp4-1080' },
  }
}
