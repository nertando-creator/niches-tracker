// Части нижней полосы: слот через портал, плашка отмены удаления, счётчик квоты.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { QUOTA_LIMIT } from '../hooks/useQuota.js'
import { formatThousands } from '../lib/format.js'

export function FooterSlot({ id, children }) {
  const [el, setEl] = useState(null)
  useEffect(() => setEl(document.getElementById(id)), [id])
  return el ? createPortal(children, el) : null
}

export function UndoToast({ onUndo }) {
  return (
    <div className="undo-toast" role="status">
      <span>Удалено</span>
      <span className="undo-sep">·</span>
      <button type="button" className="undo-btn" onClick={onUndo}>
        Отменить
      </button>
    </div>
  )
}

export function QuotaCounter({ units }) {
  return (
    <span className="quota" title="Расход квоты YouTube API за сегодня (по тихоокеанскому времени)">
      API: {formatThousands(units)} / {formatThousands(QUOTA_LIMIT)}
    </span>
  )
}

export function RefreshProgress({ done, total }) {
  return (
    <span className="refresh-progress" role="status">
      Обновление {done} / {total}…
    </span>
  )
}
