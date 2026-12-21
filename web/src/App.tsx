import { useEffect, useState } from 'react'
import { Editor } from './components/Editor'
import { Gate } from './components/Gate'
import { BrandMark } from './components/icons'
import { ProjectPicker } from './components/ProjectPicker'
import { Toasts } from './components/Toasts'
import { bootstrapApp } from './lib/bootstrap'
import { useProjectStore } from './stores/project'

type Phase = 'loading' | 'error' | 'ready'

export function App() {
  const [phase, setPhase] = useState<Phase>('loading')
  const [errorMessage, setErrorMessage] = useState('')
  const hasProject = useProjectStore((s) => s.project !== null)

  useEffect(() => {
    let active = true
    bootstrapApp()
      .then(() => {
        if (active) setPhase('ready')
      })
      .catch((error: unknown) => {
        if (!active) return
        setErrorMessage(
          error instanceof Error ? error.message : 'Could not reach the local server.',
        )
        setPhase('error')
      })
    return () => {
      active = false
    }
  }, [])

  function retry() {
    setPhase('loading')
    bootstrapApp()
      .then(() => setPhase('ready'))
      .catch((error: unknown) => {
        setErrorMessage(
          error instanceof Error ? error.message : 'Could not reach the local server.',
        )
        setPhase('error')
      })
  }

  if (phase === 'loading') {
    return (
      <div className="boot-screen">
        <div className="boot-brand">
          <BrandMark size={26} />
          <span className="brand-name">Roughcut</span>
        </div>
        <p>Opening the cutting room…</p>
      </div>
    )
  }

  if (phase === 'error') {
    return (
      <div className="boot-screen">
        <div className="boot-card">
          <div className="empty-kicker">Local server</div>
          <h1>Roughcut can’t reach its local helper</h1>
          <p>{errorMessage}</p>
          <div className="empty-actions">
            <button type="button" className="btn-primary" onClick={retry}>
              Try again
            </button>
          </div>
          <p className="boot-fine">
            Start it with <code>pnpm dev</code> (development) or <code>pnpm start</code>{' '}
            (production), then try again.
          </p>
        </div>
      </div>
    )
  }

  return (
    <>
      {hasProject ? <Editor /> : <ProjectPicker />}
      <Toasts />
      <Gate />
    </>
  )
}
