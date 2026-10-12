// ВРЕМЕННО: вымышленные строки для проверки таблицы. Живут только в браузере, в базу не пишутся.
// В итерации 2 удалить этот файл целиком и убрать его импорты.
export const DEMO_MODE = true

const NICHES = [
  ['3D / CGI', 'blue'], ['Анимация', 'purple'], ['Геймплей', 'green'], ['Туториалы', 'orange'],
  ['Влог', 'yellow'], ['Дизайн', 'teal'], ['Музыка', 'pink'], ['Технологии', 'red'],
]
const CHIPS = [
  ['В долгосрочный план', 'blue'], ['Внешка / идеи', 'purple'], ['Из популярных', 'green'],
  ['Разобрать ошибки', 'red'], ['На трендах / нишовый', 'orange'], ['Не знаю / глянуть позже', 'yellow'],
  ['Только старые', 'teal'], ['Следить', 'pink'], ['Интересный', 'cyan'],
]
const TONES = ['blue', 'purple', 'green', 'orange', 'pink', 'yellow', 'red', 'teal', 'cyan']

const NAMES = [
  'Pixel Forge Studio', 'Мультфильмы на коленке',
  'The Slow Render: Blender, Cinema 4D, Houdini and Everything In Between — Tutorials, Breakdowns and Honest Reviews',
  'Retro Arcade Archive', 'Neon Synth Lab', 'Как это сделано', 'Low Poly Daily', 'Тихий Геймер',
  'Motion Loop', 'Code & Coffee', 'Дизайн без воды', 'Vlog of a Night Owl', 'Frame by Frame',
  'Ambient Rooms', 'Тех Обзор Плюс', 'Speedrun Chronicles', 'Hand Drawn Worlds', 'Гараж идей',
  'Texture Haven Crew', 'Weekly UI Teardown', 'Лампа и Пиксель', 'Rigging Basics', 'Loop Station',
  'Анимация для новичков и не только: большой курс по персонажам, ригу и мимике', 'Cozy Game Nights',
  'Studio Nord', 'Сборка ПК с нуля', 'Beat Lab', 'Shader Notes', 'Один в поле',
  'Wireframe Weekly', 'Тёмная комната', 'Indie Dev Diary', 'Фон и Свет', 'Synthwave Sunday',
  'Три минуты про технологии', 'Blocky Builds', 'Полигон', 'Paper Planes Motion', 'Pixel Notes',
]
const SUBS_POOL = [320, 850, 905, 1200, 4600, 12500, 15400, 38000, 91000, 240000, 560000, 1500000, 3200000, 8700000]
const DAYS_POOL = [0, 1, 1, 3, 4, 6, 9, 13, 16, 25, 40, 70, 130, 200, 400, 800]
const NICHE_COUNTS = [0, 1, 2, 3, 1, 4, 2, 5, 1, 2]
const CHIP_COUNTS = [2, 0, 1, 3, 5, 1, 4, 2, 0, 6]
const HIDDEN_SUBS = [7, 23]
// Первые строки гарантируют все форматы Last Upload: Today, 1 day, days, weeks, months, years
const FORCED_DAYS = [0, 1, 3, 16, 70, 800]

function rng(seed) {
  let a = seed
  return () => {
    a = (a + 0x6d2b79f5) | 0
    let t = Math.imul(a ^ (a >>> 15), 1 | a)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function build() {
  const r = rng(20261011)
  const now = Date.now()
  return NAMES.map((title, i) => {
    const hidden = HIDDEN_SUBS.includes(i)
    const subscribers = hidden ? null : SUBS_POOL[Math.floor(r() * SUBS_POOL.length)]

    // Прошлое значение: рост, падение, ноль или «нет данных»
    let subscribersPrev = null
    if (subscribers != null && i % 11 !== 5) {
      subscribersPrev = i % 7 === 3 ? subscribers : Math.max(1, Math.round(subscribers / (1 + (r() - 0.35) * 0.08)))
    }

    let er = { value: 0.4 + r() * 9, approx: false, reason: null }
    if (hidden) er = { value: null, approx: false, reason: 'подписчики скрыты' }
    else if (i % 9 === 2) er = { value: null, approx: false, reason: 'лайки скрыты у 7 из 10 видео' }
    else if (i % 9 === 5) er = { value: 1 + r() * 7, approx: true, reason: 'учтено 7 из 10 видео' }

    const capped = i % 8 === 2
    const first = i === 2 ? new Date(2021, 2, 5) : new Date(2011 + Math.floor(r() * 14), Math.floor(r() * 12), 1 + Math.floor(r() * 27))
    const pooled = DAYS_POOL[Math.floor(r() * DAYS_POOL.length)]
    const days = i < FORCED_DAYS.length ? FORCED_DAYS[i] : pooled
    const nStart = (i * 3) % NICHES.length
    const cStart = (i * 2) % CHIPS.length

    return {
      id: `demo-${i}`,
      title,
      avatarTone: TONES[i % TONES.length],
      subscribers,
      subscribersPrev,
      niches: Array.from({ length: NICHE_COUNTS[i % 10] }, (_, k) => NICHES[(nStart + k) % NICHES.length]).map(([name, color]) => ({ name, color })),
      chips: Array.from({ length: CHIP_COUNTS[(i + 3) % 10] }, (_, k) => CHIPS[(cStart + k) % CHIPS.length]).map(([name, color]) => ({ name, color })),
      hasNote: i % 4 === 1,
      er,
      viewsSubs: hidden ? null : 2 + r() * 93,
      lastUpload: new Date(now - days * 86400000 - Math.floor(r() * 5e7)),
      firstVideo: { date: first, capped },
      addedAt: now - i * 7 * 3600000,
    }
  })
}

export const DEMO_ROWS = build()
