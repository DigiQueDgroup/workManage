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
