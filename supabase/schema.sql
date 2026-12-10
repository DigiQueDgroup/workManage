-- Supabase の SQL Editor に全部貼り付けて、1回だけ実行してください

create table public.classes (
  class_name text primary key check (char_length(class_name) between 1 and 30),
  created_at timestamptz not null default now()
);

create table public.works (
  id          bigint generated always as identity primary key,
  class_name  text not null references public.classes (class_name) on delete cascade,
  subject     text not null check (char_length(subject) between 1 and 50),
  title       text not null check (char_length(title) between 1 and 100),
  description text not null default '' check (char_length(description) <= 2000),
  due_at      timestamp not null,  -- 画面で入力した日時（日本時間）をそのまま保存
  created_by  text not null check (char_length(created_by) <= 30),
  created_at  timestamptz not null default now()
);

create index works_class_due_idx on public.works (class_name, due_at);

-- アクセス権限（ログインなし）
alter table public.classes enable row level security;
alter table public.works   enable row level security;

revoke all on public.classes, public.works from anon, authenticated;
grant select, insert         on public.classes to anon;
grant select, insert, delete on public.works   to anon;

create policy "classes_select" on public.classes for select to anon using (true);
create policy "classes_insert" on public.classes for insert to anon with check (true);
create policy "works_select"   on public.works   for select to anon using (true);
create policy "works_insert"   on public.works   for insert to anon with check (true);
create policy "works_delete"   on public.works   for delete to anon using (true);
