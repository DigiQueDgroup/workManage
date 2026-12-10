// Supabase の接続先（公開してよい値のみ）
const SUPABASE_URL = "https://liyixqcbocqgrjhnsmsr.supabase.co";
const SUPABASE_KEY = "sb_publishable_q9WdY49y8otsefErtxEl3w_NJEy1y2p"; // 公開用キー（sb_publishable_...）。secret キーは絶対に書かない
const VAPID_PUBLIC_KEY = "BMRQwuABHzINwVyu-yipyh8zv9PQ6w4XYaqeqATfLvYfiBTf2mxZkByxo8ebMmYeSyxcyplE42D3kjreUWtJtY4"; // 通知用の公開鍵（秘密鍵はここに書かない）

let db = null;

function getDb() {
    if (!db) {
        if (!window.supabase) throw new Error("Supabaseライブラリを読み込めませんでした");
        db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
    }
    return db;
}

// Supabaseのエラーを例外にする
function unwrap({ data, error }) {
    if (error) throw new Error(error.message);
    return data;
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
 * 2. 指定したクラスの課題一覧を取得する
 * 戻り値: {"status": "SUCCESS", "works": [...]}
 */
async function apiGetTasks(className) {
    const works = unwrap(await getDb()
        .from("works")
        .select("id, className:class_name, subject, title, description, date:due_at, createBy:created_by, createAt:created_at")
        .eq("class_name", className)
        .order("due_at"));
    return { status: "SUCCESS", works };
}

/**
 * クラスを新規登録する（登録済みなら何もしない）
 */
async function apiCreateClass(className) {
    unwrap(await getDb()
        .from("classes")
        .upsert({ class_name: className }, { onConflict: "class_name", ignoreDuplicates: true }));
    return { status: "SUCCESS" };
}

/**
 * 3. 課題を追加する
 * @param {object} payload - { subject, title, description, date, createBy }
 */
async function apiAddTask(className, payload) {
    const work = unwrap(await getDb()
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
 * 4. 課題を削除する
 * 戻り値: boolean (削除できたら true)
 */
async function apiDeleteTask(className, id) {
    const deleted = unwrap(await getDb()
        .from("works")
        .delete()
        .eq("class_name", className)
        .eq("id", id)
        .select("id"));
    return deleted.length > 0;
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
    unwrap(await getDb().rpc("save_push_subscription", {
        p_endpoint: payload.endpoint,
        p_p256dh: payload.p256dh,
        p_auth: payload.auth,
        p_class: payload.lastClassId
    }));
    return { status: "SUCCESS" };
}

async function apiUpdateLastClass(payload) {
    unwrap(await getDb().rpc("set_push_class", {
        p_endpoint: payload.endpoint,
        p_class: payload.lastClassId
    }));
    return { status: "SUCCESS" };
}

async function apiUnsubscribePush(endpoint) {
    unwrap(await getDb().rpc("delete_push_subscription", { p_endpoint: endpoint }));
    return true;
}
