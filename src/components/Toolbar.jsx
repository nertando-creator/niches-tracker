import { GearIcon, PlusIcon, RefreshIcon } from './icons.jsx'

// «Обновить»: крутится во время обновления, темнеет и неактивна, пока не прошло 12 часов
export default function Toolbar({ onAdd, onOpenSettings, onRefresh, refreshing, refreshLocked, refreshTitle }) {
  return (
    <div className="toolbar">
      <button
        type="button"
        className={`icon-btn${refreshing ? ' is-spinning' : ''}`}
        title={refreshTitle}
        onClick={onRefresh}
        disabled={refreshing || refreshLocked}
      >
        <RefreshIcon />
      </button>
      <button type="button" className="icon-btn" title="Добавить канал" onClick={onAdd}>
        <PlusIcon />
      </button>
      <button type="button" className="icon-btn" title="Настройки" onClick={onOpenSettings}>
        <GearIcon />
      </button>
    </div>
  )
}
