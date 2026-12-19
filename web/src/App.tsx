import { APP_VERSION } from '@roughcut/shared/version'
import { useEffect, useState } from 'react'
import './App.css'
import { getHealth, type HealthResponse } from './lib/api'

type HealthState =
  | { status: 'loading' }
  | { status: 'ok'; data: HealthResponse }
  | { status: 'error'; message: string }

interface StatusRow {
  label: string
  value: string
  tone: 'ok' | 'bad' | 'pending'
}

function rowsFor(state: HealthState): StatusRow[] {
  if (state.status === 'loading') {
    return [
      { label: 'API', value: 'checking…', tone: 'pending' },
      { label: 'ffmpeg', value: 'checking…', tone: 'pending' },
      { label: 'ffprobe', value: 'checking…', tone: 'pending' },
    ]
  }
  if (state.status === 'error') {
    return [
      { label: 'API', value: `unreachable (${state.message})`, tone: 'bad' },
      { label: 'ffmpeg', value: '—', tone: 'pending' },
      { label: 'ffprobe', value: '—', tone: 'pending' },
    ]
  }
  const { data } = state
  return [
    { label: 'API', value: `ok · v${data.version}`, tone: 'ok' },
    {
      label: 'ffmpeg',
      value: data.ffmpeg.available ? (data.ffmpeg.version ?? 'available') : 'not found',
      tone: data.ffmpeg.available ? 'ok' : 'bad',
    },
    {
      label: 'ffprobe',
      value: data.ffprobe.available ? (data.ffprobe.version ?? 'available') : 'not found',
      tone: data.ffprobe.available ? 'ok' : 'bad',
    },
  ]
}

export function App() {
  const [health, setHealth] = useState<HealthState>({ status: 'loading' })

  useEffect(() => {
    let alive = true
    getHealth()
      .then((data) => {
        if (alive) setHealth({ status: 'ok', data })
      })
      .catch((error: unknown) => {
        if (alive) {
          setHealth({
            status: 'error',
            message: error instanceof Error ? error.message : 'unreachable',
          })
        }
      })
    return () => {
      alive = false
    }
  }, [])

  const rows = rowsFor(health)

  return (
    <main className="desk">
      <section className="card" aria-labelledby="app-title">
        <header className="brand-row">
          <svg className="brand-mark" width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
            <rect
              x="1"
              y="1"
              width="20"
              height="20"
              rx="5"
              fill="none"
              stroke="#2B4BDB"
              strokeWidth="1.6"
            />
            <path
              d="M5.5 15.5 L16.5 6.5"
              stroke="#2B4BDB"
              strokeWidth="2.2"
              strokeLinecap="round"
            />
            <circle cx="7" cy="7" r="1.4" fill="#1E1C19" />
            <circle cx="15" cy="15" r="1.4" fill="#1E1C19" />
          </svg>
          <span className="wordmark">Roughcut</span>
          <span className="theme-chip">Paper Studio</span>
        </header>

        <h1 id="app-title">The cutting desk is set up.</h1>
        <p className="lede">
          Build scaffold is live: the shared core, the local API and these Paper Studio tokens are
          wired together. The editor shell moves in at M4.
        </p>

        <dl className="status-grid" aria-label="Local services">
          {rows.map((row) => (
            <div className="status-row" key={row.label}>
              <dt>{row.label}</dt>
              <dd>
                <span className={`dot ${row.tone}`} aria-hidden="true" />
                {row.value}
              </dd>
            </div>
          ))}
        </dl>

        <footer>
          <span>Local only — nothing leaves this computer.</span>
          <span className="stamp">scaffold · m0 · v{APP_VERSION}</span>
        </footer>
      </section>
    </main>
  )
}
