import { useEffect, useRef } from 'react'
import { COLUMN_BY_KEY } from '../lib/columns.js'
import { CloseIcon } from './icons.jsx'

export default function SettingsModal({ columns, onToggle, onReset, onClose }) {
  const dialogRef = useRef(null)

  useEffect(() => {
    dialogRef.current?.focus()
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="modal" role="dialog" aria-modal="true" aria-label="Настройки" tabIndex={-1} ref={dialogRef}>
        <div className="modal-head">
          <h2 className="modal-title">Настройки</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Закрыть">
            <CloseIcon />
          </button>
        </div>
        <div className="modal-body">
          <div className="section-label">Видимость колонок</div>
          <div className="check-list">
            {columns.map((c) => {
              const def = COLUMN_BY_KEY[c.key]
              return (
                <label key={c.key} className={`check-row${def.pinned ? ' is-disabled' : ''}`}>
                  <input type="checkbox" checked={c.visible} disabled={def.pinned} onChange={() => onToggle(c.key)} />
                  <span>{def.title}</span>
                </label>
              )
            })}
          </div>
          <button type="button" className="small-btn" onClick={onReset}>
            Сбросить колонки
          </button>
        </div>
      </div>
    </div>
  )
}
