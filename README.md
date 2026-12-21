# Niches Tracker

Личный сайт для анализа YouTube-каналов: таблица каналов, ниши и плашки, метрики по длинным видео, обновление данных.

Стек: Vite + React (JSX), TanStack Table 8, Supabase (вход и база), YouTube Data API (ключ вводится в настройках), хостинг Vercel.

Переменные окружения (обе обязательны):

- `VITE_SUPABASE_URL` — адрес проекта Supabase, вида `https://xxxx.supabase.co`
- `VITE_SUPABASE_PUBLISHABLE_KEY` — publishable-ключ (`sb_publishable_...`), secret-ключ сюда не кладут

Версии: v4.0 — итерация 4, v4.1 — правки внутри неё, v5.0 — следующая итерация. Номер виден в панели «Логи».

Папки:

- `src/components` — экраны, таблица, окна и поповеры
- `src/hooks` — настройки, каналы, квота, обновление каналов
- `src/lib` — Supabase (`db.js`), YouTube API (`youtube.js`), расчёт и подготовка метрик (`metrics.js`), логи, форматирование
- `src/styles` — `tokens.css` (все цвета и размеры) и `app.css`
- `supabase` — `schema.sql` для SQL Editor
