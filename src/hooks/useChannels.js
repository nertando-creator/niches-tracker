// Каналы, справочники ниш и плашек, заметки, удаление с отменой.
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  deleteChannel,
  deleteChannelOnClose,
  insertChannel,
  loadChannels,
  loadDictionaries,
  saveNote,
  setChipLink,
  setNicheLink,
  upsertChannelMetrics,
} from '../lib/db.js'
import { describeError, logError, logInfo } from '../lib/logger.js'
import { fetchChannel, fetchChannelMetrics, parseChannelInput, YouTubeError } from '../lib/youtube.js'

export const UNDO_MS = 3000
const NOTE_SAVE_DELAY = 500
const DUPLICATE = 'Этот канал уже есть в таблице.'
const NO_KEY = 'Ключ YouTube API не задан. Добавь его в настройках (шестерёнка).'

// Строки идут по addedAt: новые сверху
function insertSorted(rows, row) {
  const i = rows.findIndex((r) => r.addedAt < row.addedAt)
  return i === -1 ? [...rows, row] : [...rows.slice(0, i), row, ...rows.slice(i)]
}

export function useChannels({ apiKey, onQuota }) {
  const [rows, setRowsState] = useState([])
  const rowsRef = useRef([])
  const [dicts, setDicts] = useState({ niches: [], chips: [] })
  const [status, setStatus] = useState('loading') // loading | ready | error
  const [pending, setPending] = useState(null) // ожидающее удаление { row, timer }
  const pendingRef = useRef(null)
  const noteTimers = useRef(new Map())

  const setRows = useCallback((next) => {
    rowsRef.current = typeof next === 'function' ? next(rowsRef.current) : next
    setRowsState(rowsRef.current)
  }, [])

  // Для обновления: текущие строки и точечная правка строки (остальные строки остаются теми же объектами)
  const getRows = useCallback(() => rowsRef.current, [])
  const patchRow = useCallback(
    (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r))),
    [setRows],
  )

  // ---------- Загрузка ----------
  useEffect(() => {
    let alive = true
    Promise.all([loadDictionaries().catch(() => ({ niches: [], chips: [] })), loadChannels()])
      .then(([d, list]) => {
        if (!alive) return
        setDicts(d)
        setRows(list)
        setStatus('ready')
      })
      .catch(() => alive && setStatus('error')) // текст ошибки уже в «Логах»
    return () => {
      alive = false
    }
  }, [setRows])

  // ---------- Добавление ----------
  const addChannel = useCallback(
    async (input, onStep) => {
      const parsed = parseChannelInput(input)
      if (parsed.error) throw new Error(parsed.error)
      if (!apiKey) {
        logInfo('youtube', 'Добавление канала: ключ YouTube API не задан')
        throw new Error(NO_KEY)
      }
      const has = (id) => rowsRef.current.some((r) => r.youtubeChannelId === id)
      if (parsed.type === 'id' && has(parsed.id)) {
        logInfo('channels', 'Дубль: канал уже есть в таблице (проверено до запроса в API)')
        throw new Error(DUPLICATE) // без запроса в API
      }

      const ch = await fetchChannel(parsed, apiKey, { onQuota }) // ошибки уже в «Логах»
      if (has(ch.youtubeChannelId)) {
        logInfo('channels', 'Дубль: канал уже есть в таблице (найден после ответа YouTube, запись пропущена)')
        throw new Error(DUPLICATE)
      }

      let row
      try {
        row = await insertChannel(ch) // канал сохраняется сразу, до шага с видео
      } catch (e) {
        if (e?.code === '23505') {
          logInfo('channels', 'Дубль: канал уже есть в таблице (код 23505 от Supabase)')
          throw new Error(DUPLICATE)
        }
        throw new Error('Не удалось сохранить канал в базе. Подробности в «Логах».')
      }

      // Метрики: при любой ошибке канал остаётся в базе и в таблице, а метрики показываются как «—»
      onStep?.('metrics')
      try {
        const metrics = await fetchChannelMetrics(ch, apiKey, { onQuota })
        await upsertChannelMetrics(row.id, metrics)
        row = { ...row, metrics }
      } catch (e) {
        logError('metrics', `Метрики канала «${ch.title}» не загружены: ${e instanceof YouTubeError ? e.message : describeError(e)}`)
        row = { ...row, metricsError: true }
      }
      setRows((rs) => insertSorted(rs, row))
    },
    [apiKey, onQuota, setRows],
  )

  // ---------- Ниши и плашки (оптимистично, при ошибке откат) ----------
  const toggleLink = useCallback(
    (field, save) => (rowId, itemId) => {
      const row = rowsRef.current.find((r) => r.id === rowId)
      if (!row) return
      const turnOn = !row[field].includes(itemId)
      const apply = (on) =>
        setRows((rs) =>
          rs.map((r) =>
            r.id !== rowId ? r : { ...r, [field]: on ? [...r[field], itemId] : r[field].filter((i) => i !== itemId) },
          ),
        )
      apply(turnOn)
      save(rowId, itemId, turnOn).catch(() => apply(!turnOn))
    },
    [setRows],
  )
  const toggleNiche = useCallback((rowId, id) => toggleLink('nicheIds', setNicheLink)(rowId, id), [toggleLink])
  const toggleChip = useCallback((rowId, id) => toggleLink('chipIds', setChipLink)(rowId, id), [toggleLink])

  // ---------- Заметка: в UI сразу, в базу с паузой ----------
  const writeNote = useCallback((rowId) => {
    const row = rowsRef.current.find((r) => r.id === rowId)
    if (!row) return
    saveNote(rowId, (row.note ?? '').trim() === '' ? null : row.note).catch(() => {})
  }, [])

  const setNote = useCallback(
    (rowId, text) => {
      setRows((rs) => rs.map((r) => (r.id === rowId ? { ...r, note: text } : r)))
      clearTimeout(noteTimers.current.get(rowId))
      noteTimers.current.set(rowId, setTimeout(() => {
        noteTimers.current.delete(rowId)
        writeNote(rowId)
      }, NOTE_SAVE_DELAY))
    },
    [setRows, writeNote],
  )

  const flushNote = useCallback(
    (rowId) => {
      if (!noteTimers.current.has(rowId)) return
      clearTimeout(noteTimers.current.get(rowId))
      noteTimers.current.delete(rowId)
      writeNote(rowId)
    },
    [writeNote],
  )

  // ---------- Удаление с отменой на 3 секунды ----------
  const commitDelete = useCallback(
    (p) => {
      clearTimeout(p.timer)
      if (pendingRef.current === p) {
        pendingRef.current = null
        setPending(null)
      }
      deleteChannel(p.row.id).catch(() => {
        // не удалилось: возвращаем строку (ошибка уже в «Логах»)
        setRows((rs) => (rs.some((r) => r.id === p.row.id) ? rs : insertSorted(rs, p.row)))
      })
    },
    [setRows],
  )

  const deleteRow = useCallback(
    (rowId) => {
      const row = rowsRef.current.find((r) => r.id === rowId)
      if (!row) return
      if (pendingRef.current) commitDelete(pendingRef.current) // предыдущая уходит в базу сразу
      const noteDirty = noteTimers.current.has(rowId)
      clearTimeout(noteTimers.current.get(rowId))
      noteTimers.current.delete(rowId)
      setRows((rs) => rs.filter((r) => r.id !== rowId))
      const p = { row, noteDirty, timer: setTimeout(() => commitDelete(p), UNDO_MS) }
      pendingRef.current = p
      setPending(p)
    },
    [commitDelete, setRows],
  )

  const undo = useCallback(() => {
    const p = pendingRef.current
    if (!p) return
    clearTimeout(p.timer)
    pendingRef.current = null
    setPending(null)
    setRows((rs) => insertSorted(rs, p.row))
    if (p.noteDirty) writeNote(p.row.id) // заметка не успела записаться до удаления
  }, [setRows, writeNote])

  // Закрытие вкладки: досылаем ожидающее удаление, пока вкладка жива
  useEffect(() => {
    const onClose = () => {
      const p = pendingRef.current
      if (!p) return
      clearTimeout(p.timer)
      pendingRef.current = null
      deleteChannelOnClose(p.row.id)
    }
    window.addEventListener('pagehide', onClose)
    window.addEventListener('beforeunload', onClose)
    const timers = noteTimers.current
    return () => {
      window.removeEventListener('pagehide', onClose)
      window.removeEventListener('beforeunload', onClose)
      // выход со страницы: недописанные заметки и удаление не теряем
      timers.forEach((t, id) => {
        clearTimeout(t)
        writeNote(id)
      })
      timers.clear()
      if (pendingRef.current) commitDelete(pendingRef.current)
    }
  }, [commitDelete, writeNote])


  return {
    ready: status !== 'loading',
    loadError: status === 'error',
    rows,
    niches: dicts.niches,
    chips: dicts.chips,
    pending,
    getRows,
    patchRow,
    addChannel,
    toggleNiche,
    toggleChip,
    setNote,
    flushNote,
    deleteRow,
    undo,
  }
}
