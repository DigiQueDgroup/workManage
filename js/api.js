// Supabase の接続先（公開してよい値のみ）
const SUPABASE_URL = "https://liyixqcbocqgrjhnsmsr.supabase.co";
const SUPABASE_KEY = "sb_publishable_q9WdY49y8otsefErtxEl3w_NJEy1y2p"; // 公開用キー（sb_publishable_...）。secret キーは絶対に書かない
const VAPID_PUBLIC_KEY = "BMRQwuABHzINwVyu-yipyh8zv9PQ6w4XYaqeqATfLvYfiBTf2mxZkByxo8ebMmYeSyxcyplE42D3kjreUWtJtY4"; // 通知用の公開鍵（秘密鍵はここに書かない）

// 一覧に出す課題の範囲（期限がこの日数より前のものは取得しない）と、最大件数
const TASK_LOOKBACK_DAYS = 1; // 期限が過ぎて1日たった課題は表示しない
const TASK_MAX_ROWS = 300;

let db = null;
let sessionPromise = null;

function getDb() {
    if (!db) {
        if (!window.supabase) throw new Error("Supabaseライブラリを読み込めませんでした");
        db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    }
    return db;
}

// 利用者には見えない「匿名サインイン」。書き込みの前に、端末ごとに1回だけ行う
// （サインインの状態は端末に保存されるので、2回目以降は通信しない）
function ensureSession() {
    if (!sessionPromise) {
        sessionPromise = (async () => {
            const client = getDb();
            const { data } = await client.auth.getSession();
            if (data?.session) return;
            const { error } = await client.auth.signInAnonymously();
            if (error) throw error;
        })().catch((e) => {
            sessionPromise = null; // 失敗したら、次の操作でもう一度試す
            throw e;
        });
    }
    return sessionPromise;
}

// 利用者に見せる、分かりやすい日本語のエラー文にする
function friendlyMessage(message) {
    const m = String(message || "");
    if (/rate_limit/i.test(m)) return "短い時間に追加しすぎています。しばらく待ってからもう一度お試しください。";
    if (/class_full/i.test(m)) return "このクラスの課題が上限（300件）に達しています。";
    if (/class_limit/i.test(m)) return "クラスの数が上限に達しています。管理者に連絡してください。";
    if (/anonymous sign-ins are disabled/i.test(m)) return "準備が完了していません。管理者の設定（匿名サインイン）が必要です。";
    if (/works_due_range/i.test(m)) return "期限の日付が正しくありません。";
    if (/classes_name_format/i.test(m)) return "クラス名の形式が正しくありません。";
    if (/check constraint|value too long/i.test(m)) return "入力が長すぎるか、使えない形式が含まれています。";
    if (/failed to fetch|networkerror|load failed|network request failed/i.test(m)) return "通信に失敗しました。電波の良い場所でもう一度お試しください。";
    if (/jwt|permission denied|row-level security|not authorized/i.test(m)) return "この操作はできません。画面を再読み込みして、もう一度お試しください。";
    return "うまくいきませんでした。しばらくしてからもう一度お試しください。";
}

// Supabaseのエラーを、分かりやすい例外にする
function unwrap({ data, error }) {
    if (error) {
        console.warn("Supabase error:", error);
        throw new Error(friendlyMessage(error.message));
    }
    return data;
}

// 書き込み系の共通処理（サインイン → 実行）
async function withSession(run) {
    try {
        await ensureSession();
    } catch (e) {
        console.warn("匿名サインインに失敗:", e);
        throw new Error(friendlyMessage(e?.message));
    }
    return unwrap(await run(getDb()));
}

/**
 * 1. クラス一覧を取得する
 * 戻り値: {"status": "SUCCESS", "data": ["1-1issR8", ...]}
 */
async function apiGetClassList() {
    const rows = unwrap(await getDb()
        .from("classes")
        .select("class_name")
        .order("class_name"));
    return { status: "SUCCESS", data: rows.map(row => row.class_name) };
}

/**
 * 2. 指定したクラスの課題一覧を取得する（期限が近い順）
 * 戻り値: {"status": "SUCCESS", "works": [...]}
 * ※ 投稿者名などは、データベース側で読み取れないようにしてあります
 */
async function apiGetTasks(className) {
    const since = new Date(Date.now() - TASK_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
    const pad = (n) => String(n).padStart(2, "0");
    const sinceStr = `${since.getFullYear()}-${pad(since.getMonth() + 1)}-${pad(since.getDate())}T00:00:00`;

    const works = unwrap(await getDb()
        .from("works")
        .select("id, className:class_name, subject, title, description, date:due_at, createAt:created_at")
        .eq("class_name", className)
        .gte("due_at", sinceStr)
        .order("due_at")
        .limit(TASK_MAX_ROWS));
    return { status: "SUCCESS", works };
}

/**
 * クラスを新規登録する（登録済みなら何もしない）
 */
async function apiCreateClass(className) {
    await withSession((client) => client
        .from("classes")
        .upsert({ class_name: className }, { onConflict: "class_name", ignoreDuplicates: true }));
    return { status: "SUCCESS" };
}

/**
 * 3. 課題を追加する
 * @param {object} payload - { subject, title, description, date, createBy }
 */
async function apiAddTask(className, payload) {
    const work = await withSession((client) => client
        .from("works")
        .insert({
            class_name: className,
            subject: payload.subject,
            title: payload.title,
            description: payload.description,
            due_at: payload.date,
            created_by: payload.createBy
        })
        .select("id")
        .single());
    notifyNewWork(work.id); // 通知の完了は待たない
    return { status: "SUCCESS" };
}

/**
 * 4. 課題を削除する（実際には「消したことにして残す」）
 * 投稿した端末からのみ削除できます。
 * 戻り値: boolean (削除できたら true)
 */
async function apiDeleteTask(className, id) {
    const deleted = await withSession((client) => client
        .rpc("delete_work", { p_id: id, p_class: className }));
    return deleted === true;
}

// ==========================================
// 5. Web Push 通知
// ==========================================

// 同じクラスの端末への通知を依頼する（失敗しても課題の追加は成功扱い）
async function notifyNewWork(workId) {
    try {
        let senderEndpoint = "";
        if ("serviceWorker" in navigator && "PushManager" in window) {
            const reg = await navigator.serviceWorker.getRegistration();
            const sub = await reg?.pushManager.getSubscription();
            if (sub) senderEndpoint = sub.endpoint; // 自分には通知しない
        }
        const { error } = await getDb().functions.invoke("notify-new-work", {
            body: { workId, senderEndpoint }
        });
        if (error) console.warn("通知の送信に失敗:", error);
    } catch (e) {
        console.warn("通知の送信に失敗:", e);
    }
}

async function apiGetVapidPublicKey() {
    return { publicKey: VAPID_PUBLIC_KEY };
}

async function apiSubscribePush(payload) {
    await withSession((client) => client.rpc("save_push_subscription", {
        p_endpoint: payload.endpoint,
        p_p256dh: payload.p256dh,
        p_auth: payload.auth,
        p_class: payload.lastClassId
    }));
    return { status: "SUCCESS" };
}

async function apiUpdateLastClass(payload) {
    await withSession((client) => client.rpc("set_push_class", {
        p_endpoint: payload.endpoint,
        p_class: payload.lastClassId
    }));
    return { status: "SUCCESS" };
}

async function apiUnsubscribePush(endpoint) {
    await withSession((client) => client.rpc("delete_push_subscription", { p_endpoint: endpoint }));
    return true;
}
