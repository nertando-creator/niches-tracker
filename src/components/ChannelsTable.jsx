import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { getCoreRowModel, getSortedRowModel, useReactTable } from '@tanstack/react-table'
import { COLUMN_BY_KEY } from '../lib/columns.js'
import { cellTitle, renderCell } from './cells.jsx'
import { EyeIcon, EyeOffIcon, SortArrow } from './icons.jsx'

// ---------- Окно отрисовки для длинных таблиц ----------
// До VIRTUAL_MIN строк рисуем все. Больше: в DOM только видимые строки и запас, остальное занимают распорки.
// Высота строки фиксирована (--row-h), поэтому окно считается без измерений.
const VIRTUAL_MIN = 120
const OVERSCAN = 12 // запас строк сверху и снизу
const SCROLL_STEP = 6 // окно пересчитываем не чаще, чем раз в 6 строк прокрутки
const cssRowHeight = () => {
  const v = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--row-h'))
  return v > 0 ? v : 38
}

// ---------- Сортировка: значения для сравнения ----------
// undefined = «пусто», такие строки всегда внизу (sortUndefined: 'last')
const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })
const time = (v) => (v ? new Date(v).getTime() : undefined)
const ACCESSORS = {
  name: (r) => r.title,
  subscribers: (r) => r.subscribers ?? undefined,
  er: (r) => r.er?.value ?? undefined,
  views_subs: (r) => r.viewsSubs ?? undefined,
  last_upload: (r) => time(r.lastUpload),
  date: (r) => time(r.firstVideo?.date),
}

function makeColumnDef(key) {
  const def = COLUMN_BY_KEY[key]
  return {
    id: key,
    header: def.title,
    accessorFn: ACCESSORS[key] ?? (() => undefined),
    enableSorting: def.sortable,
    sortDescFirst: !!def.descFirst,
    sortUndefined: 'last',
    sortingFn:
      key === 'name' ? (a, b, id) => collator.compare(a.getValue(id), b.getValue(id)) : 'basic',
  }
}

// Распорка вместо строк, которых нет в DOM: держит высоту и положение полосы прокрутки
const SpacerRow = ({ height, cols }) => (
  <tr className="spacer-row" aria-hidden="true">
    <td colSpan={cols} style={{ height }} />
  </tr>
)

// Строка тела. memo: при растягивании колонок, сортировке, тиках обновления и смене квоты
// перерисовываются только те строки, у которых изменились данные (ширины живут в colgroup)
const BodyRow = memo(function BodyRow({ row, odd, keysSig, deltaVisible, activeKey, onCellClick, onNameHover }) {
  return (
    <tr className={odd ? 'is-odd' : undefined}>
      {keysSig.split(',').map((key) => (
        <td
          key={key}
          className={`cell cell--${key}${key === 'name' ? ' col-name' : ''}${activeKey === key ? ' is-active' : ''}`}
          title={cellTitle(key, row)}
          onClick={key === 'niche' || key === 'comment' ? (e) => onCellClick(key, row.id, e.currentTarget) : undefined}
          onMouseEnter={key === 'name' ? () => onNameHover(row.id) : undefined}
          onMouseMove={key === 'name' ? () => onNameHover(row.id) : undefined} // после удаления любое движение мыши снова «наводит» на строку под курсором
          onMouseLeave={key === 'name' ? () => onNameHover(null) : undefined}
        >
          {renderCell(key, row, { deltaVisible })}
        </td>
      ))}
    </tr>
  )
})

