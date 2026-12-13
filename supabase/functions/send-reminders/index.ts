// 期限が「明日」の課題を、同じクラスの端末にまとめて通知する Edge Function
// 毎日 18:00（日本時間）に pg_cron から呼ばれる（supabase/reminder.sql）
import { createClient } from "npm:@supabase/supabase-js@2.120.0";
import webpush from "npm:web-push@3.6.7";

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

const JST_MS = 9 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

// 「日本時間の明日 0:00 〜 翌日 0:00」を UTC の時刻で返す
function tomorrowRangeJst(nowMs) {
  const j = new Date(nowMs + JST_MS);
  const start = Date.UTC(j.getUTCFullYear(), j.getUTCMonth(), j.getUTCDate() + 1) - JST_MS;
  return { start: new Date(start), end: new Date(start + DAY_MS) };
}

function buildBody(works) {
  const line = (w) => `${w.subject}：${w.title}`;
  if (works.length === 1) return line(works[0]).slice(0, 120);
  const shown = works.slice(0, 3).map(line).join("、");
  const rest = works.length > 3 ? ` ほか${works.length - 3}件` : "";
  return `${works.length}件　${shown}${rest}`.slice(0, 160);
}

Deno.serve(async (req) => {
  try {
    // 合言葉（REMINDER_SECRET）が合う呼び出しだけを受け付ける
    const secret = Deno.env.get("REMINDER_SECRET");
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!secret || token !== secret) {
      return Response.json({ error: "unauthorized" }, { status: 401 });
    }

    const secretKey =
      JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") ?? "{}").default ??
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    const db = createClient(Deno.env.get("SUPABASE_URL"), secretKey, {
      auth: { persistSession: false },
    });

    webpush.setVapidDetails(
      Deno.env.get("VAPID_SUBJECT"),
      Deno.env.get("VAPID_PUBLIC_KEY"),
      Deno.env.get("VAPID_PRIVATE_KEY"),
    );

    const { start, end } = tomorrowRangeJst(Date.now());

    // まだ通知していない「明日が期限」の課題を、通知済みにしながら取り出す（二重送信の防止）
    const { data: works, error: workError } = await db
      .from("works")
      .update({ reminded_at: new Date().toISOString() })
      .is("deleted_at", null)
      .is("reminded_at", null)
      .gte("due_at", start.toISOString())
      .lt("due_at", end.toISOString())
      .select("class_name, subject, title, due_at");
    if (workError) throw workError;
    if (!works || works.length === 0) return Response.json({ classes: 0, sent: 0 });

    const byClass = new Map();
    for (const w of works) {
      if (!byClass.has(w.class_name)) byClass.set(w.class_name, []);
      byClass.get(w.class_name).push(w);
    }

    const { data: subs, error: subsError } = await db
      .from("push_subscriptions")
      .select("endpoint, p256dh, auth, class_name")
      .in("class_name", [...byClass.keys()]);
    if (subsError) throw subsError;

    let sent = 0;
    let failed = 0;
    await Promise.all(
      subs.filter((s) => isPushService(s.endpoint)).map(async (s) => {
        const list = byClass.get(s.class_name);
        const payload = JSON.stringify({
          title: `${s.class_name} 明日が期限の課題があります`,
          body: buildBody(list),
          url: "./index.html",
        });
        try {
          await webpush.sendNotification(
            { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
            payload,
          );
          sent++;
        } catch (e) {
          failed++;
          console.error("送信失敗", e.statusCode, e.body ?? e.message);
          if (e.statusCode === 404 || e.statusCode === 410) {
            await db.from("push_subscriptions").delete().eq("endpoint", s.endpoint);
          }
        }
      }),
    );

    return Response.json({ classes: byClass.size, works: works.length, sent, failed });
  } catch (e) {
    console.error(e);
    return Response.json({ error: "reminder failed" }, { status: 500 });
  }
});
