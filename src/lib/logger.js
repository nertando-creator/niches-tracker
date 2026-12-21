// Журнал для панели «Логи»: хранит последние 200 записей в памяти.
import { useSyncExternalStore } from 'react'

const MAX_ENTRIES = 200
let entries = []
let unread = 0 // непрочитанные error
let unreadWarn = 0 // непрочитанные warn
let seq = 0
let snapshot = { entries, unread, unreadWarn }
const listeners = new Set()

function emit() {
  snapshot = { entries, unread, unreadWarn }
  listeners.forEach((fn) => fn())
}

// ---------- Защита секретов: маскируем до сохранения записи ----------
const HIDDEN = '[скрыто]'
const secrets = new Map()

// Запоминает значение секрета (например, ключ YouTube) или забывает его, если value пусто
export function setSecret(name, value) {
  const v = String(value ?? '')
  if (v.length >= 8) secrets.set(name, v)
  else secrets.delete(name)
}

export function maskSecrets(text) {
  let out = String(text)
  for (const v of secrets.values()) {
    out = out.split(v).join(HIDDEN)
    const enc = encodeURIComponent(v)
    if (enc !== v) out = out.split(enc).join(HIDDEN)
  }
  return out.replace(/(key=)[^\s&"'<>]+/gi, '$1' + HIDDEN).replace(/AIza[0-9A-Za-z_-]{16,}/g, HIDDEN)
}

export function log(level, where, text) {
  entries = [...entries, { id: ++seq, ts: Date.now(), level, where, text: maskSecrets(text) }].slice(-MAX_ENTRIES)
  if (level === 'error') unread += 1
  else if (level === 'warn') unreadWarn += 1
  emit()
}
export const logInfo = (where, text) => log('info', where, text)
export const logWarn = (where, text) => log('warn', where, text)
export const logError = (where, text) => log('error', where, text)

export function clearLogs() {
  entries = []
  unread = 0
  unreadWarn = 0
  emit()
}
export function markRead() {
  if (!unread && !unreadWarn) return
  unread = 0
  unreadWarn = 0
  emit()
}

export function useLogs() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn)
      return () => listeners.delete(fn)
    },
    () => snapshot,
  )
}

// Настоящий текст ошибки: сообщение, код, детали и подсказка (для ошибок Supabase)
export function describeError(e) {
  if (e == null) return 'неизвестная ошибка'
  if (typeof e === 'string') return e
  const parts = []
  if (e.name && e.name !== 'Error') parts.push(`${e.name}:`)
  parts.push(e.message || String(e))
  if (e.code) parts.push(`(код ${e.code})`)
  if (e.status) parts.push(`[HTTP ${e.status}]`)
  if (e.details) parts.push(`— ${e.details}`)
  if (e.hint) parts.push(`Подсказка: ${e.hint}`)
  return parts.join(' ')
}

const pad = (n) => String(n).padStart(2, '0')
export function formatTime(ts) {
  const d = new Date(ts)
  return `${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`
}
export function formatLogsText(list, version) {
  const head = `Niches Tracker ${version}`
  const lines = list.map((e) => {
    const d = new Date(e.ts)
    const date = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
    return `${date} ${formatTime(e.ts)} [${e.level}] ${e.where}: ${e.text}`
  })
  return [head, ...lines].join('\n')
}

let installed = false
export function installGlobalHandlers() {
  if (installed) return
  installed = true
  window.addEventListener('error', (ev) => {
    // Безвредное уведомление браузера, не ошибка приложения
    if (String(ev.message).includes('ResizeObserver loop')) return
    logError('js', `${ev.message}${ev.filename ? ` (${ev.filename}:${ev.lineno})` : ''}`)
  })
  window.addEventListener('unhandledrejection', (ev) => {
    logError('promise', describeError(ev.reason))
  })
}
