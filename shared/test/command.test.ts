import { describe, expect, it } from 'vitest'
import { buildExportCommand, toShellCommand } from '../src/ffmpeg/command'
import type { BuildResult } from '../src/ffmpeg/types'
import { createEmptyProject } from '../src/project'
import { audioAsset, cleanProject, lookFor, SAMPLE_TEXT, sampleProject, shot } from './fixtures'

const PREFIX = ['-y', '-hide_banner', '-nostats', '-progress', 'pipe:1']

function graphLines(result: BuildResult): string[] {
  return result.filterGraph.split(';\n')
}

function expectGraph(result: BuildResult, lines: string[]): void {
  const graph = graphLines(result)
  for (const line of lines) expect(graph).toContain(line)
}

function expectNoGraph(result: BuildResult, fragments: string[]): void {
  for (const fragment of fragments) expect(result.filterGraph).not.toContain(fragment)
}

function extra(result: BuildResult, name: string): string {
  const file = result.extraFiles.find((candidate) => candidate.name === name)
  if (!file) throw new Error(`missing extra file ${name}`)
  return file.content
}

function withTwoShots() {
  const project = cleanProject()
  project.export.presetId = 'mp4-720' // a non-fast preset so the full graph is built
  project.assets.push({ ...project.assets[0]!, id: 'a_second', name: 'second.mp4' })
  project.shots.push(shot({ id: 's_2', assetId: 'a_second', srcIn: 0, srcOut: 3 }))
  return project
}

