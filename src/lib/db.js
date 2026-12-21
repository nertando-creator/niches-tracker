// Всё общение с Supabase живёт только в этом файле.
import { createClient } from '@supabase/supabase-js'
import { defaultColumns, normalizeColumns } from './columns.js'
import { describeError, logError, maskSecrets } from './logger.js'

const url = String(import.meta.env.VITE_SUPABASE_URL ?? '').trim()
const key = String(import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? '').trim()
const SETTINGS_TABLE = 'user_settings'

// ---------- Проверка переменных окружения ----------
function checkConfig() {
  const problems = []
  if (!url) {
    problems.push('Не задана переменная VITE_SUPABASE_URL.')
  } else {
    try {
      const u = new URL(url)
      if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('protocol')
      if (u.pathname !== '/' || u.search || u.hash) {
        problems.push('VITE_SUPABASE_URL должна быть адресом проекта без пути, вида https://xxxx.supabase.co (без /rest/v1 и т.п.).')
      }
    } catch {
      problems.push('VITE_SUPABASE_URL задана неверно: нужен адрес вида https://xxxx.supabase.co (без кавычек и пробелов).')
    }
  }
  if (!key) {
    problems.push('Не задана переменная VITE_SUPABASE_PUBLISHABLE_KEY.')
  } else if (key.startsWith('sb_secret_')) {
    problems.push('В VITE_SUPABASE_PUBLISHABLE_KEY лежит secret-ключ. Его нельзя класть в браузерный код: возьми publishable-ключ (sb_publishable_...).')
  } else if (/\s|["']/.test(key)) {
    problems.push('VITE_SUPABASE_PUBLISHABLE_KEY содержит пробелы или кавычки: вставь ключ без них.')
  }
  return problems
}

export const configProblems = checkConfig()

let client = null
if (!configProblems.length) {
  try {
    client = createClient(url, key, { auth: { persistSession: true, autoRefreshToken: true } })
  } catch (e) {
    configProblems.push('Не удалось создать клиент Supabase: ' + describeError(e))
  }
}

// Выполняет запрос и пишет настоящий текст ошибки в «Логи»
async function run(where, fn, label) {
  try {
    return await fn()
  } catch (e) {
    logError(where, (label ? label + ': ' : '') + describeError(e))
    throw e
  }
}

// ---------- Вход ----------
let session = null

export async function getSession() {
  return run('auth', async () => {
    const { data, error } = await client.auth.getSession()
    if (error) throw error
    session = data.session
    return data.session
  })
}

export function onAuthChange(callback) {
  const { data } = client.auth.onAuthStateChange((event, s) => {
    session = s
    callback(event, s)
  })
  return () => data.subscription.unsubscribe()
}

function isNetworkError(e) {
  return (
    e?.name === 'AuthRetryableFetchError' ||
    e?.name === 'TypeError' ||
    e?.status === 0 ||
    e?.status >= 500 ||
    /failed to fetch|networkerror|load failed/i.test(String(e?.message))
  )
}

function explainAuthError(e) {
  const msg = String(e?.message ?? '')
  if (e?.code === 'invalid_credentials' || /invalid login credentials/i.test(msg)) {
    return 'Неверная почта или пароль.'
  }
  if (e?.code === 'email_not_confirmed' || /email not confirmed/i.test(msg)) {
    return 'Почта не подтверждена. В Supabase отметь пользователя подтверждённым.'
  }
  if (isNetworkError(e)) {
    return 'Нет связи с Supabase. Проверь интернет, а если проект давно не открывали, проверь, не на паузе ли он.'
  }
  return 'Не удалось войти: ' + msg
}

// При ошибке бросает Error с понятным текстом для экрана входа
export async function signIn(email, password) {
  try {
    await run('auth', async () => {
      const { error } = await client.auth.signInWithPassword({ email, password })
      if (error) throw error
    })
  } catch (e) {
    throw new Error(explainAuthError(e))
  }
}

// ---------- Настройки таблицы (user_settings) ----------
function currentUserId() {
  const id = session?.user?.id
  if (!id) throw new Error('Нет активной сессии, войди заново.')
  return id
}

function toRow(patch) {
  const row = { updated_at: new Date().toISOString() }
  if (patch.columns) row.columns_config = patch.columns
  if ('deltaVisible' in patch) row.delta_visible = patch.deltaVisible
  return row
}

// Загружает настройки; если строки нет, создаёт её со значениями по умолчанию
export async function loadSettings() {
  return run(
    'settings',
    async () => {
      const { data, error } = await client.from(SETTINGS_TABLE).select('columns_config, delta_visible, youtube_api_key, last_refresh_at').maybeSingle()
      if (error) throw error
      if (data) {
        return {
          columns: normalizeColumns(data.columns_config),
          deltaVisible: data.delta_visible !== false,
          youtubeKey: data.youtube_api_key || null,
          lastRefreshAt: data.last_refresh_at ?? null,
          created: false,
        }
      }
      const columns = defaultColumns()
      const ins = await client
        .from(SETTINGS_TABLE)
        .insert({ user_id: currentUserId(), columns_config: columns, delta_visible: true })
      if (ins.error && ins.error.code !== '23505') throw ins.error
      return { columns, deltaVisible: true, youtubeKey: null, lastRefreshAt: null, created: true }
    },
    'Не удалось загрузить настройки',
  )
}

export async function saveSettings(patch) {
  return run(
    'settings',
    async () => {
      const { error } = await client
        .from(SETTINGS_TABLE)
        .upsert({ user_id: currentUserId(), ...toRow(patch) }, { onConflict: 'user_id' })
      if (error) throw error
    },
    'Не удалось сохранить настройки',
  )
}

// Сохранение при закрытии вкладки: обычный запрос может не успеть, поэтому keepalive
export function saveSettingsOnClose(patch) {
  try {
    const token = session?.access_token
    const userId = session?.user?.id
    if (!token || !userId) return
    fetch(`${url}/rest/v1/${SETTINGS_TABLE}?on_conflict=user_id`, {
      method: 'POST',
      keepalive: true,
      headers: {
        apikey: key,
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        Prefer: 'resolution=merge-duplicates,return=minimal',
      },
      body: JSON.stringify({ user_id: userId, ...toRow(patch) }),
    }).catch(() => {})
  } catch {
    // вкладка закрывается, логировать некуда
  }
}

// Ключ YouTube сохраняем отдельным запросом, в лог идут только сообщение и код:
// details ошибки Postgres может содержать всю строку, включая ключ (слой 3 защиты)
export async function saveYoutubeKey(value) {
  try {
    const { error } = await client
      .from(SETTINGS_TABLE)
      .upsert({ user_id: currentUserId(), youtube_api_key: value, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
    if (error) throw error
  } catch (e) {
    const text = maskSecrets(`Не удалось сохранить ключ API: ${e?.message ?? 'ошибка'}${e?.code ? ` (код ${e.code})` : ''}`)
    logError('settings', text)
    throw new Error(text) // в окно идёт только это: без details и строки целиком
  }
}

// ---------- Справочники ----------
// Время последнего успешного обновления (для блокировки кнопки и автообновления)
export async function saveLastRefresh(iso) {
  return run(
    'settings',
    async () => {
      const { error } = await client
        .from(SETTINGS_TABLE)
        .upsert({ user_id: currentUserId(), last_refresh_at: iso, updated_at: new Date().toISOString() }, { onConflict: 'user_id' })
      if (error) throw error
    },
    'Не удалось сохранить время обновления',
  )
}

export async function loadDictionaries() {
  return run(
    'data',
    async () => {
      const [n, c] = await Promise.all([
        client.from('niches').select('id, name, color').order('sort_order', { ascending: true }),
        client.from('comment_chips').select('id, name, color').order('sort_order', { ascending: true }),
      ])
      if (n.error) throw n.error
      if (c.error) throw c.error
      return { niches: n.data ?? [], chips: c.data ?? [] }
    },
    'Не удалось загрузить списки ниш и плашек',
  )
}

// ---------- Каналы ----------
const CHANNEL_FIELDS =
  'id, youtube_channel_id, title, handle, avatar_url, url, subscribers, subscribers_at_add, subscribers_prev, subscribers_hidden, is_unavailable, note, added_at, channel_niches(niche_id), channel_comment_chips(chip_id), channel_metrics(format, er, er_reason, videos_counted, views_subs, last_upload_at, first_video_at, first_video_capped)'

const num = (v) => (v == null ? null : Number(v))

// Метрики формата long (Shorts в БД заложены, но пока не считаются)
function mapMetrics(rel) {
  const list = Array.isArray(rel) ? rel : rel ? [rel] : []
  const m = list.find((x) => x.format === 'long')
  if (!m) return null
  return {
    er: num(m.er),
    erReason: m.er_reason ?? null,
    videosCounted: m.videos_counted ?? null,
    viewsSubs: num(m.views_subs),
    lastUploadAt: m.last_upload_at ?? null,
    firstVideoAt: m.first_video_at ?? null,
    firstVideoCapped: m.first_video_capped === true,
  }
}

function mapChannel(r) {
  return {
    id: r.id,
    youtubeChannelId: r.youtube_channel_id,
    title: r.title,
    handle: r.handle,
    url: r.url,
    avatarUrl: r.avatar_url,
    subscribers: r.subscribers,
    subscribersAtAdd: r.subscribers_at_add ?? null,
    subscribersPrev: r.subscribers_prev,
    subscribersHidden: r.subscribers_hidden,
    isUnavailable: r.is_unavailable === true,
    note: r.note,
    addedAt: r.added_at,
    metrics: mapMetrics(r.channel_metrics),
    nicheIds: (r.channel_niches ?? []).map((x) => x.niche_id),
    chipIds: (r.channel_comment_chips ?? []).map((x) => x.chip_id),
  }
}

// Новые сверху; связи с нишами и плашками приходят вместе с каналом
export async function loadChannels() {
  return run(
    'channels',
    async () => {
      const { data, error } = await client.from('channels').select(CHANNEL_FIELDS).order('added_at', { ascending: false })
      if (error) throw error
      return (data ?? []).map(mapChannel)
    },
    'Не удалось загрузить каналы',
  )
}

// Дубль (код 23505) пробрасываем без записи в «Логи»: это не сбой, а обычный ответ пользователю
export async function insertChannel(ch) {
  try {
    const { data, error } = await client
      .from('channels')
      .insert({
        youtube_channel_id: ch.youtubeChannelId,
        title: ch.title,
        handle: ch.handle,
        avatar_url: ch.avatarUrl,
        url: ch.url,
        subscribers: ch.subscribers,
        subscribers_at_add: ch.subscribers,
        subscribers_prev: null,
        subscribers_hidden: ch.subscribersHidden,
      })
      .select(CHANNEL_FIELDS)
      .single()
    if (error) throw error
    return mapChannel(data)
  } catch (e) {
    if (e?.code !== '23505') logError('channels', `Не удалось сохранить канал: ${describeError(e)}`)
    throw e
  }
}

// Обновление данных канала. Только update по id: удалённый канал не «воскреснет».
// Возвращает false, если строки уже нет (канал удалили во время обновления)
const CHANNEL_COLUMNS = {
  title: 'title',
  handle: 'handle',
  avatarUrl: 'avatar_url',
  url: 'url',
  subscribers: 'subscribers',
  subscribersPrev: 'subscribers_prev',
  subscribersHidden: 'subscribers_hidden',
  isUnavailable: 'is_unavailable',
}
export async function updateChannel(channelId, patch) {
  return run(
    'channels',
    async () => {
      const row = {}
      for (const [k, v] of Object.entries(patch)) if (CHANNEL_COLUMNS[k]) row[CHANNEL_COLUMNS[k]] = v
      const { data, error } = await client.from('channels').update(row).eq('id', channelId).select('id')
      if (error) throw error
      return (data ?? []).length > 0
    },
    'Не удалось обновить канал',
  )
}

// Метрики канала (format = 'long'): запись или обновление
export async function upsertChannelMetrics(channelId, m) {
  return run(
    'metrics',
    async () => {
      const { error } = await client.from('channel_metrics').upsert(
        {
          channel_id: channelId,
          format: 'long',
          user_id: currentUserId(),
          er: m.er,
          er_reason: m.erReason,
          videos_counted: m.videosCounted,
          views_subs: m.viewsSubs,
          last_upload_at: m.lastUploadAt,
          first_video_at: m.firstVideoAt,
          first_video_capped: m.firstVideoCapped,
          updated_at: new Date().toISOString(),
        },
        { onConflict: 'channel_id,format' },
      )
      if (error) throw error
    },
    'Не удалось сохранить метрики',
  )
}

async function setLink(table, column, channelId, itemId, on) {
  return run(
    table,
    async () => {
      const t = client.from(table)
      const { error } = on
        ? await t.insert({ channel_id: channelId, [column]: itemId })
        : await t.delete().eq('channel_id', channelId).eq(column, itemId)
      if (error && error.code !== '23505') throw error
    },
    'Не удалось сохранить выбор, возвращаю как было',
  )
}
export const setNicheLink = (channelId, nicheId, on) => setLink('channel_niches', 'niche_id', channelId, nicheId, on)
export const setChipLink = (channelId, chipId, on) => setLink('channel_comment_chips', 'chip_id', channelId, chipId, on)

export async function saveNote(channelId, note) {
  return run(
    'channels',
    async () => {
      const { error } = await client.from('channels').update({ note }).eq('id', channelId)
      if (error) throw error
    },
    'Не удалось сохранить заметку',
  )
}

export async function deleteChannel(channelId) {
  return run(
    'channels',
    async () => {
      const { error } = await client.from('channels').delete().eq('id', channelId)
      if (error) throw error
    },
    'Не удалось удалить канал, возвращаю строку в таблицу',
  )
}

// Удаление при закрытии вкладки: обычный запрос может не успеть, поэтому keepalive
export function deleteChannelOnClose(channelId) {
  try {
    const token = session?.access_token
    if (!token) return
    fetch(`${url}/rest/v1/channels?id=eq.${encodeURIComponent(channelId)}`, {
      method: 'DELETE',
      keepalive: true,
      headers: { apikey: key, Authorization: `Bearer ${token}` },
    }).catch(() => {})
  } catch {
    // вкладка закрывается, логировать некуда
  }
}

// ---------- Квота YouTube (quota_usage) ----------
export async function loadQuota(day) {
  return run(
    'quota',
    async () => {
      const { data, error } = await client.from('quota_usage').select('units').eq('day_pacific', day).maybeSingle()
      if (error) throw error
      return data?.units ?? 0
    },
    'Не удалось загрузить счётчик квоты',
  )
}

export async function saveQuota(day, units) {
  return run(
    'quota',
    async () => {
      const { error } = await client
        .from('quota_usage')
        .upsert({ user_id: currentUserId(), day_pacific: day, units }, { onConflict: 'user_id,day_pacific' })
      if (error) throw error
    },
    'Не удалось сохранить счётчик квоты',
  )
}
