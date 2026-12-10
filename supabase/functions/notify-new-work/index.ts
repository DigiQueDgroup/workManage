// 追加された課題を、同じクラスの端末に通知する Edge Function
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import { corsHeaders } from "npm:@supabase/supabase-js@2.120.0/cors";
import webpush from "npm:web-push@3.6.7";

// 通知の送り先として許可するサービス（それ以外のURLには送らない）
const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "push.apple.com",
  "push.services.mozilla.com",
  "notify.windows.com",
];

function isPushService(endpoint) {
  try {
    const host = new URL(endpoint).hostname;
    return PUSH_HOSTS.some((h) => host === h || host.endsWith("." + h));
  } catch {
    return false;
  }
}

const reply = (body, status = 200) =>
  Response.json(body, { status, headers: corsHeaders });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  try {
    const { workId, senderEndpoint } = await req.json();
    if (!Number.isInteger(workId)) return reply({ error: "workId is required" }, 400);

    const secretKey =
      JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ??
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const db = createClient(Deno.env.get("SUPABASE_URL"), secretKey);

    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT"),
      Deno.env.get("VAPID_PUBLIC_KEY"),
      Deno.env.get("VAPID_PRIVATE_KEY"),
    );

    // 追加から5分以内で、まだ通知していない課題だけを対象にする
    const { data: work, error: workError } = await db
      .from("works")
      .update({ notified_at: new Date().toISOString() })
      .eq("id", workId)
      .is("notified_at", null)
      .gte("created_at", new Date(Date.now() - 5 * 60 * 1000).toISOString())
      .select("class_name, subject, title")
      .maybeSingle();
    if (workError) throw workError;
    if (!work) return reply({ sent: 0, skipped: true });

    const { data: subs, error: subsError } = await db
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth")
      .eq("class_name", work.class_name);
    if (subsError) throw subsError;

    const payload = JSON.stringify({
      title: `${work.class_name} に課題が追加されました`,
      body: `${work.subject}：${work.title}`,
      url: "./index.html",
    });

    let sent = 0;
    let failed = 0;
    await Promise.all(
      subs
        .filter((s) => s.endpoint !== senderEndpoint && isPushService(s.endpoint))
        .map(async (s) => {
          try {
            await webpush.sendNotification(
              { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
              payload,
            );
            sent++;
          } catch (e) {
            failed++;
            console.error("送信失敗", e.statusCode, e.body ?? e.message);
            // 無効になった通知先は削除する
            if (e.statusCode === 404 || e.statusCode === 410) {
              await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
            }
          }
        }),
    );

    return reply({ sent, failed });
  } catch (e) {
    console.error(e);
    return reply({ error: "notification failed" }, 500);
  }
});
