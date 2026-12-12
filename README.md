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
2. SQL Editorで `supabase/schema.sql`、続けて `supabase/push.sql` を実行する
3. `supabase/generate-vapid-keys.html` をブラウザで開き、通知用の鍵を作る
4. Edge Functions の Secrets に `VAPID_PUBLIC_KEY`、`VAPID_PRIVATE_KEY`、`VAPID_SUBJECT`（`mailto:メールアドレス`）を登録する
5. Edge Function `notify-new-work` を、`supabase/functions/notify-new-work/index.ts` の内容で作成して公開する
6. `js/api.js` の `SUPABASE_URL`、`SUPABASE_KEY`（Publishable key）、`VAPID_PUBLIC_KEY` を自分の値にする
7. `python3 -m http.server 8000` で起動し、`http://localhost:8000` で確認する

> [!WARNING]
> ログイン機能がないため、URLを知っている人は誰でも課題の追加・削除ができます。秘密鍵（`sb_secret_...`、`service_role`、`VAPID_PRIVATE_KEY`）は絶対にコードやGitHubに載せないでください。
