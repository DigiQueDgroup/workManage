-- 期限の前日 18:00（日本時間）に、リマインド通知を送る設定
-- 実行前に、下の「ここに合言葉」を自分で決めた長いランダム文字列に書き換えること。
-- 同じ文字列を、Edge Functions の Secrets に REMINDER_SECRET として登録する。
-- 何度実行しても壊れない（合言葉を変えたいときは、書き換えて再実行する）。

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

alter table public.works add column if not exists reminded_at timestamptz;

do $$
begin
  if exists (select 1 from vault.secrets where name = 'reminder_secret') then
    perform vault.update_secret(
      (select id from vault.secrets where name = 'reminder_secret'),
      'dfhdaiuwoehuiwo49');
  else
    perform vault.create_secret('dfhdaiuwoehuiwo49', 'reminder_secret');
  end if;
end $$;

-- 毎日 09:00 UTC（= 18:00 日本時間）
select cron.schedule(
  'send-reminders',
  '0 9 * * *',
  $job$
  select net.http_post(
    url := 'https://liyixqcbocqgrjhnsmsr.supabase.co/functions/v1/send-reminders',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (
        select decrypted_secret from vault.decrypted_secrets where name = 'reminder_secret')
    ),
    body := '{}'::jsonb
  );
  $job$
);

-- 確認: select * from cron.job_run_details order by start_time desc limit 5;
-- 停止:  select cron.unschedule('send-reminders');
