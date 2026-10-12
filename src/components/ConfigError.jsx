export default function ConfigError({ problems }) {
  return (
    <div className="center">
      <div className="card card--wide">
        <h1 className="card-title">Нет подключения к Supabase</h1>
        <ul className="problem-list">
          {problems.map((p) => (
            <li key={p}>{p}</li>
          ))}
        </ul>
        <p className="card-text">
          Проверь переменные окружения VITE_SUPABASE_URL и VITE_SUPABASE_PUBLISHABLE_KEY и пересобери проект.
        </p>
      </div>
    </div>
  )
}
