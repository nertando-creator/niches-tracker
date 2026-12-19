// Весь YouTube API живёт только в этом файле.
// Ключ уходит в запрос, но никогда не попадает в текст ошибок: сообщения собираются
// из HTTP-статуса, причины из ответа Google и названия метода (слой 1 защиты ключа).
import { logError } from './logger.js'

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
  return fail(message, logText)
}

// method: «ресурс.действие» для логов (channels.list); в адрес идёт только ресурс (/channels).
// onQuota(1) вызывается, когда YouTube ответил HTTP 200
async function ytCall(method, params, apiKey, onQuota) {
  const qs = new URLSearchParams({ ...params, key: apiKey })
  let res
  try {
    res = await fetch(`${API_BASE}/${method.split('.')[0]}?${qs}`, { referrerPolicy: 'strict-origin-when-cross-origin' })
  } catch {
    throw fail('Нет связи с YouTube. Проверь интернет и попробуй ещё раз.', `${method}: сеть недоступна`)
  }
  if (res.ok) onQuota?.(1)
  let body = null
  try {
    body = await res.json()
  } catch {
    // ответ не JSON
  }
  if (!res.ok) throw httpError(method, res.status, body)
  return body ?? {}
}

// ---------- Канал по @handle или ID ----------
// parsed: результат parseChannelInput (type handle | id)
export async function fetchChannel(parsed, apiKey, { onQuota } = {}) {
  const params = { part: 'snippet,statistics' }
  if (parsed.type === 'handle') params.forHandle = '@' + parsed.handle
  else params.id = parsed.id

  const body = await ytCall('channels.list', params, apiKey, onQuota)
  const item = body.items?.[0]
  if (!item) throw fail('Канал не найден. Проверь ссылку.', 'channels.list: пустой ответ, канал не найден')

  const sn = item.snippet ?? {}
  const st = item.statistics ?? {}
  const hidden = Boolean(st.hiddenSubscriberCount)
  const handle = sn.customUrl ?? null
  return {
    youtubeChannelId: item.id,
    title: sn.title || item.id,
    handle,
    avatarUrl: sn.thumbnails?.default?.url || sn.thumbnails?.medium?.url || null,
    url: handle?.startsWith('@')
      ? `https://www.youtube.com/${handle}`
      : `https://www.youtube.com/channel/${item.id}`,
    subscribersHidden: hidden,
    subscribers: hidden || st.subscriberCount == null ? null : Number(st.subscriberCount),
  }
}
