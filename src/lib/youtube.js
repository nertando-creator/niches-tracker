// Весь YouTube API живёт только в этом файле.
// Ключ уходит в запрос, но никогда не попадает в текст ошибок: сообщения собираются
// из HTTP-статуса, причины из ответа Google и названия метода (слой 1 защиты ключа).
import { logError, logInfo } from './logger.js'

const RETRY_DELAYS = [600, 1800] // паузы перед повторами при временном сбое, мс
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

const API_BASE = 'https://www.googleapis.com/youtube/v3'
const ID_RE = /^UC[\w-]{22}$/
const HANDLE_RE = /^[\p{L}\p{N}_.\-·]{1,100}$/u
const UNKNOWN = 'Не удалось распознать ссылку. Вставь ссылку с @handle или /channel/UC…'

export class YouTubeError extends Error {
  constructor(message, logText) {
    super(message)
    this.name = 'YouTubeError'
    this.logText = logText
  }
}

// Пишет в «Логи» и возвращает ошибку для throw
function fail(message, logText) {
  logError('youtube', logText)
  return new YouTubeError(message, logText)
}

// ---------- Разбор ввода (без запросов в API) ----------
function handleResult(encoded) {
  let handle
  try {
    handle = decodeURIComponent(encoded).trim()
  } catch {
    return { error: UNKNOWN }
  }
  if (!HANDLE_RE.test(handle)) {
    return { error: 'Не похоже на @handle: допустимы буквы, цифры, подчёркивание, дефис и точка.' }
  }
  return { type: 'handle', handle }
}

// -> { type: 'handle', handle } | { type: 'id', id } | { error }
export function parseChannelInput(raw) {
  const text = String(raw ?? '').trim()
  if (!text) return { error: 'Вставь ссылку на канал или @handle.' }
  if (ID_RE.test(text)) return { type: 'id', id: text }
  if (text.startsWith('@')) return handleResult(text.slice(1))

  let url
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(text) ? text : 'https://' + text)
  } catch {
    return { error: UNKNOWN }
  }
  const host = url.hostname.toLowerCase()
  if (host !== 'youtube.com' && !host.endsWith('.youtube.com')) {
    return { error: 'Это не ссылка на YouTube. Вставь ссылку с @handle или /channel/UC…' }
  }
  const [first, second] = url.pathname.split('/').filter(Boolean)
  if (!first) return { error: UNKNOWN }
  if (first.startsWith('@')) return handleResult(first.slice(1))
  if (first === 'channel') {
    return second && ID_RE.test(second)
      ? { type: 'id', id: second }
      : { error: 'В ссылке /channel/ нужен ID канала: он начинается с UC и содержит 24 символа.' }
  }
  if (first === 'c' || first === 'user') {
    return { error: 'Ссылки /c/ и /user/ не поддерживаются — вставь ссылку с @handle или /channel/UC…' }
  }
  return { error: UNKNOWN }
}

