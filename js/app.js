// js/app.js
import { escapeHtml, isOnline, formatDateTime, getRemainingTime, getSchoolYearCode } from './utils.js';
import * as Storage from './storage.js';
import * as Modal from './modal.js';
import * as Push from './push.js';
import { setupPullToRefresh } from './pull-refresh.js';
import { setupPager } from './pager.js';

let currentClass = Storage.getStoredClass();
let userName = Storage.getStoredUser();
let currentTasks = [];
let existingClasses = [];
let taskFilter = Storage.getTaskFilter(); // 'todo' | 'done' | 'all'
let animateCards = true;   // 次の描画でカードを順番に登場させる
let popTaskId = null;      // 完了にした直後の課題（ポンと弾ませる）

// 未完了の一覧では、期限がこの日数より前に過ぎた課題は表示しない
const OVERDUE_HIDE_DAYS = 14;

// 表示切り替え管理用 ('list' | 'calendar')
let currentView = 'list';

// カレンダー用状態
let calDisplayDate = new Date(); // 表示対象の年月（日は常に1日にそろえる）
calDisplayDate.setDate(1);
let calSelectedDateStr = null;   // 選択中の日付 (YYYY-MM-DD)

// ==========================================
// 完了状態トグル・クリーンアップ
// ==========================================
function cleanupDoneTasks(latestTasks) {
    if (!currentClass) return;
    const doneList = Storage.getDoneTasks(currentClass);
    if (doneList.length === 0) return;

    const validFingerprints = latestTasks.map(Storage.getTaskFingerprint);
    const cleaned = doneList.filter(fp => validFingerprints.includes(fp));
    Storage.saveDoneTasks(currentClass, cleaned);
}

function toggleTaskStatus(event, taskId) {
    event.stopPropagation();
    const task = currentTasks.find(t => t.課題id == taskId);
    if (!task || !currentClass) return;

    const fp = Storage.getTaskFingerprint(task);
    let doneList = Storage.getDoneTasks(currentClass);

    doneList = doneList.includes(fp) ? doneList.filter(f => f !== fp) : [...doneList, fp];
    Storage.saveDoneTasks(currentClass, doneList);
    const nowDone = doneList.includes(fp);
    const card = event.currentTarget?.closest?.('.task-card');
    const rerender = () => {
        if (currentView === 'list') renderTasks(currentTasks);
        else renderCalendar();
    };

    // 「未完了」表示で完了にすると、カードが消える前に弾む動きを見せる
    if (nowDone && card && taskFilter === 'todo' &&
        !matchMedia('(prefers-reduced-motion: reduce)').matches) {
        card.classList.remove('enter', 'soon', 'overdue');
        card.style.animationDelay = '';
        card.classList.add('just-done', 'leaving');
        setTimeout(rerender, 520);
        return;
    }
    popTaskId = nowDone ? String(taskId) : null;
    rerender();
}

// ==========================================
// 画面描画（カード一覧）
// ==========================================
function updateHeader() {
    const headerEl = document.getElementById('header-class-name');
    if (headerEl) {
        headerEl.innerHTML = `${escapeHtml(currentClass || '未設定')}<br>課題リスト`;
    }
    updateSettings();
}

// 課題を、今のフィルタで絞り込む
function matchesFilter(task, doneList, filter) {
    const isDone = doneList.includes(Storage.getTaskFingerprint(task));
    if (filter === 'done') return isDone;
    if (filter === 'all') return true;
    if (isDone) return false;
    if (!task.期限) return true;
    const overdueMs = Date.now() - new Date(task.期限).getTime();
    return !(overdueMs > OVERDUE_HIDE_DAYS * 24 * 60 * 60 * 1000);
}

function updateFilterBar(validTasks, doneList) {
    document.querySelectorAll('.filter-chip').forEach(chip => {
        const f = chip.dataset.filter;
        const active = f === taskFilter;
        chip.classList.toggle('active', active);
        chip.setAttribute('aria-pressed', String(active));
        chip.querySelector('.chip-count').textContent =
            validTasks.filter(t => matchesFilter(t, doneList, f)).length;
    });
}

function setTaskFilter(filter) {
    taskFilter = filter;
    animateCards = true;
    Storage.setTaskFilter(filter);
    renderTasks(currentTasks);
}

