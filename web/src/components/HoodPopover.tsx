import { buildExportCommand, hasTimelineContent, toShellCommand } from '@pincer/shared'
import { useProjectStore } from '../stores/project'
import { pushToast } from '../stores/ui'
import { Popover } from './Popover'

export function HoodPopover({ anchor, onClose }: { anchor: HTMLElement; onClose: () => void }) {
  const project = useProjectStore((s) => s.project)
  let command = '# Add a clip and the ffmpeg command appears here.'
  if (project && hasTimelineContent(project)) {
    try {
      command = toShellCommand(buildExportCommand(project))
    } catch (error) {
      command = `# ${error instanceof Error ? error.message : 'The command could not be built.'}`
    }
  }

  async function copyCommand() {
    let copied = false
    try {
      await navigator.clipboard.writeText(command)
      copied = true
    } catch {
      copied = false
    }
    if (!copied) {
      const ta = document.createElement('textarea')
      ta.value = command
      ta.style.position = 'fixed'
      ta.style.opacity = '0'
      document.body.appendChild(ta)
      ta.select()
      try {
        document.execCommand('copy')
        copied = true
      } catch {
        copied = false
      }
      ta.remove()
    }
    pushToast(copied ? 'Command copied' : 'Could not copy the command')
  }

  return (
    <Popover
      anchor={anchor}
      onClose={onClose}
      label="Under the hood"
      className="hood"
      width={680}
      align="right"
    >
      <div className="hood-top">
        <div className="hood-title">
          Under the hood <span className="tag">ffmpeg</span>
        </div>
        <button type="button" className="btn-secondary btn-sm" onClick={() => void copyCommand()}>
          Copy command
        </button>
      </div>
      <pre>{command}</pre>
      <div className="hood-note">
        This is the command the app builds for your current edit — nothing hidden. It runs on this
        computer; nothing is uploaded. The server stages helper files beside it and adds the bundled
        font.
      </div>
    </Popover>
  )
}