describe('buildExportCommand — fast path', () => {
  it('stream-copies a clean trim-only cut through the concat demuxer', () => {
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

  it('lists every shot with its source in/out points', () => {
    const project = cleanProject()
    project.assets.push({
      ...project.assets[0]!,
      id: 'a_second',
      name: 'second.mp4',
      file: 'media/second.mp4',
    })
    project.shots.push(shot({ id: 's_2', assetId: 'a_second', srcIn: 0.5, srcOut: 3.25 }))
    const result = buildExportCommand(project)
    expect(result.fast).toBe(true)
    expect(extra(result, 'concat.txt')).toBe(
      [
        "file 'media/coastline.mp4'",
        'inpoint 1.00',
        'outpoint 6.00',
        "file 'media/second.mp4'",
        'inpoint 0.50',
        'outpoint 3.25',
        '',
      ].join('\n'),
    )
  })
})

describe('buildExportCommand — guards', () => {
  it('refuses to build an export for an empty project', () => {
    expect(() => buildExportCommand(createEmptyProject({ id: 'p_empty' }))).toThrow(
      /empty project/i,
    )
  })
})

describe('buildExportCommand — full render of the sample project', () => {
  const result = buildExportCommand(sampleProject())

  it('is not the fast path and names the output after the project', () => {
    expect(result.fast).toBe(false)
    expect(result.presetId).toBe('mp4-1080')
    expect(result.outputName).toBe('untitled-cut.mp4')
    expect(result.args.slice(0, 5)).toEqual(PREFIX)
    expect(result.args.at(-1)).toBe('untitled-cut.mp4')
  })

  it('trims each source at its in/out points and adds the music input last', () => {
    const args = result.args.join(' ')
    expect(args).toContain(
      '-ss 0.80 -to 12.60 -i media/coastline.mp4 -ss 1.20 -to 9.50 -i media/boardwalk.mov -ss 0.40 -to 12.80 -i media/rooftop-dusk.mp4 -i media/music-bed.mp3',
    )
  })

  it('builds one normalised video chain per shot at 1920×1080', () => {
    expectGraph(result, [
      '[0:v]trim=start=0:end=11.8,setpts=PTS-STARTPTS,fps=30,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=yuv420p[v0]',
      '[1:v]trim=start=0:end=8.3,setpts=PTS-STARTPTS,fps=30,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=yuv420p[v1]',
      '[2:v]trim=start=0:end=12.4,setpts=PTS-STARTPTS,fps=30,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=yuv420p[v2]',
    ])
  })

  it('overlaps the crossfade and concatenates the rest using layout offsets', () => {
    expectGraph(result, [
      '[v0][v1]xfade=transition=fade:duration=0.6:offset=11.2[vjoin1]',
      '[vjoin1][v2]concat=n=2:v=1:a=0[vjoin2]',
      '[a0][a1]acrossfade=d=0.6:c1=tri:c2=tri[ajoin1]',
      '[ajoin1][a2]concat=n=2:v=0:a=1[ajoin2]',
    ])
  })

  it('applies shot volume, music volume, sidechain ducking and the limiter', () => {
    expectGraph(result, [
      '[0:a]atrim=start=0:end=11.8,asetpts=PTS-STARTPTS,volume=0.8,aresample=48000,aformat=channel_layouts=stereo[a0]',
      '[1:a]atrim=start=0:end=8.3,asetpts=PTS-STARTPTS,volume=0.8,aresample=48000,aformat=channel_layouts=stereo[a1]',
      '[2:a]atrim=start=0:end=12.4,asetpts=PTS-STARTPTS,volume=0.8,aresample=48000,aformat=channel_layouts=stereo[a2]',
      '[3:a]atrim=start=0:end=31.9,asetpts=PTS-STARTPTS,volume=0.32,aresample=48000,aformat=channel_layouts=stereo[mus]',
      '[ajoin2]asplit=2[voice][sc]',
      '[mus][sc]sidechaincompress=threshold=0.02:ratio=8:attack=20:release=350[duck]',
      '[voice][duck]amix=inputs=2:duration=first:normalize=0[amix]',
      '[amix]alimiter=limit=0.95[aout]',
    ])
  })

  it('burns the text overlay from a textfile and captions from captions.ass', () => {
    expectGraph(result, [
      '[vjoin2]drawtext=fontfile=font.ttf:textfile=title.txt:expansion=none:fontsize=69:fontcolor=0xF2ECDF:x=(w-text_w)*0.5:y=(h-text_h)*0.21:shadowcolor=black@0.6:shadowx=2:shadowy=2,subtitles=captions.ass[vout]',
    ])
    expect(result.extraFiles.map((file) => file.name)).toEqual(['title.txt', 'captions.ass'])
    expect(extra(result, 'title.txt')).toBe('a quiet evening')
    expect(extra(result, 'captions.ass')).toContain(
      'Dialogue: 0,0:00:00.60,0:00:03.60,Default,,0,0,0,,We got to the coast just before sunset.',
    )
  })

  it('maps the filtered video and audio into the MP4 encoder', () => {
    const args = result.args.join(' ')
    expect(args).toContain('-filter_complex ')
    expect(args).toContain(
      '-map [vout] -map [aout] -c:v libx264 -preset medium -crf 19 -pix_fmt yuv420p -c:a aac -b:a 192k -ar 48000 -movflags +faststart untitled-cut.mp4',
    )
  })
})

describe('buildExportCommand — speed, pitch and looks', () => {
  it('doubles speed with setpts and atempo when pitch is preserved', () => {
    const project = cleanProject()
    project.shots[0]!.speed = 2
    const result = buildExportCommand(project)
    expectGraph(result, [
      '[0:v]trim=start=0:end=5,setpts=PTS-STARTPTS,setpts=0.5*PTS,fps=30,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=yuv420p[v0]',
      '[0:a]atrim=start=0:end=5,asetpts=PTS-STARTPTS,atempo=2,aresample=48000,aformat=channel_layouts=stereo[a0]',
      '[v0]null[vout]',
      '[a0]alimiter=limit=0.95[aout]',
    ])
  })

  it('chains atempo for quarter speed', () => {
    const project = cleanProject()
    project.shots[0]!.speed = 0.25
    const result = buildExportCommand(project)
    expectGraph(result, [
      '[0:v]trim=start=0:end=5,setpts=PTS-STARTPTS,setpts=4*PTS,fps=30,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=yuv420p[v0]',
      '[0:a]atrim=start=0:end=5,asetpts=PTS-STARTPTS,atempo=0.5,atempo=0.5,aresample=48000,aformat=channel_layouts=stereo[a0]',
    ])
  })

  it('shifts pitch naturally when pitch is off', () => {
    const project = cleanProject()
    project.shots[0]!.speed = 4
    project.shots[0]!.pitch = false
    const result = buildExportCommand(project)
    expectGraph(result, [
      '[0:v]trim=start=0:end=5,setpts=PTS-STARTPTS,setpts=0.25*PTS,fps=30,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=yuv420p[v0]',
      '[0:a]atrim=start=0:end=5,asetpts=PTS-STARTPTS,asetrate=192000,aresample=48000,aformat=channel_layouts=stereo[a0]',
    ])
  })

  it('maps the look values to eq, colorbalance and vignette', () => {
    const project = cleanProject()
    project.shots[0]!.look = lookFor('Golden hour')
    const result = buildExportCommand(project)
    expectGraph(result, [
      '[0:v]trim=start=0:end=5,setpts=PTS-STARTPTS,fps=30,eq=brightness=0.08:contrast=1.06:saturation=1.12,colorbalance=rs=0.18:bs=-0.15,vignette=PI/7.2,scale=1920:1080:force_original_aspect_ratio=increase,crop=1920:1080,setsar=1,format=yuv420p[v0]',
    ])
  })

  it('re-frames a vertical 720p canvas', () => {
    const project = cleanProject()
    project.canvas = { ratio: '9:16', fps: 30, ratioChanged: true }
    project.export.presetId = 'mp4-720'
    project.shots[0]!.look = lookFor('B&W')
    const result = buildExportCommand(project)
    expect(result.presetId).toBe('mp4-720')
    expectGraph(result, [
      '[0:v]trim=start=0:end=5,setpts=PTS-STARTPTS,fps=30,eq=brightness=0.02:contrast=1.12:saturation=0,scale=720:1280:force_original_aspect_ratio=increase,crop=720:1280,setsar=1,format=yuv420p[v0]',
    ])
    const args = result.args.join(' ')
    expect(args).toContain(
      '-c:v libx264 -preset medium -crf 21 -pix_fmt yuv420p -c:a aac -b:a 160k -ar 48000 -movflags +faststart',
    )
  })
})

describe('buildExportCommand — text and caption styles', () => {
  it('writes raw overlay text to title.txt so quotes, colons and % survive', () => {
    const project = cleanProject()
    const raw = "It's 5:00 & 100% — café"
    project.text = { ...SAMPLE_TEXT, text: raw, style: 'Tape', start: 0.5, end: 2 }
    const result = buildExportCommand(project)
    expect(extra(result, 'title.txt')).toBe(raw)
    expectGraph(result, [
      '[v0]drawtext=fontfile=font.ttf:textfile=title.txt:expansion=none:fontsize=69:fontcolor=0xFFFFFF:x=(w-text_w)*0.5:y=(h-text_h)*0.21:box=1:boxcolor=0x2B4BDB@1:boxborderw=15[vout]',
    ])
  })

  it('styles Box with a dark box and Bold with a stronger shadow', () => {
    const boxed = cleanProject()
    boxed.text = { ...SAMPLE_TEXT, text: 'Boxed', style: 'Box', start: 0.5, end: 2 }
    expectGraph(buildExportCommand(boxed), [
      '[v0]drawtext=fontfile=font.ttf:textfile=title.txt:expansion=none:fontsize=69:fontcolor=0xF2ECDF:x=(w-text_w)*0.5:y=(h-text_h)*0.21:box=1:boxcolor=black@0.82:boxborderw=15[vout]',
    ])

    const bold = cleanProject()
    bold.text = { ...SAMPLE_TEXT, text: 'Bold', style: 'Bold', start: 0.5, end: 2 }
    expectGraph(buildExportCommand(bold), [
      '[v0]drawtext=fontfile=font.ttf:textfile=title.txt:expansion=none:fontsize=69:fontcolor=0xF2ECDF:x=(w-text_w)*0.5:y=(h-text_h)*0.21:shadowcolor=black@0.85:shadowx=2:shadowy=2[vout]',
    ])
  })

  it('scales overlay text with the frame height on a vertical canvas', () => {
    const project = cleanProject()
    project.canvas = { ratio: '9:16', fps: 30, ratioChanged: true }
    project.text = { ...SAMPLE_TEXT, start: 0.5, end: 2 }
    const result = buildExportCommand(project)
    expect(result.filterGraph).toContain('fontsize=123')
  })

  it('keeps captions out of the graph and files when there are no cues', () => {
    const project = cleanProject()
    project.captions = { style: 'Clean', cues: [] }
    const result = buildExportCommand(project)
    expect(result.fast).toBe(true)
    expect(result.extraFiles.map((file) => file.name)).toEqual(['concat.txt'])
  })
})

describe('buildExportCommand — audio shapes', () => {
  it('synthesises silence for a shot whose source has no audio', () => {
    const project = cleanProject()
    project.assets[0] = { ...project.assets[0]!, hasAudio: false }
    project.shots[0]!.look = lookFor('Soft') // force the full graph, not the stream-copy fast path
    const result = buildExportCommand(project)
    expectNoGraph(result, ['[0:a]'])
    expectGraph(result, [
      'anullsrc=r=48000:cl=stereo,atrim=start=0:end=5,asetpts=PTS-STARTPTS[a0]',
      '[a0]alimiter=limit=0.95[aout]',
    ])
  })

  it('concatenates audio without acrossfade when there is no transition', () => {
    const project = withTwoShots()
    const result = buildExportCommand(project)
    expectGraph(result, [
      '[0:a]atrim=start=0:end=5,asetpts=PTS-STARTPTS,aresample=48000,aformat=channel_layouts=stereo[a0]',
      '[v0][v1]concat=n=2:v=1:a=0[vjoin1]',
      '[a0][a1]concat=n=2:v=0:a=1[ajoin1]',
    ])
  })

  it('mixes music without ducking when ducking is off', () => {
    const project = withTwoShots()
    project.assets.push(audioAsset())
    project.music = { assetId: 'a_music', volume: 0.5 }
    project.sound.ducking = false
    const result = buildExportCommand(project)
    expectGraph(result, [
      '[2:a]atrim=start=0:end=8,asetpts=PTS-STARTPTS,volume=0.5,aresample=48000,aformat=channel_layouts=stereo[mus]',
      '[ajoin1][mus]amix=inputs=2:duration=first:normalize=0[amix]',
      '[amix]alimiter=limit=0.95[aout]',
    ])
    expectNoGraph(result, ['sidechaincompress', 'asplit'])
  })

  it('applies loudnorm before the limiter when loudness matching is on', () => {
    const project = withTwoShots()
    project.sound.normalize = true
    const result = buildExportCommand(project)
    expectGraph(result, ['[ajoin1]loudnorm=I=-14:TP=-1.5:LRA=11,alimiter=limit=0.95[aout]'])
  })
})

describe('buildExportCommand — audio-only and GIF presets', () => {
  it('exports MP3 with audio filters only', () => {
    const project = sampleProject()
    project.export.presetId = 'mp3'
    project.sound.normalize = true
    const result = buildExportCommand(project)
    expect(result.presetId).toBe('mp3')
    expect(result.outputName).toBe('untitled-cut.mp3')
    expect(result.fast).toBe(false)
    expectNoGraph(result, ['[0:v]', '[v0]', 'vout', 'drawtext', 'subtitles'])
    expectGraph(result, ['[amix]loudnorm=I=-14:TP=-1.5:LRA=11,alimiter=limit=0.95[aout]'])
    expect(result.extraFiles).toEqual([])
    const args = result.args.join(' ')
    expect(args).toContain('-i media/music-bed.mp3')
    expect(args).toContain('-filter_complex ')
    expect(args).toContain('-map [aout] -vn -c:a libmp3lame -b:a 192k -ar 48000 untitled-cut.mp3')
  })

  it('exports GIF at 480 short side with a palette pass and no audio', () => {
    const project = sampleProject()
    project.export.presetId = 'gif'
    const result = buildExportCommand(project)
    expect(result.presetId).toBe('gif')
    expect(result.outputName).toBe('untitled-cut.gif')
    expect(result.fast).toBe(false)
    expectNoGraph(result, ['[0:a]', 'anullsrc', '[aout]', 'sidechaincompress'])
    expectGraph(result, [
      '[0:v]trim=start=0:end=11.8,setpts=PTS-STARTPTS,fps=30,scale=854:480:force_original_aspect_ratio=increase,crop=854:480,setsar=1,format=yuv420p[v0]',
      '[vjoin2]drawtext=fontfile=font.ttf:textfile=title.txt:expansion=none:fontsize=31:fontcolor=0xF2ECDF:x=(w-text_w)*0.5:y=(h-text_h)*0.21:shadowcolor=black@0.6:shadowx=2:shadowy=2,subtitles=captions.ass[vout]',
      '[vout]fps=12,split[gpal0][gpal1]',
      '[gpal0]palettegen=stats_mode=diff[gpal]',
      '[gpal1][gpal]paletteuse=dither=bayer[gifout]',
    ])
    expect(extra(result, 'captions.ass')).toContain('PlayResX: 854')
    expect(extra(result, 'captions.ass')).toContain('PlayResY: 480')
    const args = result.args.join(' ')
    expect(args).not.toContain('music-bed.mp3')
    expect(args).toContain('-map [gifout] -an -loop 0 untitled-cut.gif')
  })

  it('drops caption files and overlay files when exporting MP3', () => {
    const project = sampleProject()
    project.export.presetId = 'mp3'
    const result = buildExportCommand(project)
    expect(result.extraFiles).toEqual([])
  })
})

describe('toShellCommand', () => {
  it('quotes only what needs quoting', () => {
    const result: BuildResult = {
      presetId: 'mp4-1080',
      outputName: 'out.mp4',
      fast: true,
      filterGraph: '',
      extraFiles: [],
      args: ['-i', "it's.mov", 'out.mp4'],
    }
    expect(toShellCommand(result)).toBe("ffmpeg -i 'it'\\''s.mov' out.mp4")
  })

  it('renders the fast path as one copy-paste line', () => {
    expect(toShellCommand(buildExportCommand(cleanProject()))).toBe(
      'ffmpeg -y -hide_banner -nostats -progress pipe:1 -f concat -safe 0 -i concat.txt -c copy -movflags +faststart clean-cut.mp4',
    )
  })

  it('quotes the filter graph and map labels for a full render', () => {
    const line = toShellCommand(buildExportCommand(sampleProject()))
    expect(line.startsWith('ffmpeg -y -hide_banner -nostats -progress pipe:1 ')).toBe(true)
    expect(line).toContain("-filter_complex '")
    expect(line).toContain("-map '[vout]' -map '[aout]'")
    expect(line.endsWith('untitled-cut.mp4')).toBe(true)
  })
})