function renderTasks(tasks) {
    const container = document.getElementById('task-list');
    const emptyMsg = document.getElementById('empty-msg');
    container.innerHTML = '';
    emptyMsg.style.display = 'none';
    const doneList = Storage.getDoneTasks(currentClass);
    
    const validTasks = tasks.filter(task => task && (task.課題id || task.教科 || task.課題名));
    updateFilterBar(validTasks, doneList);
    if (validTasks.length === 0) {
        const statusMsg = document.getElementById('status-msg');
        if (statusMsg) {
            statusMsg.style.display = 'block';
            statusMsg.innerText = '現在、課題はありません。';
        }
        return;
    }

    const shown = validTasks.filter(task => matchesFilter(task, doneList, taskFilter));
    if (shown.length === 0) {
        emptyMsg.innerText = {
            todo: '未完了の課題はありません。',
            done: '完了した課題はありません。',
            all: '現在、課題はありません。'
        }[taskFilter];
        emptyMsg.style.display = 'block';
        return;
    }

    const animate = animateCards && !matchMedia('(prefers-reduced-motion: reduce)').matches;
    animateCards = false;
    const pop = popTaskId;
    popTaskId = null;

    shown.forEach((task, i) => {
        const isDone = doneList.includes(Storage.getTaskFingerprint(task));
        const remaining = getRemainingTime(task.期限);
    
        const card = document.createElement('div');
        card.className = 'task-card';
        if (!isDone && remaining.isUrgent) {
            card.classList.add(remaining.text === '期限切れ' ? 'overdue' : 'soon');
        }
        if (isDone) card.classList.add('done');
        if (animate) {
            card.classList.add('enter');
            card.style.animationDelay = Math.min(i, 8) * 60 + 'ms';
        }
        if (pop !== null && String(task.課題id) === pop) card.classList.add('just-done');
        card.onclick = () => openDetailModal(task.課題id);

        card.innerHTML = `
            <button type="button" class="status-toggle-btn ${isDone ? 'is-done' : ''}" aria-pressed="${isDone}"
                    onclick="toggleTaskStatus(event, '${escapeHtml(task.課題id)}')">
                ${isDone ? '完了' : '未完了'}
            </button>
            <div class="subject">${escapeHtml(task.教科 || "不明")}</div>
            <div class="title" role="button" tabindex="0"
                 aria-label="${escapeHtml(task.教科 || '不明')} ${escapeHtml(task.課題名 || '無題の課題')} の詳細を開く">${escapeHtml(task.課題名 || "無題の課題")}</div>
            <div class="detail-badge">${escapeHtml(task.詳細 || "==詳細なし==")}</div>
            <div class="task-footer">
                <div class="time-left ${remaining.isUrgent ? 'urgent' : ''}">${escapeHtml(remaining.text)}</div>
                <div class="deadline">${escapeHtml(formatDateTime(task.期限))}</div>
            </div>
        `;
        // キーボード（Enter / Space）でも詳細を開けるようにする
        card.querySelector('.title').addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                openDetailModal(task.課題id);
            }
        });
        container.appendChild(card);
    });
}

