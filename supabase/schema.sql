-- Niches Tracker v2.0: схема базы.
-- Запускать в Supabase -> SQL Editor ПОСЛЕ создания пользователя (Authentication -> Users),
-- иначе стартовые списки ниш и плашек не создадутся. Скрипт можно запускать повторно.
-- Примечание: channels.youtube_channel_id это ID канала на YouTube (текст),
-- а channel_id в остальных таблицах это channels.id (uuid).
-- Уже созданную базу обновляй патчем v2.0 (ALTER), а не этим файлом целиком.

-- ---------- Таблицы ----------

create table if not exists public.channels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  youtube_channel_id text not null,
  title text not null,
  handle text,
  avatar_url text,
  url text,
  subscribers bigint,
  subscribers_at_add bigint,
  subscribers_prev bigint,
  subscribers_hidden boolean not null default false,
  is_unavailable boolean not null default false,
  note text,
  added_at timestamptz not null default now(),
  unique (user_id, youtube_channel_id)
);

-- v4.0: пометка каналов, пропавших с YouTube (для базы, созданной раньше)
alter table public.channels add column if not exists is_unavailable boolean not null default false;

create table if not exists public.channel_metrics (
  channel_id uuid not null references public.channels (id) on delete cascade,
  format text not null check (format in ('long', 'shorts')),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  er numeric,
  er_reason text,
  videos_counted integer,
  views_subs numeric,
  last_upload_at timestamptz,
  first_video_at timestamptz,
  first_video_capped boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (channel_id, format)
);

create table if not exists public.niches (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  color text not null check (color in ('blue', 'green', 'orange', 'purple', 'pink', 'yellow', 'red', 'teal', 'cyan')),
  sort_order integer not null default 0
);

create table if not exists public.comment_chips (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name text not null,
  color text not null check (color in ('blue', 'green', 'orange', 'purple', 'pink', 'yellow', 'red', 'teal', 'cyan')),
  sort_order integer not null default 0
);

create table if not exists public.channel_niches (
  channel_id uuid not null references public.channels (id) on delete cascade,
  niche_id uuid not null references public.niches (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  primary key (channel_id, niche_id)
);

create table if not exists public.channel_comment_chips (
  channel_id uuid not null references public.channels (id) on delete cascade,
  chip_id uuid not null references public.comment_chips (id) on delete cascade,
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  primary key (channel_id, chip_id)
);

-- Одна строка на пользователя. columns_config: [{"key":"name","visible":true,"width":210}, ...],
-- порядок колонок = порядок в списке.
create table if not exists public.user_settings (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  columns_config jsonb not null default '[]'::jsonb,
  delta_visible boolean not null default true,
  youtube_api_key text,
  last_refresh_at timestamptz,
  updated_at timestamptz not null default now()
);

create table if not exists public.quota_usage (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  day_pacific date not null,
  units integer not null default 0,
  primary key (user_id, day_pacific)
);

-- ---------- Доступ: только владелец (RLS) и права для вошедших ----------

do $$
declare
  t text;
begin
  foreach t in array array[
    'channels', 'channel_metrics', 'niches', 'comment_chips',
    'channel_niches', 'channel_comment_chips', 'user_settings', 'quota_usage'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on table public.%I from anon', t);
    execute format('grant select, insert, update, delete on table public.%I to authenticated', t);
    if not exists (
      select 1 from pg_policies where schemaname = 'public' and tablename = t and policyname = 'owner_all'
    ) then
      execute format(
        'create policy owner_all on public.%I for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()))',
        t
      );
    end if;
  end loop;
end $$;

-- ---------- Стартовые списки (для единственного пользователя) ----------

insert into public.niches (user_id, name, color, sort_order)
select u.id, v.name, v.color, v.ord
from (select id from auth.users order by created_at limit 1) u
cross join (values
  ('3D / CGI', 'blue', 1),
  ('Анимация', 'purple', 2),
  ('Геймплей', 'green', 3),
  ('Туториалы', 'orange', 4),
  ('Влог', 'yellow', 5),
  ('Дизайн', 'teal', 6),
  ('Музыка', 'pink', 7),
  ('Технологии', 'red', 8)
) as v (name, color, ord)
where not exists (select 1 from public.niches n where n.user_id = u.id);

insert into public.comment_chips (user_id, name, color, sort_order)
select u.id, v.name, v.color, v.ord
from (select id from auth.users order by created_at limit 1) u
cross join (values
  ('В долгосрочный план', 'blue', 1),
  ('Внешка / идеи', 'purple', 2),
  ('Из популярных', 'green', 3),
  ('Разобрать ошибки', 'red', 4),
  ('На трендах / нишовый', 'orange', 5),
  ('Не знаю / глянуть позже', 'yellow', 6),
  ('Только старые', 'teal', 7),
  ('Следить', 'pink', 8),
  ('Интересный', 'cyan', 9)
) as v (name, color, ord)
where not exists (select 1 from public.comment_chips c where c.user_id = u.id);
