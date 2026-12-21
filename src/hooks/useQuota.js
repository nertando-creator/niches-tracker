// Счётчик квоты YouTube API: день считается по America/Los_Angeles, значение хранится в quota_usage.
import { useCallback, useEffect, useRef, useState } from 'react'
import { loadQuota, saveQuota } from '../lib/db.js'
import { pacificDay } from '../lib/format.js'

export const QUOTA_LIMIT = 10000

export function useQuota() {
  const [state, setState] = useState(null) // { day, units }
  const ref = useRef(null)
  const saving = useRef(false)
  const dirty = useRef(false)

  useEffect(() => {
    let alive = true
    const day = pacificDay()
    const done = (units) => {
      if (!alive) return
      ref.current = { day, units }
      setState(ref.current)
    }
    loadQuota(day).then(done, () => done(0)) // ошибку уже записал db.js
    return () => {
      alive = false
    }
  }, [])

  // Если вкладка открыта через полночь по Pacific, перерисовываем счётчик: он покажет 0 нового дня
  const [, setTick] = useState(0)
  useEffect(() => {
    const id = setInterval(() => setTick((t) => t + 1), 30000)
    return () => clearInterval(id)
  }, [])

  // Прибавляет единицы; при смене дня по Pacific счёт начинается с нуля
  const add = useCallback((n) => {
    const day = pacificDay()
    const cur = ref.current ?? { day, units: 0 }
    const next = { day, units: (cur.day === day ? cur.units : 0) + n }
    ref.current = next
    setState(next)
    // Пишем одним запросом за раз, всегда последнее значение: при обновлении сотен каналов это не сотни запросов
    dirty.current = true
    if (saving.current) return
    saving.current = true
    ;(async () => {
      try {
        while (dirty.current) {
          dirty.current = false
          const cur = ref.current
          await saveQuota(cur.day, cur.units)
        }
      } catch {
        // ошибку уже записал db.js
      } finally {
        saving.current = false
      }
    })()
  }, [])

  return { ready: state !== null, units: state && state.day === pacificDay() ? state.units : 0, add }
}