// ==========================================
// カレンダー描画（app.js 内蔵・外部通信不要）
// ==========================================
function renderCalendar() {
    const container = document.getElementById('calendar-view');
    if (!container) return;
    container.innerHTML = '';

    const year = calDisplayDate.getFullYear();
    const month = calDisplayDate.getMonth();

    // 日付 (YYYY-MM-DD) ごとに課題をグループ化
    const taskMap = {};
    currentTasks.forEach(task => {
        if (!task.期限) return;
        const dateKey = task.期限.substring(0, 10);
        if (!taskMap[dateKey]) taskMap[dateKey] = [];
        taskMap[dateKey].push(task);
    });

    const card = document.createElement('div');
    card.className = 'calendar-card';

    // ヘッダー
    const header = document.createElement('div');
    header.className = 'calendar-header';
    header.innerHTML = `
        <button id="cal-prev" type="button" aria-label="前の月">&lt;</button>
        <h3>${year}年 ${month + 1}月</h3>
        <button id="cal-next" type="button" aria-label="次の月">&gt;</button>
    `;
    card.appendChild(header);

    // グリッド
    const grid = document.createElement('div');
    grid.className = 'calendar-grid';

    // 曜日
    const days = ['日', '月', '火', '水', '木', '金', '土'];
    days.forEach((d, idx) => {
        const dEl = document.createElement('div');
        dEl.className = 'calendar-day-header';
        if (idx === 0) dEl.style.color = '#ff6b6b';
        if (idx === 6) dEl.style.color = '#4dadf7';
        dEl.innerText = d;
        grid.appendChild(dEl);
    });

    const firstDay = new Date(year, month, 1).getDay();
    const lastDate = new Date(year, month + 1, 0).getDate();
    const doneList = Storage.getDoneTasks(currentClass);
    const nowMs = Date.now();
    const today = new Date();
    const todayStr = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;

    // 先頭空白
    for (let i = 0; i < firstDay; i++) {
        const empty = document.createElement('div');
        empty.className = 'calendar-day empty';
        grid.appendChild(empty);
    }

    // 日付
    for (let date = 1; date <= lastDate; date++) {
        const dateStr = `${year}-${String(month + 1).padStart(2, '0')}-${String(date).padStart(2, '0')}`;
        const dayTasks = taskMap[dateStr] || [];

        const dayEl = document.createElement('div');
        dayEl.className = 'calendar-day';
        if (dateStr === todayStr) dayEl.classList.add('today');
        if (dateStr === calSelectedDateStr) dayEl.classList.add('selected');

        // 点の色：期限切れの未完了があれば赤、全部完了なら緑、それ以外は黄色
        let dotClass = '';
        if (dayTasks.length > 0) {
            const pending = dayTasks.filter(t => !doneList.includes(Storage.getTaskFingerprint(t)));
            if (pending.length === 0) dotClass = 'done';
            else if (pending.some(t => new Date(t.期限).getTime() < nowMs)) dotClass = 'overdue';
        }
        dayEl.innerHTML = `
            <span>${date}</span>
            ${dayTasks.length > 0 ? `<div class="task-dot ${dotClass}"></div>` : ''}
        `;
        dayEl.setAttribute('role', 'button');
        dayEl.tabIndex = 0;
        dayEl.setAttribute('aria-label', `${month + 1}月${date}日${dayTasks.length > 0 ? ` 課題${dayTasks.length}件` : ''}`);
        const toggleDay = () => {
            calSelectedDateStr = (calSelectedDateStr === dateStr) ? null : dateStr;
            renderCalendar();
            // 描画し直しても、キーボードの位置を同じ日に戻す
            const again = [...document.querySelectorAll('#calendar-view .calendar-day')]
                .find(el => el.getAttribute('aria-label')?.startsWith(`${month + 1}月${date}日`));
            if (again && document.activeElement === document.body) again.focus({ preventScroll: true });
        };
        dayEl.onclick = toggleDay;
        dayEl.addEventListener('keydown', (e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleDay(); }
        });
        grid.appendChild(dayEl);
    }
    card.appendChild(grid);

    // 選択された日のタスク一覧
    if (calSelectedDateStr) {
        const dayTasks = taskMap[calSelectedDateStr] || [];
        const taskListArea = document.createElement('div');
        taskListArea.className = 'selected-day-tasks';
        taskListArea.innerHTML = `<h4>📅 ${calSelectedDateStr} 締切の課題 (${dayTasks.length}件)</h4>`;

        if (dayTasks.length === 0) {
            taskListArea.innerHTML += `<p style="font-size: 0.85rem; color: #ccc;">この日が期限の課題はありません</p>`;
        } else {
            dayTasks.forEach(task => {
                const item = document.createElement('div');
                item.className = 'calendar-task-item';
                item.innerHTML = `
                    <span><strong>[${escapeHtml(task.教科)}]</strong> ${escapeHtml(task.課題名)}</span>
                    <small style="color: #f6c343;">${task.期限.includes('T') ? task.期限.substring(11, 16) : ''}</small>
                `;
                item.onclick = () => openDetailModal(task.課題id);
                item.tabIndex = 0;
                item.setAttribute('role', 'button');
                item.addEventListener('keydown', (e) => {
                    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetailModal(task.課題id); }
                });
                taskListArea.appendChild(item);
            });
        }
        card.appendChild(taskListArea);
    }

    container.appendChild(card);

    // 前月・翌月ボタン
    card.querySelector('#cal-prev').onclick = () => {
        calDisplayDate = new Date(calDisplayDate.getFullYear(), calDisplayDate.getMonth() - 1, 1);
        renderCalendar();
    };
    card.querySelector('#cal-next').onclick = () => {
        calDisplayDate = new Date(calDisplayDate.getFullYear(), calDisplayDate.getMonth() + 1, 1);
        renderCalendar();
    };
}

// ==========================================
// 表示切り替え処理（直接描画）
// ==========================================
const VIEW_MODES = ['list', 'calendar', 'settings'];
let pager = null;

