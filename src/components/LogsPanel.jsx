import { useEffect, useRef, useState } from 'react'
import { clearLogs, formatLogsText, formatTime, markRead, useLogs } from '../lib/logger.js'
import { APP_VERSION } from '../lib/version.js'

async function copyText(text) {
  try {
    await navigator.clipboard.writeText(text)
  } catch {
    const ta = document.createElement('textarea')
    ta.value = text
    document.body.appendChild(ta)
    ta.select()
    document.execCommand('copy')
    ta.remove()
  }
}

export default function LogsPanel() {
  const { entries, unread, unreadWarn } = useLogs()
  const [open, setOpen] = useState(false)
  const [copied, setCopied] = useState(false)
  const listRef = useRef(null)

  useEffect(() => {
    if (open && (unread || unreadWarn)) markRead()
  }, [open, unread, unreadWarn])

  useEffect(() => {
    if (open && listRef.current) listRef.current.scrollTop = listRef.current.scrollHeight
  }, [open, entries.length])

  useEffect(() => {
    if (!open) return
    const onKey = (e) => e.key === 'Escape' && setOpen(false)
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])

  const copyAll = async () => {
    await copyText(formatLogsText(entries, APP_VERSION))
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  return (
    <>
      {open && (
        <div className="logs-panel" role="dialog" aria-label="Логи">
          <div className="logs-head">
            <span className="logs-title">Логи</span>
            <span className="logs-version">{APP_VERSION}</span>
            <span className="logs-spacer" />
            <button type="button" className="small-btn" onClick={copyAll}>
              {copied ? 'Скопировано' : 'Скопировать всё'}
            </button>
            <button type="button" className="small-btn" onClick={clearLogs}>
              Очистить
            </button>
          </div>
          <div className="logs-list" ref={listRef}>
            {entries.length === 0 && <div className="logs-empty">Записей нет</div>}
            {entries.map((e) => (
              <div key={e.id} className={`log-row log-row--${e.level}`}>
                <span className="log-time">{formatTime(e.ts)}</span>
                <span className="log-level">{e.level}</span>
                <span className="log-where">{e.where}</span>
                <span className="log-text">{e.text}</span>
              </div>
            ))}
          </div>
        </div>
      )}
      <button type="button" className="logs-btn" onClick={() => setOpen((v) => !v)} aria-expanded={open}>
        Логи
        {unread > 0 ? (
          <span className="logs-dot" aria-label="есть ошибки" />
        ) : (
          unreadWarn > 0 && <span className="logs-dot logs-dot--warn" aria-label="есть предупреждения" />
        )}
      </button>
    </>
  )
}
