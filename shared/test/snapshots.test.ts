import { describe, expect, it } from 'vitest'
import { buildExportCommand } from '../src/ffmpeg/command'
import { cleanProject, lookFor, sampleProject, shot } from './fixtures'

describe('command snapshots', () => {
  it('fast path (trim-only, stream copy)', () => {
    expect(buildExportCommand(cleanProject())).toMatchSnapshot()
  })

  it('sample project full render at MP4 1080p', () => {
    expect(buildExportCommand(sampleProject())).toMatchSnapshot()
  })

  it('sample project as GIF', () => {
    const project = sampleProject()
    project.export.presetId = 'gif'
    expect(buildExportCommand(project)).toMatchSnapshot()
  })

  it('sample project as MP3', () => {
    const project = sampleProject()
    project.export.presetId = 'mp3'
    expect(buildExportCommand(project)).toMatchSnapshot()
  })

  it('vertical 720p with zoomin transition, 2x speed and a Tape text overlay', () => {
    const project = cleanProject()
    project.name = 'Reel test'
    project.canvas = { ratio: '9:16', fps: 30, ratioChanged: true }
    project.export.presetId = 'mp4-720'
    project.assets.push({
      ...project.assets[0]!,
      id: 'a_second',
      name: 'second.mp4',
      file: 'media/second.mp4',
    })
    project.shots[0]!.look = lookFor('Golden hour')
    project.shots.push(
      shot({
        id: 's_2',
        assetId: 'a_second',
        start: 4.4,
        srcIn: 0,
        srcOut: 4,
        speed: 2,
        pitch: false,
        transition: 'zoom',
      }),
    )
    project.text = {
      text: 'Hello there',
      style: 'Tape',
      size: 46,
      color: '#F2ECDF',
      x: 0.5,
      y: 0.5,
      start: 0.4,
      end: 2.2,
    }
    expect(buildExportCommand(project)).toMatchSnapshot()
  })
})