// 下部メニューの選択状態を合わせる（光る板の動きは pager.js が担当）
function setNav(mode) {
    const navKey = mode === 'list' ? 'home' : mode;
    document.body.dataset.view = mode;
    const nav = document.getElementById('bottom-nav');
    nav.dataset.active = navKey;
    nav.querySelectorAll('.nav-item').forEach(btn => {
        btn.classList.toggle('active', btn.dataset.view === navKey);
    });
}

function renderView(mode) {
    if (mode === 'list') {
        renderTasks(currentTasks);
    } else if (mode === 'calendar') {
        renderCalendar();
    } else {
        updateSettings();
    }
}

// メニューのタップで切り替える
function switchView(mode) {
    currentView = mode;
    setNav(mode);
    if (mode === 'list') animateCards = true;
    renderView(mode);
    window.scrollTo({ top: 0 });
    pager.goTo(VIEW_MODES.indexOf(mode));
}

// スワイプなどで画面の切り替えが終わった時
function onPagerSettle(index) {
    const mode = VIEW_MODES[index];
    currentView = mode;
    setNav(mode);
}

// 設定画面の表示内容を更新する
function updateSettings() {
    document.getElementById('settings-class').textContent = currentClass || '未設定';
    document.getElementById('settings-user').textContent = userName || '未設定';
}

function openUsernameSettings() {
    document.getElementById('username-init-modal').style.display = 'flex';
}

// ==========================================
// APIデータ連携
// ==========================================
async function loadTasks() {
    if (!currentClass) {
        await showClassSelection(false);
        return;
    }
    const statusMsg = document.getElementById('status-msg');
    const container = document.getElementById('task-list');
    container.innerHTML = '';
    statusMsg.style.display = 'block';

    const online = await isOnline();
    const cachedTasks = Storage.loadCachedTasks(currentClass);
    if (cachedTasks.length > 0) {
        currentTasks = cachedTasks;
        if (currentView === 'list') {
            renderTasks(currentTasks);
        } else {
            renderCalendar();
        }
        statusMsg.innerText = online ? '最新データを取得しています...' : 'オフライン中：前回のデータを表示しています';
    } else if (!online) {
        statusMsg.innerText = 'オフライン中です。前回のデータがありません。';
        return;
    }

    if (!online) return;
    statusMsg.innerText = 'チョークで書き込み中...';

    try {
        const result = await apiGetTasks(currentClass);
        if (result.status === 'SUCCESS') {
            const rawTasks = result?.works || result?.data?.works || result?.work || result?.tasks || [];
            currentTasks = rawTasks.map(Storage.normalizeTask).filter(Boolean);

            Storage.saveCachedTasks(currentClass, currentTasks);
            cleanupDoneTasks(currentTasks);
            
            if (currentTasks.length === 0) {
                statusMsg.innerText = '現在、課題はありません。';
                container.innerHTML = '';
            } else {
                statusMsg.style.display = 'none';
                if (currentView === 'list') {
                    renderTasks(currentTasks);
                } else {
                    renderCalendar();
                }
            }
        } else {
            statusMsg.innerText = 'データエラー: ' + result.status;
        }
    } catch (error) {
        if (cachedTasks.length > 0) {
            statusMsg.innerHTML = `データ取得に失敗しました。前回のキャッシュを表示します。<br><small>${escapeHtml(error.message)}</small>`;
            if (currentView === 'list') renderTasks(cachedTasks);
            else renderCalendar();
        } else {
            statusMsg.innerHTML = `取得に失敗しました。<br><small>${escapeHtml(error.message)}</small>`;
        }
    }
}

// ==========================================
// 初期化
// ==========================================
async function init() {
    Push.updatePushButtonUI();

    if (!userName) {
        showClassSelection(false);
        document.getElementById('username-init-modal').style.display = 'flex'; 
        return;
    }

    if (!currentClass) {
        showClassSelection(false);
    } else {
        updateHeader();
        Push.syncLastClass(currentClass);
        currentTasks = Storage.loadCachedTasks(currentClass);
        if (currentTasks.length > 0) {
            renderTasks(currentTasks);
            const statusMsg = document.getElementById('status-msg');
            statusMsg.style.display = 'block';
            const online = await isOnline();
            statusMsg.innerText = online ? '最新データを取得しています...' : 'オフライン中：前回のデータを表示しています';
        }
        loadTasks();
    }
}

