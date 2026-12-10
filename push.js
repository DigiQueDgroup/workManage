// js/push.js
import * as Storage from './storage.js';
import * as Modal from './modal.js';
import { isOnline } from './utils.js';

// バックエンド（Javalin）に /push/* エンドポイントを作ったら true に切り替えてください
const PUSH_BACKEND_READY = false;

// フロント単体テスト用のVAPID公開鍵（npx web-push generate-vapid-keys 等で作った公開鍵を入れる）
// PUSH_BACKEND_READY = true の時はサーバー(apiGetVapidPublicKey)から取得した鍵を優先します
const FALLBACK_VAPID_PUBLIC_KEY = '';

function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = window.atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; ++i) {
        outputArray[i] = rawData.charCodeAt(i);
    }
    return outputArray;
}

function isIosSafariWithoutPwa() {
    const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
    return isIos && !isStandalone;
}

async function resolveVapidPublicKey() {
    if (PUSH_BACKEND_READY && typeof apiGetVapidPublicKey === 'function') {
        const res = await apiGetVapidPublicKey();
        if (res && res.publicKey) return res.publicKey;
    }
    return FALLBACK_VAPID_PUBLIC_KEY;
}

// 通知ボタンのUIを現在の購読状態に合わせる
export async function updatePushButtonUI() {
    const btn = document.getElementById('push-toggle-btn');
    if (!btn) return;

    if (!('serviceWorker' in navigator) || !('PushManager' in window)) {
        btn.innerText = isIosSafariWithoutPwa() ? '🔕 通知(要ホーム追加)' : '🔕 通知非対応';
        btn.classList.remove('active');
        return;
    }

    try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (sub) {
            btn.innerText = '🔔 通知ON';
            btn.classList.add('active');
        } else {
            btn.innerText = '🔕 通知OFF';
            btn.classList.remove('active');
        }
    } catch (e) {
        console.error('Push状態確認エラー:', e);
    }
}

// 通知ON/OFFボタンが押された時の処理
export async function togglePushNotification(currentClass) {
    if (isIosSafariWithoutPwa()) {
        Modal.showNativePopup(
            'iPhone/iPadで通知を使うには、画面の共有ボタン（□↑）から「ホーム画面に追加」をして、追加されたアイコンから開いてください。'
        );
        return;
    }

    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
        Modal.showNativePopup('このブラウザ・端末ではプッシュ通知を利用できません。');
        return;
    }

    if (Notification.permission === 'denied') {
        Modal.showNativePopup('通知がブロックされています。ブラウザや端末の設定から通知を許可してください。');
        return;
    }

    const reg = await navigator.serviceWorker.ready;
    const existingSub = await reg.pushManager.getSubscription();

    // すでに通知ONの場合 → 解除確認
    if (existingSub) {
        Modal.showNativePopup('この端末のプッシュ通知をオフにしますか？', {
            type: 'confirm',
            confirmText: 'オフにする',
            cancelText: 'キャンセル',
            onConfirm: async () => {
                Modal.closeModals();
                try {
                    const endpoint = existingSub.endpoint;
                    await existingSub.unsubscribe();
                    Storage.clearPushSyncInfo();

                    if (PUSH_BACKEND_READY && typeof apiUnsubscribePush === 'function') {
                        await apiUnsubscribePush(endpoint).catch(err => console.warn('解除API送信失敗:', err));
                    } else {
                        console.log('【テスト確認用】解除対象endpoint:', endpoint);
                    }

                    await updatePushButtonUI();
                    Modal.showNativePopup('通知をオフにしました。');
                } catch (e) {
                    Modal.showNativePopup('通知の解除に失敗しました: ' + e.message);
                }
            }
        });
        return;
    }

    // 通知OFFの場合 → 許可を求めて購読登録
    if (!currentClass) {
        Modal.showNativePopup('先にクラスを選択してください。');
        return;
    }

    if (!(await isOnline())) {
        Modal.showNativePopup('オフライン中は通知の設定ができません。');
        return;
    }

    try {
        const vapidKey = await resolveVapidPublicKey();
        if (!vapidKey) {
            Modal.showNativePopup('VAPID公開鍵が未設定です。push.js の FALLBACK_VAPID_PUBLIC_KEY を設定してください。');
            return;
        }

        const permission = await Notification.requestPermission();
        if (permission !== 'granted') {
            Modal.showNativePopup('通知が許可されませんでした。');
            return;
        }

        const sub = await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: urlBase64ToUint8Array(vapidKey)
        });

        const subJson = sub.toJSON();
        const payload = {
            endpoint: subJson.endpoint,
            p256dh: subJson.keys.p256dh,
            auth: subJson.keys.auth,
            lastClassId: String(currentClass)
        };

        if (PUSH_BACKEND_READY && typeof apiSubscribePush === 'function') {
            await apiSubscribePush(payload);
        } else {
            console.log('【テスト確認用】/push/subscribe 送信予定データ:', payload);
        }

        Storage.savePushSyncInfo(currentClass, subJson.endpoint);
        await updatePushButtonUI();
        Modal.showNativePopup(`「${currentClass}」の通知をオンにしました！`);
    } catch (e) {
        Modal.showNativePopup('通知の設定に失敗しました: ' + e.message);
    }
}

// クラス変更時・起動時にサーバーと「最後に開いたクラス」を同期する
export async function syncLastClass(currentClass, force = false) {
    if (!currentClass) return;
    if (!('serviceWorker' in navigator) || !('PushManager' in window)) return;
    if (!(await isOnline())) return;

    try {
        const reg = await navigator.serviceWorker.ready;
        const sub = await reg.pushManager.getSubscription();
        if (!sub) return; // 通知OFFの端末は同期しない

        // 同じクラス＆同じendpointで直近1時間以内に同期済みなら通信を省く（updated_at更新のため1時間超えたら再同期）
        const prev = Storage.getPushSyncInfo();
        const ONE_HOUR = 60 * 60 * 1000;
        if (!force && prev && prev.className === currentClass && prev.endpoint === sub.endpoint) {
            if (Date.now() - prev.syncedAt < ONE_HOUR) return;
        }

        const payload = {
            endpoint: sub.endpoint,
            lastClassId: String(currentClass)
        };

        if (PUSH_BACKEND_READY && typeof apiUpdateLastClass === 'function') {
            await apiUpdateLastClass(payload);
        } else {
            console.log('【テスト確認用】/push/last-class 送信予定データ:', payload);
        }

        Storage.savePushSyncInfo(currentClass, sub.endpoint);
    } catch (e) {
        console.warn('syncLastClass error:', e);
    }
}
