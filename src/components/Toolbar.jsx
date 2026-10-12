import { GearIcon, PlusIcon, RefreshIcon } from './icons.jsx'

// «Обновить» и «+» пока ничего не делают (появятся в итерации 2 и 4)
export default function Toolbar({ demo, onOpenSettings }) {
  return (
    <div className="toolbar">
      {demo && <span className="demo-badge">Демо-данные</span>}
      <button type="button" className="icon-btn" title="Обновить">
        <RefreshIcon />
      </button>
      <button type="button" className="icon-btn" title="Добавить канал">
        <PlusIcon />
      </button>
      <button type="button" className="icon-btn" title="Настройки" onClick={onOpenSettings}>
        <GearIcon />
      </button>
    </div>
  )
}
