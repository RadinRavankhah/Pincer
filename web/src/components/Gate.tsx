import { BrandMark } from './icons'

export function Gate() {
  return (
    <div className="gate" role="alertdialog" aria-label="Widen this window">
      <div className="gate-inner">
        <div className="gate-mark">
          <BrandMark size={34} />
        </div>
        <h1>Roughcut edits on a laptop screen</h1>
        <p>
          Phones are for watching the cut, not cutting it. Widen this window to at least
          900&nbsp;px.
        </p>
      </div>
    </div>
  )
}
