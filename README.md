# workManage-WebFront
> [!NOTE]
> ### 概要
課題管理システムのフロントエンド。バックエンド（データ保存と通知）にSupabaseを採用

> [!NOTE]
> ### 機能 
- PWAによるWEBアプリ化
- キャッシュ機能によるオフライン時表示(
データ更新はオンライン)
- 完了・未完了の個別表示・切り替え
- カレンダーによる日付別表示
- PWA(アプリ追加時)時にプッシュ通知を受け取る(任意)
  
> [!NOTE]
> ### バージョン
<ユーザー>    利用者の体感に影響を与える内容  
<サイレント>  内部のリファクタリングや改善
- ### V3.3
  - <ユーザー>期限が過ぎて1日たった課題は、一覧・カレンダーから消えるように（期限当日と翌日は残るので、出し忘れに気づけます）
  - <サイレント>`supabase/cleanup.sql` で、期限切れの課題を毎日自動で論理削除し、30日後に完全削除
- ### V3.2
  - <ユーザー>期限の前日18:00に「明日が期限の課題」をまとめて通知（通知をオンにした端末が対象）
  - <ユーザー>カードの登場、完了時の弾む動き、24時間以内のカードの脈動、期限切れの揺れ、モーダルの開閉などのアニメーションを追加（端末の「視差効果を減らす」設定で無効になります）
- ### V3.1
  - <ユーザー>課題一覧に「未完了／完了／すべて」の絞り込みを追加（期限が14日以上過ぎた未完了は初期表示から隠れます）
  - <ユーザー>カレンダーの月移動が月末（29〜31日）に壊れる不具合を修正
  - <ユーザー>ボタンのタップ領域拡大、キーボード操作、入力文字数の上限、分かりやすいエラー表示
  - <ユーザー>課題の削除は投稿した端末からのみ可能に（ログインは不要。端末ごとに自動で匿名サインインします）
  - <サイレント>書き込み制限（1時間30件、クラスあたり300件）、投稿者情報の非公開化、削除を論理削除に変更
- ### V3.0
  - <サイレント>バックエンドをjavalin製APIからSupabaseに変更（通知もSupabase Edge Functionに移行）
  - <注意>以前のサーバーの課題と通知登録は引き継がれません。通知は一度オフにして、オンにし直してください
- ### V2.1
  - <ユーザー>通知を有効にしていると課題が増えた時などに通知が来るように
  - <サイレント>通知システムに合わせてサーバーと端末間の通信を追加
- ### v2.0
  - <ユーザー>カレンダー機能の追加による日付単位での課題の表示を追加
  - <サイレント>バックエンドのjavalin製独自API化による応答速度の向上(5〜10倍)
  - <サイレント>内部ロジックの整理によるメンテナンス性の向上
- ### v1.5
  - <ユーザー>各課題の残り時間を計算し24時間未満なら赤文字＋分単位で表記 24時間以上は日単位で表示するように調整
  - <サイレント>CSSを整理

> [!NOTE]
> ### Supabaseの設定手順
1. Supabaseでプロジェクトを作成する
2. Authentication → Sign In / Providers で **Allow anonymous sign-ins** をオンにする
3. SQL Editorで `supabase/schema.sql`、`supabase/push.sql`、`supabase/hardening.sql` を順に実行する
4. `supabase/generate-vapid-keys.html` をブラウザで開き、通知用の鍵を作る
5. Edge Functions の Secrets に `VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT`（`mailto:メールアドレス`）を登録する
6. Edge Function `notify-new-work` を、`supabase/functions/notify-new-work/index.ts` の内容で作成して公開する
7. `js/api.js` の `SUPABASE_URL`、`SUPABASE_KEY`（Publishable key）、`VAPID_PUBLIC_KEY` を自分の値にする
8. `python3 -m http.server 8000` で起動し、`http://localhost:8000` で確認する

> [!WARNING]
> 秘密鍵（`sb_secret_...`、`service_role`、`VAPID_PRIVATE_KEY`）は絶対にコードやGitHubに載せないでください。

> [!NOTE]
> ### 運用メモ
- 課題の追加・削除には匿名サインインを使います（利用者の操作は不要）。削除できるのは投稿した端末のみで、`hardening.sql` 適用前の課題は管理画面からのみ削除できます
- 削除は論理削除です。戻すには SQL Editor で `update public.works set deleted_at = null where id = 課題ID;`
- 無料プランは**7日間アクセスがないと一時停止**し、自動バックアップもありません。`.github/workflows/keepalive.yml` で週1回アクセスしています（リポジトリの Secrets/Variables は不要）。大切な運用では定期的にデータをエクスポートするか、Proプランを検討してください
- Edge Function は `index.ts` を貼り替えて再デプロイしてください（サインイン済みユーザーのみ通知を送れます）

> [!NOTE]
> ### 期限前日リマインドの設定
1. Edge Functions に `send-reminders` を作り、`supabase/functions/send-reminders/index.ts` を貼って公開する（**Verify JWT はオフ**にする）
2. Edge Functions の Secrets に、長いランダム文字列を `REMINDER_SECRET` として登録する
3. `supabase/reminder.sql` の「ここに合言葉」2か所を、手順2と同じ文字列に書き換えて SQL Editor で実行する
4. 毎日18:00（日本時間）に実行されます。結果は `select * from cron.job_run_details order by start_time desc limit 5;` で確認できます
- 完了済みの記録は各端末にしか無いため、完了した課題も通知に含まれます

> [!NOTE]
> ### 期限切れの自動削除の設定
- SQL Editor で `supabase/cleanup.sql` を1回実行します（毎日03:30 日本時間に実行）
- 論理削除から30日以内なら `update public.works set deleted_at = null where id = 課題ID;` で戻せます
