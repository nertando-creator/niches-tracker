// Обновление каналов: карточки пачками по 50, затем видео-метрики с небольшим параллелизмом.
import { useCallback, useEffect, useRef, useState } from 'react'
import { updateChannel, upsertChannelMetrics } from '../lib/db.js'
import { describeError, logError, logInfo, logWarn } from '../lib/logger.js'
import { fetchChannelMetrics, fetchChannelsBatch, YouTubeError } from '../lib/youtube.js'

export const LOCK_MS = 12 * 3600e3 // после обновления кнопка недоступна 12 часов
export const AUTO_MS = 24 * 3600e3 // при заходе обновляем сами, если прошло больше 24 часов
const BATCH = 50 // каналов в одном channels.list
const WORKERS = 4 // каналов одновременно на шаге видео
const RETRIES = 2 // повторов при временном сбое сети, 5xx, 429

// «5 ч 12 мин» / «37 мин»
export function formatWait(ms) {
  const min = Math.max(1, Math.ceil(ms / 60000))
  const h = Math.floor(min / 60)
  return h ? `${h} ч ${String(min % 60).padStart(2, '0')} мин` : `${min} мин`
}

export function useRefresh({ ready, apiKey, onQuota, getRows, patchRow, lastRefreshAt, onRefreshed }) {
  const [state, setState] = useState({ running: false, done: 0, total: 0 })
  const [now, setNow] = useState(() => Date.now())
  const runningRef = useRef(false)
  const latest = useRef({})
  latest.current = { apiKey, onQuota, getRows, patchRow, lastRefreshAt, onRefreshed }

  // Раз в полминуты обновляем «сейчас»: так кнопка сама разблокируется
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 30000)
    return () => clearInterval(id)
  }, [])

  void now // раз в полминуты перерисовываемся, чтобы кнопка сама разблокировалась и подсказка шла вперёд
  const nowMs = Date.now()
  const lockedUntil = lastRefreshAt ? Date.parse(lastRefreshAt) + LOCK_MS : 0
  const locked = lockedUntil > nowMs

  // Закрытие или обновление вкладки во время обновления: предупреждение браузера
  useEffect(() => {
    if (!state.running) return
    const warn = (e) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [state.running])

  const run = useCallback(async () => {
    if (runningRef.current) return
    const { apiKey, onQuota, getRows, patchRow, onRefreshed } = latest.current
    const snapshot = getRows().slice()
    if (!apiKey) return void logInfo('refresh', 'Обновление не запущено: ключ YouTube API не задан')
    if (!snapshot.length) return void logInfo('refresh', 'Обновление не запущено: в таблице нет каналов')

    runningRef.current = true
    const total = snapshot.length
    let done = 0
    let updated = 0
    let failed = 0
    let fatal = null
    setState({ running: true, done: 0, total })
    const tick = () => setState({ running: true, done, total })
    const stillThere = (id) => getRows().some((r) => r.id === id)
    const reason = (e) => (e instanceof YouTubeError ? e.message : describeError(e))
    logInfo('refresh', `Обновление запущено: каналов ${total}`)

    try {
      // Шаг 1: карточки каналов и подписчики, пачками по 50
      const found = new Map()
      const skipped = new Set()
      for (let i = 0; i < total && !fatal; i += BATCH) {
        const part = snapshot.slice(i, i + BATCH)
        try {
          const m = await fetchChannelsBatch(part.map((r) => r.youtubeChannelId), apiKey, { onQuota, retries: RETRIES })
          for (const [id, ch] of m) found.set(id, ch)
        } catch (e) {
          if (e?.fatal) fatal = e
          else {
            part.forEach((r) => skipped.add(r.id))
            failed += part.length
            logError('refresh', `Не удалось получить данные каналов ${i + 1}–${i + part.length}: ${reason(e)}`)
          }
        }
      }
      done += skipped.size
      tick()

      // Шаг 2: по каждому каналу запись карточки и видео-метрики (4 канала одновременно)
      const queue = fatal ? [] : snapshot.filter((r) => !skipped.has(r.id))
      let next = 0
      const processOne = async (r) => {
        const cur = getRows().find((x) => x.id === r.id)
        if (!cur) return // канал удалили во время обновления
        const fresh = found.get(cur.youtubeChannelId)
        if (!fresh) {
          // YouTube канал не вернул: ничего не затираем и не удаляем, только помечаем
          if (await updateChannel(cur.id, { isUnavailable: true })) {
            patchRow(cur.id, { isUnavailable: true })
            logWarn('refresh', `Канал «${cur.title}» не найден на YouTube: возможно, удалён или забанен. Старые данные сохранены.`)
            updated += 1
          }
          return
        }
        const patch = {
          title: fresh.title,
          handle: fresh.handle,
          avatarUrl: fresh.avatarUrl,
          url: fresh.url,
          subscribers: fresh.subscribers,
          subscribersHidden: fresh.subscribersHidden,
          subscribersPrev: cur.subscribers ?? null, // сдвиг дельты: прежнее значение становится «прошлым»
          isUnavailable: false,
        }
        if (!(await updateChannel(cur.id, patch))) return
        patchRow(cur.id, patch)
        updated += 1
        const keepFirst = cur.metrics?.firstVideoAt ? { at: cur.metrics.firstVideoAt, capped: cur.metrics.firstVideoCapped } : null
        const m = await fetchChannelMetrics(
          { youtubeChannelId: cur.youtubeChannelId, subscribers: fresh.subscribers, subscribersHidden: fresh.subscribersHidden },
          apiKey,
          { onQuota, retries: RETRIES, keepFirst },
        )
        if (!stillThere(cur.id)) return
        await upsertChannelMetrics(cur.id, m)
        patchRow(cur.id, { metrics: m, metricsError: false })
      }
      const worker = async () => {
        while (!fatal) {
          const r = queue[next++]
          if (!r) return
          try {
            await processOne(r)
          } catch (e) {
            if (e?.fatal) fatal = e
            else {
              failed += 1
              logError('refresh', `Канал «${r.title}»: не обновлено (${reason(e)})`)
            }
          }
          done += 1
          tick()
        }
      }
      await Promise.all(Array.from({ length: WORKERS }, worker))

      if (fatal) {
        logError('refresh', `Обновление остановлено: ${fatal.message} Обновлено каналов: ${updated} из ${total}.`)
      } else if (updated === 0) {
        logError('refresh', 'Обновление не удалось: ни один канал не обновлён. Время обновления не записано.')
      } else {
        await onRefreshed(new Date().toISOString())
        logInfo('refresh', `Обновление завершено: обновлено ${updated} из ${total}, ошибок ${failed}.`)
      }
    } catch (e) {
      logError('refresh', `Обновление прервано: ${reason(e)}`)
    } finally {
      runningRef.current = false
      setState({ running: false, done: 0, total: 0 })
    }
  }, [])

  // Автообновление при заходе: только если время прошлого обновления уже записано и прошло больше 24 часов
  const autoChecked = useRef(false)
  useEffect(() => {
    if (!ready || autoChecked.current) return
    autoChecked.current = true
    const { apiKey, getRows, lastRefreshAt } = latest.current
    if (lastRefreshAt && Date.now() - Date.parse(lastRefreshAt) > AUTO_MS && apiKey && getRows().length > 0) {
      logInfo('refresh', 'Автообновление при заходе: с прошлого обновления прошло больше 24 часов')
      run()
    }
  }, [ready, run])

  let title = 'Обновить'
  if (state.running) title = 'Идёт обновление…'
  else if (locked) title = `Обновить можно через ${formatWait(lockedUntil - nowMs)}`
  else if (!apiKey) title = 'Обновить: сначала задай ключ YouTube API в настройках'

  return { ...state, locked, title, run }
}
