// Всё общение с Supabase живёт только в этом файле.
import { createClient } from '@supabase/supabase-js'
import { defaultColumns, normalizeColumns } from './columns.js'
import { describeError, logError } from './logger.js'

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
      const { data, error } = await client.from(SETTINGS_TABLE).select('columns_config, delta_visible').maybeSingle()
      if (error) throw error
      if (data) {
        return { columns: normalizeColumns(data.columns_config), deltaVisible: data.delta_visible !== false, created: false }
      }
      const columns = defaultColumns()
      const ins = await client
        .from(SETTINGS_TABLE)
        .insert({ user_id: currentUserId(), columns_config: columns, delta_visible: true })
      if (ins.error && ins.error.code !== '23505') throw ins.error
      return { columns, deltaVisible: true, created: true }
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
