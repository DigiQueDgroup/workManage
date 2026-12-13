// js/storage.js

const KEY_CLASS = 'currentClass';
const KEY_TASKS_PREFIX = 'cachedTasks_';
const USER_NAME = 'userName';
const KEY_DONE_PREFIX = 'doneTasks_';
const KEY_PUSH_SYNC_INFO = 'pushSyncInfo';
const KEY_TASK_FILTER = 'taskFilter';

export function normalizeTask(task) {
    if (!task) return null;
    return {
        課題id: task.id ?? task["id "] ?? task.課題id,
        className: task.className,
        教科: task.subject ?? task.教科,
        課題名: task.title ?? task.課題名,
        詳細: task.description ?? task.詳細,
        期限: task.date ?? task.期限,
        作成日時: task.createAt ?? task.作成日時,
        追加者: task.createBy ?? task.追加者
    };
}

export function getTaskFingerprint(task) {
    const deadline = task.期限 ? new Date(task.期限).getTime() : 'no-deadline';
    return `${task.課題id}-${task.教科}-${task.課題名}-${deadline}`;
}

// ユーザー・クラス設定
export const getStoredClass = () => localStorage.getItem(KEY_CLASS) || '';
export const setStoredClass = (cls) => localStorage.setItem(KEY_CLASS, cls);
export const getStoredUser = () => localStorage.getItem(USER_NAME) || '';
export const setStoredUser = (name) => localStorage.setItem(USER_NAME, name);

// タスクキャッシュ
export function loadCachedTasks(className) {
    try {
        const raw = localStorage.getItem(KEY_TASKS_PREFIX + className);
        const tasks = raw ? JSON.parse(raw) : [];
        // 期限が過ぎて1日たった課題は、オフライン表示でも出さない
        const limit = Date.now() - 24 * 60 * 60 * 1000;
        return tasks.filter(t => !t.期限 || isNaN(new Date(t.期限)) || new Date(t.期限).getTime() >= limit);
    } catch {
        return [];
    }
}

export function saveCachedTasks(className, tasks) {
    try {
        localStorage.setItem(KEY_TASKS_PREFIX + className, JSON.stringify(tasks));
    } catch (e) {
        console.warn('キャッシュ保存失敗', e);
    }
}

// 完了タスク管理
export function getDoneTasks(className) {
    if (!className) return [];
    return JSON.parse(localStorage.getItem(KEY_DONE_PREFIX + className) || '[]');
}

export function saveDoneTasks(className, doneList) {
    localStorage.setItem(KEY_DONE_PREFIX + className, JSON.stringify(doneList));
}

// ==========================================
// Push通知の同期履歴管理
// ==========================================
export function getPushSyncInfo() {
    try {
        const raw = localStorage.getItem(KEY_PUSH_SYNC_INFO);
        return raw ? JSON.parse(raw) : null; // { className, endpoint, syncedAt }
    } catch {
        return null;
    }
}

export function savePushSyncInfo(className, endpoint) {
    try {
        localStorage.setItem(KEY_PUSH_SYNC_INFO, JSON.stringify({
            className,
            endpoint,
            syncedAt: Date.now()
        }));
    } catch (e) {
        console.warn('Push同期履歴の保存失敗', e);
    }
}

export function clearPushSyncInfo() {
    localStorage.removeItem(KEY_PUSH_SYNC_INFO);
}

// 一覧の表示フィルタ（todo:未完了 / done:完了 / all:すべて）
export function getTaskFilter() {
    const v = localStorage.getItem(KEY_TASK_FILTER);
    return ['todo', 'done', 'all'].includes(v) ? v : 'todo';
}
export function setTaskFilter(filter) {
    try { localStorage.setItem(KEY_TASK_FILTER, filter); } catch { /* 保存できなくても動作には影響しない */ }
}
