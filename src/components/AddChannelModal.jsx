import { useEffect, useState } from 'react'
import { CloseIcon } from './icons.jsx'

// Окно «+»: одна ссылка или @handle, Enter отправляет
export default function AddChannelModal({ onAdd, onClose }) {
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [step, setStep] = useState('find') // find | metrics
  const [error, setError] = useState('')

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const submit = async (e) => {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setStep('find')
    setError('')
    try {
      await onAdd(value, setStep)
      onClose()
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <form className="add-modal" role="dialog" aria-modal="true" aria-label="Добавить канал" onSubmit={submit}>
        <div className="add-head">
          <h2 className="modal-title">Добавить канал</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Закрыть">
            <CloseIcon />
          </button>
        </div>
        <div className="add-row">
          <input
            className="field add-field"
            type="text"
            name="channel"
            placeholder="Ссылка на канал или @handle"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            autoComplete="off"
            spellCheck={false}
            autoFocus
          />
          <button type="submit" className="primary-btn add-btn" disabled={busy}>
            {busy ? (step === 'metrics' ? 'Считаем метрики…' : 'Ищем канал…') : 'Добавить'}
          </button>
        </div>
        {error && (
          <div className="form-error" role="alert">
            {error}
          </div>
        )}
      </form>
    </div>
  )
}
