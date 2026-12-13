-- セキュリティ強化。schema.sql と push.sql を実行した後に、SQL Editor で1回だけ実行してください
-- （何度実行しても大丈夫です）
--
-- 事前に Supabase の「Authentication」→「Sign In / Providers」で
-- 「Allow anonymous sign-ins」をオンにしてください。
-- 匿名サインインは、アプリが自動で行います。利用者がログインする必要はありません。

-- ① 課題に「投稿した端末」と「削除した日時」を持たせる
alter table public.works add column if not exists owner_id   uuid default auth.uid();
alter table public.works add column if not exists deleted_at timestamptz;
create index if not exists works_class_active_idx
  on public.works (class_name, due_at) where deleted_at is null;

-- ② 入力の形式チェック（今ある行は対象外、これから入る行だけ確認）
alter table public.classes drop constraint if exists classes_name_format;
alter table public.classes add constraint classes_name_format
  check (class_name ~ '^[0-9]{1,2}-[0-9]{1,2}[A-Za-z]{1,10}R[0-9]{1,2}$') not valid;
alter table public.works drop constraint if exists works_due_range;
alter table public.works add constraint works_due_range
  check (due_at > timestamp '2020-01-01' and due_at < timestamp '2100-01-01') not valid;

-- ③ 荒らし対策：投稿数とクラス数に上限をつける
create or replace function public.limit_work_inserts()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- 1人（1端末）あたり、1時間に30件まで
  if (select count(*) from public.works
       where owner_id = new.owner_id and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'rate_limit: too many tasks';
  end if;
  -- 1クラスあたり、直近60日以降の課題は300件まで
  if (select count(*) from public.works
       where class_name = new.class_name and deleted_at is null
         and due_at > now() - interval '60 days') >= 300 then
    raise exception 'class_full: too many tasks in this class';
  end if;
  return new;
end $$;
drop trigger if exists works_limit on public.works;
create trigger works_limit before insert on public.works
  for each row execute function public.limit_work_inserts();

create or replace function public.limit_classes()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.classes) >= 200 then
    raise exception 'class_limit: too many classes';
  end if;
  return new;
end $$;
drop trigger if exists classes_limit on public.classes;
create trigger classes_limit before insert on public.classes
  for each row execute function public.limit_classes();

-- ④ 削除は「消したことにして残す」。投稿した端末だけが実行できる
create or replace function public.delete_work(p_id bigint, p_class text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  update public.works set deleted_at = now()
   where id = p_id and class_name = p_class
     and owner_id = auth.uid() and deleted_at is null;
  get diagnostics n = row_count;
  return n > 0;
end $$;

-- ⑤ 権限をつくり直す（匿名サインインした利用者は authenticated として扱われます）
revoke all on public.classes, public.works from anon, authenticated;

-- 読み取り：投稿者名や投稿した端末は見せない。削除済みは見せない
grant select (id, class_name, subject, title, description, due_at, created_at)
  on public.works to anon, authenticated;
grant select on public.classes to anon, authenticated;

-- 書き込み：サインイン済みの利用者だけ。投稿した端末（owner_id）は自動で入る
grant insert (class_name, subject, title, description, due_at, created_by)
  on public.works to authenticated;
grant insert (class_name) on public.classes to authenticated;

drop policy if exists "classes_select" on public.classes;
drop policy if exists "classes_insert" on public.classes;
drop policy if exists "works_select"   on public.works;
drop policy if exists "works_insert"   on public.works;
drop policy if exists "works_delete"   on public.works;

create policy "classes_select" on public.classes for select to anon, authenticated using (true);
create policy "classes_insert" on public.classes for insert to authenticated with check (true);
create policy "works_select"   on public.works   for select to anon, authenticated using (deleted_at is null);
create policy "works_insert"   on public.works   for insert to authenticated with check (owner_id = auth.uid());

-- 関数の実行権限
revoke execute on function public.delete_work(bigint, text) from public;
grant  execute on function public.delete_work(bigint, text) to authenticated;
grant  execute on function public.save_push_subscription(text, text, text, text),
                           public.set_push_class(text, text),
                           public.delete_push_subscription(text) to authenticated;

-- 間違えて消した課題を戻す場合（SQL Editor で実行）:
--   update public.works set deleted_at = null where id = 123;
