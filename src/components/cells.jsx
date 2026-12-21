// Содержимое ячеек таблицы по ключу колонки.
import { useState } from 'react'
import { WarnIcon } from './icons.jsx'
import { calcDelta, deltaTip, formatCount, formatDate, formatPercent, formatRelative, formatViewsSubs } from '../lib/format.js'

const MAX_COMMENT_CHIPS = 3
const Dash = ({ title }) => (
  <span className="dash" title={title}>
    —
  </span>
)

function Chips({ items, max }) {
  const shown = max ? items.slice(0, max) : items
  const more = items.length - shown.length
  return (
    <div className="chips">
      {shown.map((c) => (
        <span key={c.name} className={`chip tone-${c.color}`}>
          {c.name}
        </span>
      ))}
      {more > 0 && <span className="chip-more">+{more}</span>}
    </div>
  )
}

// Картинка канала; если адреса нет или она не загрузилась, цветной квадрат с первой буквой
function Avatar({ row }) {
  const [failed, setFailed] = useState(false)
  if (row.avatarUrl && !failed) {
    return (
      <img
        className="avatar avatar-img"
        src={row.avatarUrl}
        alt=""
        loading="lazy"
        referrerPolicy="no-referrer"
        onError={() => setFailed(true)}
      />
    )
  }
  return (
    <span className={`avatar tone-${row.avatarTone}`} aria-hidden="true">
      {row.title.trim().charAt(0).toUpperCase()}
    </span>
  )
}

const CELLS = {
  name: (row) => (
    <a className="name" href={row.url} target="_blank" rel="noopener noreferrer">
      <Avatar key={row.avatarUrl ?? 'none'} row={row} />
      <span className="name-text" title={row.title}>
        {row.title}
      </span>
      {row.isUnavailable && (
        <span className="unavail" title="Канал не найден на YouTube — возможно, удалён или забанен">
          <WarnIcon />
        </span>
      )}
    </a>
  ),

  niche: (row) => (row.niches.length ? <Chips items={row.niches} /> : null),

  subscribers: (row, { deltaVisible }) => {
    if (row.subscribers == null) return <Dash />
    const delta = deltaVisible ? calcDelta(row.subscribers, row.subscribersPrev) : null
    return (
      <div className="subs">
        <span className="num">{formatCount(row.subscribers)}</span>
        {delta && (
          <span className={`delta delta--${delta.tone}`} title={deltaTip(row.subscribers, row.subscribersPrev, row.subscribersAtAdd)}>
            {delta.text}
          </span>
        )}
      </div>
    )
  },

  er: (row) => {
    const er = row.er
    if (!er || er.value == null) return <Dash title={er?.reason ?? undefined} />
    return (
      <span className="num" title={er.reason ?? undefined}>
        {er.approx ? '~' : ''}
        {formatPercent(er.value)}
      </span>
    )
  },

  views_subs: (row) =>
    row.viewsSubs == null ? (
      <Dash title={row.viewsSubsTip} />
    ) : (
      <span className="num" title={row.viewsSubsTip}>
        {formatViewsSubs(row.viewsSubs)}
      </span>
    ),

  last_upload: (row) =>
    row.lastUpload ? (
      <span title={formatDate(row.lastUpload)}>{formatRelative(row.lastUpload)}</span>
    ) : (
      <Dash title={row.dashTip} />
    ),

  date: (row) => {
    const f = row.firstVideo
    if (!f?.date) return <Dash title={row.dashTip} />
    return (
      <span className="num" title={f.capped ? 'канал старше, показаны последние 500 видео' : undefined}>
        {f.capped ? '<' : ''}
        {formatDate(f.date)}
      </span>
    )
  },

  comment: (row) => (
    <>
      {row.chips.length > 0 && <Chips items={row.chips} max={MAX_COMMENT_CHIPS} />}
      {row.hasNote && <span className="note-dot" aria-label="есть заметка" />}
    </>
  ),

  similar: () => null,
}

export function renderCell(key, row, ctx) {
  return CELLS[key](row, ctx)
}

// Подсказка для ячеек со списками плашек (полный список)
export function cellTitle(key, row) {
  if (key === 'niche' && row.niches.length) return row.niches.map((n) => n.name).join(', ')
  if (key === 'comment' && row.chips.length) return row.chips.map((n) => n.name).join(', ')
  return undefined
}