// ---------- Единая функция запросов ----------
function httpError(method, status, body) {
  const err = body?.error
  const reasons = [err?.errors?.[0]?.reason, err?.status, ...(err?.details ?? []).map((d) => d?.reason)].filter(Boolean)
  const has = (...r) => r.some((x) => reasons.includes(x))
  const logText = `${method}: HTTP ${status}${reasons.length ? ` (${[...new Set(reasons)].join(', ')})` : ''}`
  // Фатальные ошибки останавливают всё обновление: квота и всё, что связано с ключом
  const keyBad = has('keyInvalid', 'API_KEY_INVALID') || (status === 400 && /api key not valid/i.test(String(err?.message)))
  const fatal =
    has('quotaExceeded', 'dailyLimitExceeded') ||
    keyBad ||
    has('API_KEY_HTTP_REFERRER_BLOCKED', 'ipRefererBlocked', 'API_KEY_SERVICE_BLOCKED', 'accessNotConfigured', 'SERVICE_DISABLED') ||
    (status === 403 && !has('rateLimitExceeded', 'userRateLimitExceeded') && !reasons.some((r) => /forbidden/i.test(String(r))))

  let message
  if (has('quotaExceeded', 'dailyLimitExceeded')) {
    message = 'Квота YouTube API на сегодня исчерпана. Она сбросится в полночь по тихоокеанскому времени.'
  } else if (has('rateLimitExceeded') || status === 429) {
    message = 'Слишком частые запросы к YouTube. Подожди минуту и попробуй снова.'
  } else if (has('keyInvalid', 'API_KEY_INVALID') || (status === 400 && /api key not valid/i.test(String(err?.message)))) {
    message = 'Ключ YouTube API неверный. Проверь его в настройках.'
  } else if (has('API_KEY_HTTP_REFERRER_BLOCKED', 'ipRefererBlocked')) {
    message = 'Ключ ограничен по домену: запрос с этого сайта не разрешён. Проверь ограничения ключа в Google Cloud.'
  } else if (has('API_KEY_SERVICE_BLOCKED', 'accessNotConfigured', 'SERVICE_DISABLED')) {
    message = 'Ключу не разрешён YouTube Data API v3 (или API выключен в проекте Google Cloud).'
  } else if (status === 403) {
    message = 'YouTube отклонил запрос (403): проверь ключ и его ограничения по домену и API.'
  } else if (status === 400) {
    message = 'YouTube не принял запрос (400). Проверь ссылку и ключ.'
  } else if (status >= 500) {
    message = `YouTube временно недоступен (HTTP ${status}). Попробуй позже.`
  } else {
    message = `YouTube вернул ошибку (HTTP ${status}).`
  }
  const e = fail(message, logText)
  e.fatal = fatal
  return e
}

// Временный сбой: можно повторить (5xx, 429, ограничение частоты)
function isTransient(status, body) {
  const reasons = (body?.error?.errors ?? []).map((x) => x?.reason)
  if (reasons.includes('quotaExceeded') || reasons.includes('dailyLimitExceeded')) return false
  return status >= 500 || status === 429 || reasons.includes('rateLimitExceeded') || reasons.includes('userRateLimitExceeded')
}

// method: «ресурс.действие» для логов (channels.list); в адрес идёт только ресурс (/channels).
// onQuota(1) вызывается, когда YouTube ответил HTTP 200
async function ytCall(method, params, apiKey, onQuota, { notFoundOk = false, retries = 0 } = {}) {
  const qs = new URLSearchParams({ ...params, key: apiKey })
  const url = `${API_BASE}/${method.split('.')[0]}?${qs}`
  for (let attempt = 0; ; attempt++) {
    const again = attempt < retries
    let res
    try {
      res = await fetch(url, { referrerPolicy: 'strict-origin-when-cross-origin' })
    } catch {
      if (again) {
        logInfo('youtube', `${method}: сеть недоступна, повтор ${attempt + 1} из ${retries}`)
        await sleep(RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)])
        continue
      }
      throw fail('Нет связи с YouTube. Проверь интернет и попробуй ещё раз.', `${method}: сеть недоступна`)
    }
    if (notFoundOk && res.status === 404) return null // плейлиста нет: это не сбой, решает вызывающий
    if (res.ok) onQuota?.(1)
    let body = null
    try {
      body = await res.json()
    } catch {
      // ответ не JSON
    }
    if (!res.ok) {
      if (again && isTransient(res.status, body)) {
        logInfo('youtube', `${method}: временный сбой (HTTP ${res.status}), повтор ${attempt + 1} из ${retries}`)
        await sleep(RETRY_DELAYS[Math.min(attempt, RETRY_DELAYS.length - 1)])
        continue
      }
      throw httpError(method, res.status, body)
    }
    return body ?? {}
  }
}

// ---------- Канал по @handle или ID ----------
// parsed: результат parseChannelInput (type handle | id)
function channelFromItem(item) {
  const sn = item.snippet ?? {}
  const st = item.statistics ?? {}
  const hidden = Boolean(st.hiddenSubscriberCount)
  const handle = sn.customUrl ?? null
  return {
    youtubeChannelId: item.id,
    title: sn.title || item.id,
    handle,
    avatarUrl: sn.thumbnails?.default?.url || sn.thumbnails?.medium?.url || null,
    url: handle?.startsWith('@') ? `https://www.youtube.com/${handle}` : `https://www.youtube.com/channel/${item.id}`,
    subscribersHidden: hidden,
    subscribers: hidden || st.subscriberCount == null ? null : Number(st.subscriberCount),
  }
}

