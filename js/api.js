const API_URL = "https://workmanagebackend.25tomo.f5.si";

/**
 * リトライ付きfetch関数
 */
async function fetchWithRetry(url, options, retries = 3) {
    for (let i = 0; i < retries; i++) {
        try {
            const response = await fetch(url, options);
            if (response.ok) return response;
            throw new Error(`HTTP ${response.status}`);
        } catch (error) {
            if (i === retries - 1) throw error;
            const delay = Math.random() * 2000 + 1000;
            await new Promise(resolve => setTimeout(resolve, delay));
        }
    }
}

/**
 * 1. クラス一覧を取得する
 * 戻り値: {"status": "SUCCESS", "data": [...]}
 */
async function apiGetClassList() {
    const cacheBuster = `?t=${Date.now()}`;
    const res = await fetchWithRetry(`${API_URL}/classList${cacheBuster}`, {
        method: "GET",
        mode: "cors"
    });
    return await res.json();
}

/**
 * 2. 指定したクラスの課題一覧を取得する
 * 戻り値: {"status": "SUCCESS", "data": [...]}
 */
async function apiGetTasks(className) {
    const cacheBuster = `?t=${Date.now()}`;
    const url = `${API_URL}/work/${encodeURIComponent(className)}${cacheBuster}`;
    const res = await fetchWithRetry(url, {
        method: "GET",
        mode: "cors"
    });
    return await res.json();
}

/**
 * クラスを新規登録する (POST /classList)
 * @param {string} className - クラス名 (例: "1-1issR8")
 */
async function apiCreateClass(className) {
    const res = await fetchWithRetry(`${API_URL}/classList`, {
        method: "POST",
        mode: "cors",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({
            className: className
        })
    });

    if (!res.ok) {
        const errorData = await res.json().catch(() => ({}));
        throw new Error(errorData.message || `HTTP ${res.status}`);
    }

    return await res.json();
}

/**
 * 3. 課題を追加する
 * @param {string} className - クラス名 (例: "1-1issR1")
 * @param {object} payload - { subject, title, description, date, createBy }
 * 戻り値: 追加された課題データ
 */
async function apiAddTask(className, payload) {
    const url = `${API_URL}/work/${encodeURIComponent(className)}`;

    // 自分の端末の Push endpoint を取得（取得できなければ空文字）
    let pushEndpoint = "";
    try {
        if ("serviceWorker" in navigator && "PushManager" in window) {
            const reg = await navigator.serviceWorker.getRegistration();
            if (reg) {
                const sub = await reg.pushManager.getSubscription();
                if (sub) pushEndpoint = sub.endpoint;
            }
        }
    } catch (e) {
        console.warn("Push endpoint取得スキップ:", e);
    }

    const headers = {
        "Content-Type": "application/json"
    };
    if (pushEndpoint) {
        headers["X-Push-Endpoint"] = pushEndpoint;
    }

    const res = await fetchWithRetry(url, {
        method: "POST",
        mode: "cors",
        headers: headers,
        body: JSON.stringify(payload)
    });
    return await res.json();
}

/**
 * 4. 課題を削除する
 * @param {string} className - クラス名
 * @param {number|string} id - 課題のID (例: 1)
 * 戻り値: boolean (成功なら true)
 */
async function apiDeleteTask(className, id) {
    const url = `${API_URL}/work/${encodeURIComponent(className)}/${encodeURIComponent(id)}`;
    const res = await fetchWithRetry(url, {
        method: "DELETE",
        mode: "cors"
    });
    // 204 No Content のため、json() は呼ばず成功(true)を返す
    return res.ok;
}

// ==========================================
// 5. Web Push 通知用 API（Javalinと連携）
// ==========================================

/**
 * VAPID公開鍵を取得する (GET /push/vapid-public-key)
 * 戻り値: { publicKey: "..." }
 */
async function apiGetVapidPublicKey() {
    const res = await fetchWithRetry(`${API_URL}/push/vapid-public-key`, {
        method: "GET",
        mode: "cors"
    }, 1);
    return await res.json();
}

/**
 * プッシュ通知の購読情報を登録・更新する (POST /push/subscribe)
 * @param {object} payload - { endpoint, p256dh, auth, lastClassId }
 */
async function apiSubscribePush(payload) {
    const res = await fetchWithRetry(`${API_URL}/push/subscribe`, {
        method: "POST",
        mode: "cors",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
    });
    return await res.json().catch(() => ({ status: "SUCCESS" }));
}

/**
 * 最後に開いたクラスIDを更新する (POST /push/last-class)
 * @param {object} payload - { endpoint, lastClassId }
 */
async function apiUpdateLastClass(payload) {
    const res = await fetchWithRetry(`${API_URL}/push/last-class`, {
        method: "POST",
        mode: "cors",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify(payload)
    }, 2);
    return await res.json().catch(() => ({ status: "SUCCESS" }));
}

/**
 * プッシュ通知の購読を解除する (POST /push/unsubscribe)
 * @param {string} endpoint
 */
async function apiUnsubscribePush(endpoint) {
    const res = await fetchWithRetry(`${API_URL}/push/unsubscribe`, {
        method: "POST",
        mode: "cors",
        headers: {
            "Content-Type": "application/json"
        },
        body: JSON.stringify({ endpoint })
    }, 2);
    return res.ok;
}
