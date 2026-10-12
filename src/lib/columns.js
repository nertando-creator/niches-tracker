// Колонки: ключи, заголовки, ширины и правила сортировки.
export const COLUMNS = [
  { key: 'name', title: 'Name', width: 210, min: 155, sortable: true, descFirst: false, pinned: true },
  { key: 'niche', title: 'Niche', width: 240, min: 120, sortable: false },
  { key: 'subscribers', title: 'Subscribers', width: 170, min: 110, sortable: true, descFirst: true },
  { key: 'er', title: 'ER', width: 90, min: 70, sortable: true, descFirst: true },
  { key: 'views_subs', title: 'Views/Subs', width: 110, min: 90, sortable: true, descFirst: true },
  { key: 'last_upload', title: 'Last Upload', width: 130, min: 100, sortable: true, descFirst: true },
  { key: 'date', title: 'Date', width: 130, min: 100, sortable: true, descFirst: true },
  { key: 'comment', title: 'Comment', width: 200, min: 120, sortable: false },
  { key: 'similar', title: 'Similar', width: 200, min: 100, sortable: false },
]

export const COLUMN_BY_KEY = Object.fromEntries(COLUMNS.map((c) => [c.key, c]))

export function defaultColumns() {
  return COLUMNS.map((c) => ({ key: c.key, visible: true, width: c.width }))
}

// Приводит данные из базы к рабочему виду: чинит порядок, ширины, пропавшие колонки.
export function normalizeColumns(raw) {
  const seen = new Set()
  const out = []
  for (const item of Array.isArray(raw) ? raw : []) {
    const def = COLUMN_BY_KEY[item?.key]
    if (!def || seen.has(def.key)) continue
    seen.add(def.key)
    const w = Number(item.width)
    out.push({
      key: def.key,
      visible: def.pinned ? true : typeof item.visible === 'boolean' ? item.visible : true,
      width: Number.isFinite(w) ? Math.max(def.min, Math.round(w)) : def.width,
    })
  }
  for (const def of COLUMNS) {
    if (!seen.has(def.key)) out.push({ key: def.key, visible: true, width: def.width })
  }
  // Name всегда первая
  const i = out.findIndex((c) => c.key === 'name')
  if (i > 0) out.unshift(...out.splice(i, 1))
  return out
}