export async function fetchChannel(parsed, apiKey, { onQuota } = {}) {
  const params = { part: 'snippet,statistics' }
  if (parsed.type === 'handle') params.forHandle = '@' + parsed.handle
  else params.id = parsed.id

  const body = await ytCall('channels.list', params, apiKey, onQuota)
  const item = body.items?.[0]
  if (!item) throw fail('Канал не найден. Проверь ссылку.', 'channels.list: пустой ответ, канал не найден')
  return channelFromItem(item)
}

// Обновление: до 50 каналов за один запрос (1 единица квоты). Возвращает Map: ID канала -> данные.
// Каналов, которых YouTube не вернул (удалены или заблокированы), в Map нет.
export async function fetchChannelsBatch(ids, apiKey, { onQuota, retries = 0 } = {}) {
  const body = await ytCall('channels.list', { part: 'snippet,statistics', id: ids.join(','), maxResults: '50' }, apiKey, onQuota, { retries })
  return new Map((body.items ?? []).map((it) => [it.id, channelFromItem(it)]))
}

// ---------- Метрики по длинным видео (плейлист UULF) ----------
const PLAYLIST_PAGES_MAX = 10 // 10 страниц по 50 = 500 видео
const VIDEOS_FOR_STATS = 10

const emptyMetrics = (reason) => ({
  videosCounted: 0,
  er: null,
  erReason: reason,
  viewsSubs: null,
  lastUploadAt: null,
  firstVideoAt: null,
  firstVideoCapped: false,
})

const has = (v) => v !== undefined && v !== null

// Чистая функция: метрики по уже отобранным вышедшим длинным видео (новые первыми).
// video: { publishedAt, statistics: { viewCount, likeCount, commentCount } }
export function computeMetrics(selected, subscribers, subscribersHidden) {
  const total = selected.length
  const out = { videosCounted: total, er: null, erReason: null, viewsSubs: null, lastUploadAt: selected[0]?.publishedAt ?? null }

  if (subscribersHidden === true || subscribers == null) return { ...out, erReason: 'подписчики скрыты' }
  if (subscribers <= 0) return { ...out, erReason: '0 подписчиков' }

  // Views/Subs: средние просмотры по всем видео, у которых есть viewCount
  const views = selected.map((v) => v.statistics?.viewCount).filter(has).map(Number)
  if (views.length) out.viewsSubs = (views.reduce((a, b) => a + b, 0) / views.length / subscribers) * 100

  // ER: видео без likeCount (лайки скрыты) исключаем; без commentCount (комментарии отключены) считаем с 0
  const valid = selected.filter((v) => has(v.statistics?.likeCount))
  const validCount = valid.length
  const hiddenLikes = total - validCount
  const noComments = valid.filter((v) => !has(v.statistics?.commentCount)).length
  const likesReason = validCount === 0 ? `лайки скрыты у всех ${total} видео` : `лайки скрыты у ${hiddenLikes} из ${total} видео`

  if (total >= 5 && validCount < 5) return { ...out, erReason: likesReason }
  if (total < 5 && (validCount === 0 || hiddenLikes > total / 2)) return { ...out, erReason: likesReason }

  const sum = valid.reduce((s, v) => s + Number(v.statistics.likeCount) + (has(v.statistics.commentCount) ? Number(v.statistics.commentCount) : 0), 0)
  out.er = (sum / (subscribers * validCount)) * 100

  if (total < 10 || hiddenLikes > 0 || noComments > 0) {
    const parts = []
    if (total < 10) parts.push(`на канале всего ${total} ${total === 1 ? 'длинное видео' : 'длинных видео'}`)
    if (hiddenLikes > 0) parts.push(`учтено ${validCount} из ${total} видео (у ${hiddenLikes} скрыты лайки)`)
    if (noComments > 0) {
      parts.push(
        noComments === validCount
          ? `комментарии отключены у ${noComments} из ${validCount} видео, посчитано по лайкам`
          : `комментарии отключены у ${noComments} из ${validCount} видео (считаем как 0)`,
      )
    }
    out.erReason = parts.join('; ')
  }
  return out
}

