import { dirname, win32 } from 'node:path'
import { describe, expect, it } from 'vitest'
import { revealInvocation } from '../src/services/reveal'

describe('revealInvocation', () => {
  it('selects a Windows file with one quoted /select argument', () => {
    const target = 'C:\\Users\\me\\Pincer\\exports\\clip one.mp4'
    const invocation = revealInvocation(target, false, 'win32', { SystemRoot: 'C:\\Windows' })
    expect(invocation).toEqual({
      command: win32.join('C:\\Windows', 'explorer.exe'),
      args: [`/select,"${target}"`],
      verbatim: true,
    })
  })

  it('opens a Windows folder directly and falls back to C:\\Windows', () => {
    const target = 'C:\\Users\\me\\Pincer\\my cut-abc123'
    const invocation = revealInvocation(target, true, 'win32', {})
    expect(invocation).toEqual({
      command: win32.join('C:\\Windows', 'explorer.exe'),
      args: [target],
      verbatim: false,
    })
  })

  it('uses Finder on macOS and xdg-open on Linux', () => {
    expect(revealInvocation('/Users/me/cut.mp4', false, 'darwin', {})).toEqual({
      command: 'open',
      args: ['-R', '/Users/me/cut.mp4'],
      verbatim: false,
    })
    expect(revealInvocation('/Users/me/Pincer', true, 'darwin', {})).toEqual({
      command: 'open',
      args: ['/Users/me/Pincer'],
      verbatim: false,
    })
    const file = '/home/me/Pincer/exports/cut.mp4'
    expect(revealInvocation(file, false, 'linux', {})).toEqual({
      command: 'xdg-open',
      args: [dirname(file)],
      verbatim: false,
    })
    expect(revealInvocation('/home/me/Pincer', true, 'linux', {})).toEqual({
      command: 'xdg-open',
      args: ['/home/me/Pincer'],
      verbatim: false,
    })
  })
})
