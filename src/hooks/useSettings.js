// Настройки колонок: загрузка до показа таблицы, сохранение в Supabase.
import { useCallback, useEffect, useRef, useState } from 'react'
import { defaultColumns } from '../lib/columns.js'
import { loadSettings, saveLastRefresh, saveSettings, saveSettingsOnClose, saveYoutubeKey } from '../lib/db.js'
import { logError, logInfo, setSecret } from '../lib/logger.js'

const WIDTH_SAVE_DELAY = 800

export function useSettings() {
  const [state, setState] = useState(null) // { columns, deltaVisible }
  const [youtubeKey, setYoutubeKey] = useState(null)
  const [lastRefreshAt, setLastRefreshAt] = useState(null)
  const stateRef = useRef(null)
  const pending = useRef(null)
  const timer = useRef(null)

  const commit = useCallback((next) => {
    stateRef.current = next
    setState(next)
  }, [])

  useEffect(() => {
    let alive = true
    loadSettings()
      .then((s) => {
        if (!alive) return
        if (s.created) logInfo('settings', 'Строка настроек создана при первом входе.')
        setSecret('youtube', s.youtubeKey) // с этого момента ключ маскируется в «Логах»
        setYoutubeKey(s.youtubeKey)
        setLastRefreshAt(s.lastRefreshAt ?? null)
        commit({ columns: s.columns, deltaVisible: s.deltaVisible })
      })
      .catch(() => {
        // Текст ошибки уже записан в db.js
        logError('settings', 'Настройки не загрузились, использую значения по умолчанию.')
        if (alive) commit({ columns: defaultColumns(), deltaVisible: true })
      })
    return () => {
      alive = false
    }
  }, [commit])

  // Отправляет накопленное. Ошибку пишет db.js, здесь только не даём ей упасть
  const flush = useCallback(async () => {
    clearTimeout(timer.current)
    timer.current = null
    const patch = pending.current
    if (!patch) return
    pending.current = null
    try {
      await saveSettings(patch)
    } catch {
      // уже в «Логах»
    }
  }, [])

  const apply = useCallback(
    (mutate, delay) => {
      const cur = stateRef.current
      if (!cur) return
      const next = mutate(cur)
      if (next === cur) return
      commit(next)
      pending.current = { columns: next.columns, deltaVisible: next.deltaVisible }
      clearTimeout(timer.current)
      if (delay > 0) timer.current = setTimeout(flush, delay)
      else flush()
    },
    [commit, flush],
  )

  // При закрытии вкладки досылаем то, что ещё ждёт паузы
  useEffect(() => {
    const onClose = () => {
      if (!pending.current) return
      saveSettingsOnClose(pending.current)
      pending.current = null
    }
    window.addEventListener('pagehide', onClose)
    window.addEventListener('beforeunload', onClose)
    return () => {
      window.removeEventListener('pagehide', onClose)
      window.removeEventListener('beforeunload', onClose)
      flush()
    }
  }, [flush])

  const setWidth = useCallback(
    (key, width) =>
      apply(
        (cur) => ({ ...cur, columns: cur.columns.map((c) => (c.key === key ? { ...c, width } : c)) }),
        WIDTH_SAVE_DELAY,
      ),
    [apply],
  )

  const toggleVisible = useCallback(
    (key) => {
      if (key === 'name') return
      apply((cur) => ({ ...cur, columns: cur.columns.map((c) => (c.key === key ? { ...c, visible: !c.visible } : c)) }), 0)
    },
    [apply],
  )

  // Переносит колонку before/after целевой. Name всегда остаётся первой
  const moveColumn = useCallback(
    (from, to, side) => {
      if (from === 'name' || from === to) return
      apply((cur) => {
        const moving = cur.columns.find((c) => c.key === from)
        const rest = cur.columns.filter((c) => c.key !== from)
        let idx = rest.findIndex((c) => c.key === to)
        if (!moving || idx < 0) return cur
        idx += side === 'after' || to === 'name' ? 1 : 0
        rest.splice(Math.max(idx, 1), 0, moving)
        const same = rest.every((c, i) => c.key === cur.columns[i].key)
        return same ? cur : { ...cur, columns: rest }
      }, 0)
    },
    [apply],
  )

  // Пустое значение стирает ключ (null). Ключ регистрируется в логгере до запроса
  const saveKey = useCallback(async (value) => {
    const v = String(value ?? '').trim() || null
    if (v) setSecret('youtube', v)
    await saveYoutubeKey(v)
    if (!v) setSecret('youtube', null)
    setYoutubeKey(v)
  }, [])

  const resetColumns = useCallback(() => apply((cur) => ({ ...cur, columns: defaultColumns() }), 0), [apply])
  const toggleDelta = useCallback(() => apply((cur) => ({ ...cur, deltaVisible: !cur.deltaVisible }), 0), [apply])

  return {
    ready: state !== null,
    columns: state?.columns ?? [],
    deltaVisible: state?.deltaVisible ?? true,
    youtubeKey,
    saveKey,
    lastRefreshAt,
    // Время успешного обновления: блокирует кнопку на 12 часов, запись ошибки уже в «Логах»
    markRefreshed: async (iso) => {
      setLastRefreshAt(iso)
      try {
        await saveLastRefresh(iso)
      } catch {
        // уже в «Логах»
      }
    },
    setWidth,
    toggleVisible,
    moveColumn,
    resetColumns,
    toggleDelta,
  }
}
