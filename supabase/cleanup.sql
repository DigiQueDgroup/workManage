-- 期限が過ぎて1日たった課題を、毎日自動で片づける設定
--   ・期限から1日たった課題 → 論理削除（deleted_at を入れる。30日以内なら SQL で戻せる）
--   ・論理削除から30日たった課題 → 完全に削除（無料プランの容量を使い切らないため）
-- 何度実行しても壊れない。

create extension if not exists pg_cron;

select cron.schedule(
  'cleanup-expired-works',
  '30 18 * * *',   -- 毎日 18:30 UTC（= 翌 03:30 日本時間）
  $job$
  update public.works set deleted_at = now()
    where deleted_at is null and due_at < now() - interval '1 day';
  delete from public.works where deleted_at < now() - interval '30 days';
  $job$
);

-- 戻す:  update public.works set deleted_at = null where id = 課題ID;
-- 確認:  select * from cron.job_run_details order by start_time desc limit 5;
-- 停止:  select cron.unschedule('cleanup-expired-works');