// channel: { youtubeChannelId, subscribers, subscribersHidden }. Только UULF, запасного пути нет.
// Порядок запросов: первая страница -> videos.list -> (если есть что считать) остальные страницы ради даты первого видео.
// keepFirst = { at, capped }: дата первого видео уже известна, страницы 2-10 не листаем (экономия квоты при обновлении)
export async function fetchChannelMetrics(channel, apiKey, { onQuota, retries = 0, keepFirst = null } = {}) {
  const opts = { retries }
  const playlistId = 'UULF' + channel.youtubeChannelId.slice(2)
  const base = { part: 'contentDetails', playlistId, maxResults: '50' }
  const toItem = (it) => ({ id: it.contentDetails?.videoId, publishedAt: it.contentDetails?.videoPublishedAt ?? null })

  const first = await ytCall('playlistItems.list', base, apiKey, onQuota, { notFoundOk: true, retries })
  const firstItems = (first?.items ?? []).map(toItem)
  if (!first || firstItems.length === 0) {
    logInfo('youtube', 'playlistItems.list: у канала нет длинных видео (плейлист UULF не найден или пуст)')
    return emptyMetrics('нет длинных видео')
  }

  // Подробности по видео первой страницы (до 50 за один запрос)
  const ids = firstItems.map((i) => i.id).filter(Boolean)
  const vBody = await ytCall('videos.list', { part: 'snippet,statistics', id: ids.join(',') }, apiKey, onQuota, opts)
  const byId = new Map((vBody.items ?? []).map((v) => [v.id, v]))
  const released = [] // вышедшие длинные видео в порядке плейлиста
  const skipped = new Set() // приватные, удалённые, премьеры и стримы
  for (const it of firstItems) {
    const v = byId.get(it.id)
    const live = v?.snippet?.liveBroadcastContent
    if (!v || live === 'upcoming' || live === 'live') skipped.add(it.id)
    else released.push({ publishedAt: it.publishedAt ?? v.snippet?.publishedAt ?? null, statistics: v.statistics ?? {} })
  }
  const selected = released
    .map((v, i) => ({ v, i }))
    .sort((a, b) => (Date.parse(b.v.publishedAt) || 0) - (Date.parse(a.v.publishedAt) || 0) || a.i - b.i)
    .map((x) => x.v)
    .slice(0, VIDEOS_FOR_STATS)
  if (selected.length === 0) {
    logInfo('youtube', 'videos.list: среди видео канала нет вышедших длинных (премьеры, стримы или недоступные)')
    return emptyMetrics('нет вышедших длинных видео')
  }

  // Дата первого видео: листаем плейлист до 10 страниц (500 видео)
  const dates = firstItems.filter((i) => !skipped.has(i.id) && i.publishedAt).map((i) => i.publishedAt)
  if (keepFirst?.at) {
    return { ...computeMetrics(selected, channel.subscribers, channel.subscribersHidden), firstVideoAt: keepFirst.at, firstVideoCapped: Boolean(keepFirst.capped) }
  }
  let token = first.nextPageToken
  let pages = 1
  while (token && pages < PLAYLIST_PAGES_MAX) {
    const page = await ytCall('playlistItems.list', { ...base, pageToken: token }, apiKey, onQuota, opts)
    pages += 1
    for (const it of (page.items ?? []).map(toItem)) if (it.publishedAt) dates.push(it.publishedAt)
    token = page.nextPageToken
  }
  const firstVideoAt = dates.length ? dates.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a)) : null

  return {
    ...computeMetrics(selected, channel.subscribers, channel.subscribersHidden),
    firstVideoAt,
    firstVideoCapped: Boolean(token),
  }
}