// ==========================================
// クラス選択・作成
// ==========================================
async function fetchClassListOnly() {
    try {
        const res = await apiGetClassList();
        const list = res?.classes || res?.data?.classes || res?.data || [];
        existingClasses = list.map(item => typeof item === 'object' && item !== null ? (item.className || item.id) : item);
        return existingClasses;
    } catch (e) {
        console.error("クラスリスト取得失敗", e);
        return existingClasses;
    }
}

function updateClassSelectionButtons() {
    const btnContainer = document.getElementById('class-list-buttons');
    btnContainer.innerHTML = '';
    if (existingClasses.length > 0) {
        existingClasses.forEach(cls => {
            const clsStr = String(cls).trim();
            if (!clsStr) return;
            const btn = document.createElement('button');
            btn.className = 'class-btn';
            btn.innerText = clsStr;
            btn.onclick = () => selectClass(clsStr);
            btnContainer.appendChild(btn);
        });
    } else {
        btnContainer.innerHTML = '<p>既存のクラスはありません</p>';
    }
}

async function showClassSelection(canCancel = true) {
    const ui = document.getElementById('class-selection-ui');
    const loading = document.getElementById('loading-ui');
    const container = document.getElementById('class-selection-container');
    const cancelBtn = document.getElementById('close-selection-btn');

    ui.style.display = 'flex';
    loading.style.display = 'flex';
    container.style.display = 'none';
    cancelBtn.style.display = canCancel ? 'inline-block' : 'none';

    const online = await isOnline();
    if (!online) {
        document.getElementById('class-list-buttons').innerHTML = '<div style="color: #ff6b6b; padding: 20px;">オフラインのためクラス変更できません。</div>';
        loading.style.display = 'none';
        container.style.display = 'block';
        Modal.showNativePopup('オフライン中はクラス変更できません。');
        return;
    }

    if (existingClasses.length > 0) updateClassSelectionButtons();

    fetchClassListOnly()
        .then(() => updateClassSelectionButtons())
        .finally(() => {
            loading.style.display = 'none';
            container.style.display = 'block';
        });
}

function selectClass(cls) {
    if (!cls) return;
    currentClass = cls;
    Storage.setStoredClass(currentClass);
    document.getElementById('class-selection-ui').style.display = 'none';
    updateHeader();
    loadTasks();
    Push.syncLastClass(currentClass, true);
}

async function createNewClass() {
    const online = await isOnline();
    if (!online) {
        Modal.showNativePopup('オフライン中は新規クラスを作成できません。');
        return;
    }
    const grade = document.getElementById('new-class-grade').value;
    const clsNum = document.getElementById('new-class-class').value;
    const school = document.getElementById('new-class-school').value;
    const normalized = `${grade}-${clsNum}${school}${getSchoolYearCode()}`;

    try {
        const isExisting = existingClasses.some(cls => String(cls).trim().toLowerCase() === normalized.toLowerCase());
        if (isExisting) {
            Modal.showNativePopup(`既存のクラス「${normalized}」が見つかりました。接続します。`);
        } else {
            await apiCreateClass(normalized);
            Modal.showNativePopup(`新規クラス「${normalized}」を作成しました。`);
        }
        selectClass(normalized);
    } catch (e) {
        Modal.showNativePopup("クラス登録エラー: " + e.message);
    }
}

// ==========================================
// 詳細・追加・削除操作
// ==========================================
function openDetailModal(id) {
    if (Modal.isModalClosing()) return;
    const task = currentTasks.find(t => t.課題id === id);
    if (!task) return;

    document.getElementById('detail-subject').innerText = task.教科 || "不明";
    document.getElementById('detail-title').innerText = task.課題名 || "無題の課題";
    document.getElementById('detail-desc').innerText = task.詳細 || "詳細なし";
    document.getElementById('detail-deadline').innerText = "期限: " + formatDateTime(task.期限);
    document.getElementById('detail-delete-btn').onclick = () => confirmDelete(id);
    document.getElementById('detail-modal').style.display = 'flex';
    document.querySelector('#detail-modal .close-btn').focus();
}

async function openAddModal() {
    if (Modal.isModalClosing()) return;
    const online = await isOnline();
    if (!online) {
        Modal.showNativePopup('オフライン中は課題の追加ができません。');
        return;
    }
    if (!currentClass) {
        Modal.showNativePopup('先にクラスを設定してください。');
        showClassSelection(true);
        return;
    }
    document.getElementById('add-subject').value = '';
    document.getElementById('add-title').value = '';
    document.getElementById('add-detail').value = '';
    document.getElementById('add-deadline').value = '';
    document.getElementById('add-modal').style.display = 'flex';
    document.getElementById('add-subject').focus();
}

