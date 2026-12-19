// Поповер выбора ниш или плашек комментария + заметки. Рисуется через портал в body,
// чтобы контейнер таблицы (overflow: auto) его не обрезал.
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

const cssPx = (name) => parseFloat(getComputedStyle(document.documentElement).getPropertyValue(name)) || 0

export default function CellPopover({ kind, row, items, selectedIds, rect, onToggle, onNote, onNoteFlush, onClose, anchorId }) {
  const ref = useRef(null)
  const [pos, setPos] = useState(null)
  const [query, setQuery] = useState('')
  const noteFlush = useRef(onNoteFlush)
  noteFlush.current = onNoteFlush

  // Координаты в пределах окна: если снизу не помещается, открываем сверху
  useLayoutEffect(() => {
    const MARGIN = cssPx('--pop-margin')
    const GAP = cssPx('--pop-gap')
    const el = ref.current
    const w = el.offsetWidth
    const h = el.offsetHeight
    const left = Math.min(Math.max(MARGIN, rect.left), window.innerWidth - w - MARGIN)
    let top = rect.bottom + GAP
    if (top + h > window.innerHeight - MARGIN) {
      const above = rect.top - GAP - h
      top = above >= MARGIN ? above : Math.max(MARGIN, window.innerHeight - h - MARGIN)
    }
    setPos({ left, top })
  }, [rect])

  // Закрытие: клик снаружи, Esc, изменение размера окна
  useEffect(() => {
    const onDown = (e) => {
      if (ref.current && !ref.current.contains(e.target)) onClose(e.target)
    }
    const onKey = (e) => e.key === 'Escape' && onClose(null)
    const onResize = () => onClose(null)
    document.addEventListener('mousedown', onDown, true)
    window.addEventListener('keydown', onKey)
    window.addEventListener('resize', onResize)
    return () => {
      document.removeEventListener('mousedown', onDown, true)
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('resize', onResize)
    }
  }, [onClose])

  // Недописанная заметка сохраняется при закрытии поповера
  useEffect(() => () => kind === 'comment' && noteFlush.current(row.id), [kind, row.id])

  const selected = new Set(selectedIds)
  const q = query.trim().toLowerCase()
  const shown = kind === 'niche' && q ? items.filter((i) => i.name.toLowerCase().includes(q)) : items

  return createPortal(
    <div
      ref={ref}
      className="popover"
      data-anchor={anchorId}
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, opacity: 0 }}
    >
      {kind === 'niche' ? (
        <>
          <input
            className="pop-search"
            type="text"
            placeholder="Поиск ниши"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoFocus
          />
          <div className="pop-list">
            {items.length === 0 && <div className="pop-empty">Список ниш пуст</div>}
            {items.length > 0 && shown.length === 0 && <div className="pop-empty">Ничего не найдено</div>}
            {shown.map((n) => (
              <button
                type="button"
                key={n.id}
                className="pop-item"
                aria-pressed={selected.has(n.id)}
                onClick={() => onToggle(row.id, n.id)}
              >
                <span className={`chip tone-${n.color}`}>{n.name}</span>
                <span className="pop-check">{selected.has(n.id) ? '✓' : ''}</span>
              </button>
            ))}
          </div>
        </>
      ) : (
        <>
          <div className="pop-chips">
            {items.length === 0 && <div className="pop-empty">Список плашек пуст</div>}
            {items.map((c) => (
              <button
                type="button"
                key={c.id}
                className={`chip chip-pick tone-${c.color}${selected.has(c.id) ? ' is-on' : ''}`}
                aria-pressed={selected.has(c.id)}
                onClick={() => onToggle(row.id, c.id)}
              >
                {c.name}
              </button>
            ))}
          </div>
          <div className="pop-label">Заметка</div>
          <textarea
            className="pop-note"
            rows={4}
            placeholder="Текст заметки"
            value={row.note ?? ''}
            onChange={(e) => onNote(row.id, e.target.value)}
            onFocus={(e) => e.target.setSelectionRange(e.target.value.length, e.target.value.length)}
            autoFocus
          />
        </>
      )}
    </div>,
    document.body,
  )
}
