# Niches Tracker

Личный сайт для анализа YouTube-каналов: таблица каналов, ниши, метрики.

Стек: Vite + React (JSX), TanStack Table 8, Supabase (вход и база), хостинг Vercel.

Переменные окружения (обе обязательны):

- `VITE_SUPABASE_URL` — адрес проекта Supabase, вида `https://xxxx.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` — publishable-ключ (`sb_publishable_...`), secret-ключ сюда не кладут

Версии: v1.0 — первая рабочая версия итерации, v1.1 — правки внутри неё, v2.0 — следующая итерация. Номер версии виден в панели «Логи».

Папки:

- `src/components` — экраны и части интерфейса
- `src/hooks` — загрузка и сохранение настроек
- `src/lib` — Supabase (`db.js`), YouTube API (`youtube.js`), логи, форматирование, колонки
- `src/styles` — `tokens.css` (все цвета и размеры) и `app.css`
- `supabase` — `schema.sql` для SQL Editor