async function submitTask() {
    const subject = document.getElementById('add-subject').value.trim();
    const title = document.getElementById('add-title').value.trim();
    const detail = document.getElementById('add-detail').value.trim();
    const deadlineRaw = document.getElementById('add-deadline').value;

    const online = await isOnline();
    if (!online) {
        Modal.showNativePopup('オフライン中は課題の追加ができません。');
        return;
    }
    if (!subject || !title || !deadlineRaw) {
        Modal.showNativePopup('科目名、課題名、期限は必須です。');
        return;
    }
    if (!userName) {
        Modal.showNativePopup('ユーザー情報が消えています。再設定してください。');
        init();
        return;
    }

    try {
        Modal.closeModals();
        const statusMsg = document.getElementById('status-msg');
        statusMsg.style.display = 'block';
        statusMsg.innerText = "追加処理中...";

        await apiAddTask(currentClass, {
            subject, title, description: detail, date: deadlineRaw, createBy: userName
        });
        loadTasks();
    } catch (e) {
        Modal.showNativePopup(e.message);
        document.getElementById('status-msg').style.display = 'none';
    }
}

async function confirmDelete(id) {
    const online = await isOnline();
    if (!online) {
        Modal.showNativePopup('オフライン中は課題の削除ができません。');
        return;
    }
    Modal.showNativePopup('本当にこの課題を削除しますか？', {
        type: 'confirm',
        confirmText: '削除する',
        cancelText: 'キャンセル',
        onConfirm: async () => {
            Modal.closeModals();
            try {
                const statusMsg = document.getElementById('status-msg');
                statusMsg.style.display = 'block';
                statusMsg.innerText = '削除処理中...';
                const ok = await apiDeleteTask(currentClass, id);
                if (ok) {
                    loadTasks();
                } else {
                    Modal.showNativePopup('削除できませんでした。課題は、投稿した端末からのみ削除できます。');
                    statusMsg.style.display = 'none';
                }
            } catch (e) {
                Modal.showNativePopup(e.message);
                document.getElementById('status-msg').style.display = 'none';
            }
        }
    });
}

function submitInitialUsername() {
    const grade = document.getElementById('init-grade').value;
    const cls = document.getElementById('init-class').value;
    const attendanceNo = document.getElementById('init-attendance').value;
    const school = document.getElementById('init-school').value;

    userName = grade + cls + attendanceNo + school;
    Storage.setStoredUser(userName);
    document.getElementById('username-init-modal').style.display = 'none';
    init();
}

async function refreshTasks() {
    const icon = document.querySelector('.refresh-icon');
    if (icon) icon.classList.add('spinning');
    try {
        await loadTasks();
    } finally {
        setTimeout(() => { if (icon) icon.classList.remove('spinning'); }, 500);
    }
}

// ==========================================
// HTML の onclick 属性から呼べるよう window に登録
// ==========================================
window.promptClassChange = () => showClassSelection(true);
window.closeClassSelection = () => document.getElementById('class-selection-ui').style.display = 'none';
window.createNewClass = createNewClass;
window.submitInitialUsername = submitInitialUsername;
window.openAddModal = openAddModal;
window.closeModals = Modal.closeModals;
window.submitTask = submitTask;
window.refreshTasks = refreshTasks;
window.toggleTaskStatus = toggleTaskStatus;
window.setTaskFilter = setTaskFilter;
window.switchView = switchView;
window.openUsernameSettings = openUsernameSettings;
window.togglePushNotification = () => Push.togglePushNotification(currentClass);

// リスナー登録
window.addEventListener('click', (event) => {
    const detailModal = document.getElementById('detail-modal');
    const addModal = document.getElementById('add-modal');
    if (event.target === detailModal || event.target === addModal) {
        Modal.closeModals();
    }
});

// Esc キーでモーダルを閉じる
window.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') Modal.closeModals();
});

window.addEventListener('DOMContentLoaded', () => {
    document.body.dataset.view = 'list';
    pager = setupPager({
        onPrepare: (index) => renderView(VIEW_MODES[index]),
        onSettle: onPagerSettle
    });
    setupPullToRefresh(refreshTasks);
    init();
});
