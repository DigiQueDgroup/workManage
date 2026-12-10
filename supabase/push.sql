-- 通知機能の追加。schema.sql を実行した後に、SQL Editor で1回だけ実行してください

-- 通知済みの目印（同じ課題の通知を2回送らないため）
alter table public.works add column notified_at timestamptz;

create table public.push_subscriptions (
  endpoint   text primary key check (endpoint like 'https://%' and char_length(endpoint) <= 1000),
  p256dh     text not null check (char_length(p256dh) <= 200),
  auth       text not null check (char_length(auth) <= 100),
  class_name text not null references public.classes (class_name) on delete cascade,
  updated_at timestamptz not null default now()
);

-- 通知先は画面側から直接読み書きできないようにする（下の関数だけを使う）
alter table public.push_subscriptions enable row level security;
revoke all on public.push_subscriptions from anon, authenticated;

-- Edge Function 用の権限
grant select, delete on public.push_subscriptions to service_role;
grant select, update on public.works to service_role;

create function public.save_push_subscription(p_endpoint text, p_p256dh text, p_auth text, p_class text)
returns void language sql security definer set search_path = '' as $$
  insert into public.push_subscriptions (endpoint, p256dh, auth, class_name)
  values (p_endpoint, p_p256dh, p_auth, p_class)
  on conflict (endpoint) do update
    set p256dh = excluded.p256dh, auth = excluded.auth,
        class_name = excluded.class_name, updated_at = now();
$$;

create function public.set_push_class(p_endpoint text, p_class text)
returns void language sql security definer set search_path = '' as $$
  update public.push_subscriptions set class_name = p_class, updated_at = now()
  where endpoint = p_endpoint;
$$;

create function public.delete_push_subscription(p_endpoint text)
returns void language sql security definer set search_path = '' as $$
  delete from public.push_subscriptions where endpoint = p_endpoint;
$$;

revoke execute on function public.save_push_subscription(text, text, text, text),
  public.set_push_class(text, text), public.delete_push_subscription(text) from public;
grant execute on function public.save_push_subscription(text, text, text, text),
  public.set_push_class(text, text), public.delete_push_subscription(text) to anon;
