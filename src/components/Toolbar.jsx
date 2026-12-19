import { GearIcon, PlusIcon, RefreshIcon } from './icons.jsx'

// «Обновить» пока ничего не делает (появится в итерации 4)
export default function Toolbar({ onAdd, onOpenSettings }) {
  return (
    <div className="toolbar">
      <button type="button" className="icon-btn" title="Обновить">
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
