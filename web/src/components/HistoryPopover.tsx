import { useProjectStore } from '../stores/project'
import { pushToast } from '../stores/ui'
import { Popover } from './Popover'

export function HistoryPopover({ anchor, onClose }: { anchor: HTMLElement; onClose: () => void }) {
  const past = useProjectStore((s) => s.past)
  const future = useProjectStore((s) => s.future)
  const currentLabel = useProjectStore((s) => s.currentLabel)
  const project = useProjectStore((s) => s.project)
  const historyItems = useProjectStore((s) => s.historyItems)
  const jumpToHistory = useProjectStore((s) => s.jumpToHistory)
  // Subscribe to the current document too: item labels and snapshots change on every edit.
  void future
  void currentLabel
  void project
  const items = historyItems()
  const currentIndex = past.length

  return (
    <Popover
      anchor={anchor}
      onClose={onClose}
      label="Project history"
      className="history history-popover"
      width={310}
      align="right"
    >
      <div className="menu-label">Project history</div>
      <div className="history-list">
        {items.map((item, index) => {
          const current = index === currentIndex
          const futureItem = index > currentIndex
          return (
            <button
              type="button"
              className={`history-item${current ? ' current' : ''}${futureItem ? ' future' : ''}`}
              key={`${item.at}-${item.label}`}
              aria-current={current ? 'step' : undefined}
              onClick={() => {
                if (!current) {
                  jumpToHistory(index)
                  pushToast(`Back to “${item.label}”`)
                }
                onClose()
              }}
            >
              {!current ? <span className="dot" /> : null}
              <span>{item.label}</span>
              <span className="when">
                {new Date(item.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </span>
            </button>
          )
        })}
      </div>
      <div className="menu-note">Up to 40 undo steps. Future states are dimmed after an undo.</div>
    </Popover>
  )
}