export default function ChannelsTable({
  rows,
  columns,
  deltaVisible,
  emptyText,
  activeCell,
  onToggleDelta,
  onResize,
  onMove,
  onCellClick,
  onNameHover,
  onBodyScroll,
}) {
  const [sorting, setSorting] = useState([])
  const visible = useMemo(() => columns.filter((c) => c.visible), [columns])
  const keysSig = visible.map((c) => c.key).join(',')
  const tableColumns = useMemo(() => keysSig.split(',').map(makeColumnDef), [keysSig])

  const table = useReactTable({
    data: rows,
    columns: tableColumns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getRowId: (r) => r.id,
    enableSortingRemoval: true,
    enableMultiSort: false,
  })

  // ---------- Ширина: последняя колонка занимает свободное место ----------
  const wrapRef = useRef(null)
  const [wrapW, setWrapW] = useState(0)
  const [wrapH, setWrapH] = useState(0)
  const [rowH] = useState(cssRowHeight)
  const [scrollTop, setScrollTop] = useState(0) // округлено до SCROLL_STEP строк
  useLayoutEffect(() => {
    const el = wrapRef.current
    const update = () => {
      setWrapW(el.clientWidth)
      setWrapH(el.clientHeight)
    }
    const ro = new ResizeObserver(update)
    ro.observe(el)
    update()
    return () => ro.disconnect()
  }, [])
  const sumW = visible.reduce((s, c) => s + c.width, 0)
  const tableW = Math.max(sumW, wrapW)
  const stretched = sumW <= wrapW // последняя колонка занимает свободное место

  // ---------- Растягивание колонки за правую границу заголовка ----------
  const startResize = (e, key) => {
    e.preventDefault()
    e.stopPropagation()
    const startX = e.clientX
    const startW = e.currentTarget.parentElement.getBoundingClientRect().width
    const min = COLUMN_BY_KEY[key].min
    document.body.classList.add('is-resizing')
    const move = (ev) => onResize(key, Math.max(min, Math.round(startW + ev.clientX - startX)))
    const up = () => {
      window.removeEventListener('mousemove', move)
      window.removeEventListener('mouseup', up)
      document.body.classList.remove('is-resizing')
    }
    window.addEventListener('mousemove', move)
    window.addEventListener('mouseup', up)
  }

  // ---------- Перетаскивание заголовков (HTML5 drag-and-drop) ----------
  const dragKeyRef = useRef(null)
  const suppressClick = useRef(false)
  const [dragKey, setDragKey] = useState(null)
  const [over, setOver] = useState(null) // { key, side }

  const resetDrag = () => {
    dragKeyRef.current = null
    setDragKey(null)
    setOver(null)
  }
  const onDragStart = (e, key) => {
    dragKeyRef.current = key
    e.dataTransfer.effectAllowed = 'move'
    e.dataTransfer.setData('text/plain', key)
    setTimeout(() => dragKeyRef.current && setDragKey(key), 0) // меняем DOM после старта, иначе Chrome отменяет перенос
  }
  const onDragEnd = () => {
    suppressClick.current = true
    setTimeout(() => (suppressClick.current = false), 50)
    resetDrag()
  }
  // Перед Name ничего ставить нельзя: на Name линия всегда справа
  const sideFor = (e, key) => {
    const rect = e.currentTarget.getBoundingClientRect()
    return key === 'name' || e.clientX - rect.left >= rect.width / 2 ? 'after' : 'before'
  }
  const onDragOver = (e, key) => {
    if (!dragKeyRef.current) return
    e.preventDefault()
    e.dataTransfer.dropEffect = 'move'
    if (key === dragKeyRef.current) return setOver(null)
    const side = sideFor(e, key)
    setOver((p) => (p && p.key === key && p.side === side ? p : { key, side }))
  }
  // Позиция считается прямо из события drop, а не из state: быстрый бросок не промахнётся
  const onDrop = (e, key) => {
    e.preventDefault()
    const from = dragKeyRef.current
    if (from && from !== key) onMove(from, key, sideFor(e, key))
    resetDrag()
  }

  const headers = table.getHeaderGroups()[0].headers

  // Какие строки сейчас в DOM
  const allRows = table.getRowModel().rows
  const windowed = allRows.length > VIRTUAL_MIN && wrapH > 0
  const start = windowed ? Math.min(Math.max(0, Math.floor(scrollTop / rowH) - OVERSCAN), allRows.length) : 0
  const end = windowed ? Math.min(allRows.length, Math.ceil((scrollTop + wrapH) / rowH) + OVERSCAN + SCROLL_STEP) : allRows.length

  return (
    <div
      className="table-wrap"
      ref={wrapRef}
      onScroll={(e) => {
        onBodyScroll()
        const step = rowH * SCROLL_STEP
        const st = Math.floor(e.currentTarget.scrollTop / step) * step
        setScrollTop((prev) => (prev === st ? prev : st))
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOver(null)
      }}
    >
      <table className="grid" style={{ width: tableW || undefined }}>
        <colgroup>
          {visible.map((c, i) => (
            <col key={c.key} style={i === visible.length - 1 ? undefined : { width: c.width }} />
          ))}
        </colgroup>
        <thead>
          <tr>
            {headers.map((h, index) => {
              const key = h.column.id
              const def = COLUMN_BY_KEY[key]
              const sorted = h.column.getIsSorted()
              const canSort = h.column.getCanSort()
              const hideResizer = index === headers.length - 1 && stretched
              const cls = [
                'th',
                key === 'name' && 'col-name',
                dragKey === key && 'is-dragging',
                over?.key === key && over.side === 'before' && 'drop-before',
                over?.key === key && over.side === 'after' && 'drop-after',
              ]
                .filter(Boolean)
                .join(' ')
              return (
                <th
                  key={key}
                  className={cls}
                  aria-sort={sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : undefined}
                  onDragOver={(e) => onDragOver(e, key)}
                  onDrop={(e) => onDrop(e, key)}
                >
                  <div
                    className={`th-inner${canSort ? ' is-sortable' : ''}`}
                    draggable={!def.pinned}
                    onDragStart={(e) => onDragStart(e, key)}
                    onDragEnd={onDragEnd}
                    onClick={() => {
                      if (canSort && !suppressClick.current) h.column.toggleSorting(undefined, false)
                    }}
                  >
                    <span className="th-title">{def.title}</span>
                    {sorted && <SortArrow dir={sorted} />}
                    {key === 'subscribers' && (
                      <button
                        type="button"
                        className="eye-btn"
                        title={deltaVisible ? 'Скрыть изменение подписчиков' : 'Показать изменение подписчиков'}
                        aria-pressed={deltaVisible}
                        onClick={(e) => {
                          e.stopPropagation()
                          onToggleDelta()
                        }}
                      >
                        {deltaVisible ? <EyeIcon /> : <EyeOffIcon />}
                      </button>
                    )}
                  </div>
                  {!hideResizer && (
                    <div className="resizer" onMouseDown={(e) => startResize(e, key)} onClick={(e) => e.stopPropagation()} />
                  )}
                </th>
              )
            })}
          </tr>
        </thead>
        <tbody>
          {start > 0 && <SpacerRow height={start * rowH} cols={visible.length} />}
          {allRows.slice(start, end).map((row, i) => (
            <BodyRow
              key={row.id}
              row={row.original}
              odd={(start + i) % 2 === 0}
              keysSig={keysSig}
              deltaVisible={deltaVisible}
              activeKey={activeCell && activeCell.id === row.id ? activeCell.key : null}
              onCellClick={onCellClick}
              onNameHover={onNameHover}
            />
          ))}
          {end < allRows.length && <SpacerRow height={(allRows.length - end) * rowH} cols={visible.length} />}
        </tbody>
      </table>
      {emptyText && <div className="empty">{emptyText}</div>}
    </div>
  )
}
