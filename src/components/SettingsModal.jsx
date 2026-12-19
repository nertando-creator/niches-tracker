import { useEffect, useRef, useState } from 'react'
import { COLUMN_BY_KEY } from '../lib/columns.js'
import { CloseIcon, EyeIcon, EyeOffIcon } from './icons.jsx'

// Секция ключа: поле всегда пустое, сам ключ обратно в интерфейс не выводится
function KeySection({ hasKey, onSaveKey }) {
  const [value, setValue] = useState('')
  const [shown, setShown] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null) // { ok, text }

  const save = async () => {
    setBusy(true)
    setMsg(null)
    const clearing = !value.trim()
    try {
      await onSaveKey(value)
      setValue('')
      setMsg({ ok: true, text: clearing ? 'Ключ удалён.' : 'Ключ сохранён.' })
    } catch (err) {
      setMsg({ ok: false, text: err.message })
    }
    setBusy(false)
  }

  return (
    <div className="key-section">
      <div className="section-label">YouTube API ключ</div>
      <div className={`key-status${hasKey ? ' is-set' : ''}`}>{hasKey ? 'Ключ задан' : 'Ключ не задан'}</div>
      <div className="key-row">
        <input
          className="field key-field"
          type={shown ? 'text' : 'password'}
          name="youtube-key"
          autoComplete="off"
          spellCheck={false}
          placeholder={hasKey ? 'Новый ключ' : 'Вставь ключ'}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
        <button
          type="button"
          className="icon-btn key-eye"
          title={shown ? 'Скрыть ключ' : 'Показать ключ'}
          onClick={() => setShown((v) => !v)}
        >
          {shown ? <EyeOffIcon /> : <EyeIcon />}
        </button>
        <button type="button" className="small-btn key-save" onClick={save} disabled={busy || (!hasKey && !value.trim())}>
          Сохранить
        </button>
      </div>
      {hasKey && !value.trim() && <div className="key-hint">Пустое поле и «Сохранить» удалят ключ.</div>}
      {msg && <div className={`key-msg${msg.ok ? '' : ' is-error key-error'}`}>{msg.text}</div>}
    </div>
  )
}

export default function SettingsModal({ columns, hasKey, onSaveKey, onToggle, onReset, onClose }) {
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
          <KeySection hasKey={hasKey} onSaveKey={onSaveKey} />
        </div>
      </div>
    </div>
  )
}
