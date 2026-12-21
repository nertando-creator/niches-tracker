// Форматирование чисел и дат для ячеек таблицы.
const MINUS = '−'
const DAY = 86400000

// Только для неотрицательных чисел: 850, 1.5K, 2.3M
export function formatCount(n) {
  if (n == null) return '—'
  if (n < 1000) return String(Math.round(n))
  const trim = (v) => v.toFixed(1).replace(/\.0$/, '')
  if (n < 1e6) {
    const k = trim(n / 1e3)
    if (k !== '1000') return k + 'K'
  }
  return trim(n / 1e6) + 'M'
}

export function formatPercent(v) {
  return v.toFixed(1) + '%'
}

// Views/Subs: < 100% с одним знаком (42.5%), 100-999% целое (450%), от 1000% компактно (1.5K%, 12K%)
export function formatViewsSubs(v) {
  if (Math.round(v * 10) / 10 < 100) return v.toFixed(1) + '%'
  const n = Math.round(v)
  return (n < 1000 ? String(n) : formatCount(n)) + '%'
}

// Изменение подписчиков: +1.2K (+2.3%), −300 (−0.4%), ±0
export function calcDelta(subs, prev) {
  if (subs == null || prev == null) return null
  const diff = subs - prev
  if (diff === 0) return { tone: 'zero', text: '±0' }
  const sign = diff > 0 ? '+' : MINUS
  const pct = prev > 0 ? ` (${sign}${((Math.abs(diff) / prev) * 100).toFixed(1)}%)` : ''
  return { tone: diff > 0 ? 'up' : 'down', text: sign + formatCount(Math.abs(diff)) + pct }
}

// Подсказка к дельте: изменение с прошлого обновления и с момента добавления
export function deltaTip(subs, prev, atAdd) {
  const a = calcDelta(subs, prev)
  const b = calcDelta(subs, atAdd)
  const parts = []
  if (a) parts.push(`С прошлого обновления: ${a.text}`)
  if (b) parts.push(`С добавления: ${b.text}`)
  return parts.length ? parts.join(' · ') : undefined
}

export function formatDate(value) {
  const d = new Date(value)
  const p = (n) => String(n).padStart(2, '0')
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`
}

// Today, 1 day ago, 3 days ago, 2 weeks ago, 4 months ago, 2 years ago
export function formatRelative(value, now = Date.now()) {
  const days = Math.floor((now - new Date(value).getTime()) / DAY)
  if (days < 1) return 'Today'
  if (days === 1) return '1 day ago'
  if (days < 14) return `${days} days ago`
  if (days < 60) return `${Math.floor(days / 7)} weeks ago`
  if (days < 365) return `${Math.floor(days / 30)} months ago`
  const y = Math.floor(days / 365)
  return y === 1 ? '1 year ago' : `${y} years ago`
}

// 10000 -> «10 000» (обычный пробел)
export function formatThousands(n) {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ' ')
}

// День квоты YouTube: строго по America/Los_Angeles, формат YYYY-MM-DD
export function pacificDay(date = new Date()) {
  return new Date(date).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' })
}

// Цвет аватарки-заглушки по названию (одинаковый для одного канала)
const TONES = ['blue', 'purple', 'green', 'orange', 'pink', 'yellow', 'red', 'teal', 'cyan']
export function toneFor(text) {
  let h = 0
  for (const ch of String(text)) h = (h * 31 + ch.codePointAt(0)) >>> 0
  return TONES[h % TONES.length]
}
