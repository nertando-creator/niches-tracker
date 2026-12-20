// Превращает метрики канала из базы в поля для ячеек таблицы и подсказки.
import { formatCount, formatThousands } from './format.js'

export const METRICS_FAILED = 'не удалось загрузить метрики'

// Подсказка Views/Subs: средние просмотры восстанавливаются из процента и числа подписчиков
export function viewsSubsTip(viewsSubs, subscribers, videosCounted) {
  const n = videosCounted ? ` (${videosCounted} видео)` : ''
  if (subscribers == null || subscribers <= 0) return undefined
  const avg = (viewsSubs * subscribers) / 100
  const text = `~${formatCount(avg)} просмотров в среднем${n}`
  return viewsSubs >= 1000 ? `${formatThousands(viewsSubs)}% · ${text}` : text
}

// c: канал из базы (c.metrics = null, если метрик ещё нет; c.metricsError, если загрузка не удалась)
export function rowMetrics(c) {
  const m = c.metrics
  const failed = c.metricsError ? METRICS_FAILED : undefined
  if (!m) {
    return {
      er: { value: null, approx: false, reason: failed ?? null },
      viewsSubs: null,
      viewsSubsTip: failed,
      lastUpload: null,
      firstVideo: null,
      dashTip: failed,
    }
  }
  let er
  if (m.er == null) er = { value: null, approx: false, reason: m.erReason }
  else if (m.erReason) er = { value: m.er, approx: true, reason: m.erReason }
  else er = { value: m.er, approx: false, reason: `по ${m.videosCounted ?? 10} длинным видео` }

  return {
    er,
    viewsSubs: m.viewsSubs,
    viewsSubsTip: m.viewsSubs == null ? (m.erReason ?? undefined) : viewsSubsTip(m.viewsSubs, c.subscribers, m.videosCounted),
    lastUpload: m.lastUploadAt,
    firstVideo: m.firstVideoAt ? { date: m.firstVideoAt, capped: m.firstVideoCapped } : null,
    dashTip: m.erReason ?? undefined,
  }
}
