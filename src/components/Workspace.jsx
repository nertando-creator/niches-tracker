// Рабочая область после входа: таблица, окна, поповеры, удаление, квота.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import AddChannelModal from './AddChannelModal.jsx'
import CellPopover from './CellPopover.jsx'
import ChannelsTable from './ChannelsTable.jsx'
import { FooterSlot, QuotaCounter, RefreshProgress, UndoToast } from './FooterBits.jsx'
import SettingsModal from './SettingsModal.jsx'
import Toolbar from './Toolbar.jsx'
import { useChannels } from '../hooks/useChannels.js'
import { useQuota } from '../hooks/useQuota.js'
import { useRefresh } from '../hooks/useRefresh.js'
import { useSettings } from '../hooks/useSettings.js'
import { toneFor } from '../lib/format.js'
import { rowMetrics } from '../lib/metrics.js'

const isTyping = (el) => !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)

export default function Workspace() {
  const s = useSettings()
  const quota = useQuota()
  const data = useChannels({ apiKey: s.youtubeKey, onQuota: quota.add })
  const { rows: channels, niches, chips, deleteRow } = data
  const refresh = useRefresh({
    ready: s.ready && data.ready && quota.ready,
    apiKey: s.youtubeKey,
    onQuota: quota.add,
    getRows: data.getRows,
    patchRow: data.patchRow,
    lastRefreshAt: s.lastRefreshAt,
    onRefreshed: s.markRefreshed,
  })

  const [settingsOpen, setSettingsOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [pop, setPop] = useState(null) // { kind, rowId, anchor, rect }
  const hoveredRef = useRef(null)

  // Строки для таблицы: к данным из базы добавляем плашки из справочников.
  // Подготовленная строка кэшируется по объекту канала: при правке одного канала остальные остаются теми же
  // объектами, и memo-строки таблицы их не перерисовывают
  const decor = useRef({ niches: null, chips: null, map: new WeakMap() })
  const rows = useMemo(() => {
    const c = decor.current
    if (c.niches !== niches || c.chips !== chips) {
      c.niches = niches
      c.chips = chips
      c.map = new WeakMap()
    }
    return channels.map((ch) => {
      let d = c.map.get(ch)
      if (!d) {
        d = {
          ...ch,
          niches: niches.filter((n) => ch.nicheIds.includes(n.id)),
          chips: chips.filter((n) => ch.chipIds.includes(n.id)),
          hasNote: !!ch.note?.trim(),
          avatarTone: toneFor(ch.title),
          ...rowMetrics(ch), // er, viewsSubs, lastUpload, firstVideo и подсказки
        }
        c.map.set(ch, d)
      }
      return d
    })
  }, [channels, niches, chips])

  const onNameHover = useCallback((id) => {
    hoveredRef.current = id
  }, [])
  const onBodyScroll = useCallback(() => setPop(null), [])

  const closePop = useCallback((target) => {
    // Клик по той же ячейке сам переключит поповер в onCellClick
    setPop((p) => (p && target instanceof Node && p.anchor.contains(target) ? p : null))
  }, [])

  const onCellClick = useCallback((kind, rowId, anchor) => {
    setPop((p) => (p && p.rowId === rowId && p.kind === kind ? null : { kind, rowId, anchor, rect: anchor.getBoundingClientRect() }))
  }, [])

  // Если строка пропала (удаление), поповер закрывается
  useEffect(() => {
    setPop((p) => (p && !channels.some((c) => c.id === p.rowId) ? null : p))
  }, [channels])

  // Backspace над ячейкой Name удаляет строку (с отменой на 3 секунды)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== 'Backspace' || e.repeat || !hoveredRef.current) return
      if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return // Ctrl+Backspace и подобные сочетания не удаляют
      if (isTyping(document.activeElement) || isTyping(e.target)) return
      if (document.querySelector('.overlay, .popover, .logs-panel')) return
      e.preventDefault()
      const id = hoveredRef.current
      hoveredRef.current = null
      deleteRow(id)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [deleteRow])

  if (!s.ready || !data.ready || !quota.ready) return <div className="center muted">Загрузка…</div>

  const popRow = pop && rows.find((r) => r.id === pop.rowId)
  const emptyText = data.loadError
    ? 'Не удалось загрузить каналы. Подробности в «Логи».'
    : rows.length === 0
      ? 'Каналов пока нет, нажми +'
      : null

  return (
    <div className="workspace">
      <Toolbar
        onAdd={() => setAddOpen(true)}
        onOpenSettings={() => setSettingsOpen(true)}
        onRefresh={refresh.run}
        refreshing={refresh.running}
        refreshLocked={refresh.locked}
        refreshTitle={refresh.title}
      />
      <ChannelsTable
        rows={rows}
        columns={s.columns}
        deltaVisible={s.deltaVisible}
        emptyText={emptyText}
        activeCell={pop ? { id: pop.rowId, key: pop.kind } : null}
        onToggleDelta={s.toggleDelta}
        onResize={s.setWidth}
        onMove={s.moveColumn}
        onCellClick={onCellClick}
        onNameHover={onNameHover}
        onBodyScroll={onBodyScroll}
      />
      {popRow && (
        <CellPopover
          key={`${pop.kind}:${pop.rowId}`}
          anchorId={`${pop.kind}:${pop.rowId}`}
          kind={pop.kind}
          row={popRow}
          items={pop.kind === 'niche' ? niches : chips}
          selectedIds={pop.kind === 'niche' ? popRow.nicheIds : popRow.chipIds}
          rect={pop.rect}
          onToggle={pop.kind === 'niche' ? data.toggleNiche : data.toggleChip}
          onNote={data.setNote}
          onNoteFlush={data.flushNote}
          onClose={closePop}
        />
      )}
      {settingsOpen && (
        <SettingsModal
          columns={s.columns}
          hasKey={!!s.youtubeKey}
          onSaveKey={s.saveKey}
          onToggle={s.toggleVisible}
          onReset={s.resetColumns}
          onClose={() => setSettingsOpen(false)}
        />
      )}
      {addOpen && <AddChannelModal onAdd={data.addChannel} onClose={() => setAddOpen(false)} />}
      <FooterSlot id="footer-left">
        {refresh.running && <RefreshProgress done={refresh.done} total={refresh.total} />}
        {data.pending && <UndoToast onUndo={data.undo} />}
      </FooterSlot>
      <FooterSlot id="footer-quota">
        <QuotaCounter units={quota.units} />
      </FooterSlot>
    </div>
  )
}
