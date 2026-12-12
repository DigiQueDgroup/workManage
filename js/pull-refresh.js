// js/pull-refresh.js
// 画面の一番上から下に引っ張ると、データを更新する

const THRESHOLD = 70;   // この距離(px)以上引っ張ると更新
const MAX_PULL = 110;   // 表示上の最大距離
const DAMPING = 0.5;    // 指の動きに対する追従の割合

export function setupPullToRefresh(onRefresh) {
    const ptr = document.getElementById('ptr');
    if (!ptr) return;
    const icon = ptr.querySelector('.ms');

    let startX = 0;
    let startY = 0;
    let pull = 0;
    let tracking = false;
    let busy = false;

    const blocked = (target) =>
        target.closest('.modal, #class-selection-ui, #native-popup, input, textarea, select');

    const show = (dist) => {
        const y = Math.min(dist, MAX_PULL) - 60;
        ptr.style.transform = `translateY(${y}px)`;
        ptr.style.opacity = Math.min(dist / THRESHOLD, 1);
        if (!ptr.classList.contains('loading')) {
            icon.style.transform = `rotate(${dist * 3}deg)`;
        }
    };

    const hide = () => {
        ptr.classList.add('releasing');
        ptr.style.transform = 'translateY(-70px)';
        ptr.style.opacity = 0;
        setTimeout(() => ptr.classList.remove('releasing'), 300);
    };

    document.addEventListener('touchstart', (e) => {
        if (busy || e.touches.length !== 1 || window.scrollY > 0 || blocked(e.target)) return;
        startX = e.touches[0].clientX;
        startY = e.touches[0].clientY;
        pull = 0;
        tracking = true;
        ptr.classList.remove('releasing');
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
        if (!tracking) return;
        const dy = e.touches[0].clientY - startY;
        // 横方向の動きは画面の切り替え用なので、引っ張って更新はしない
        if (Math.abs(e.touches[0].clientX - startX) > Math.abs(dy)) {
            if (pull > 0) hide();
            pull = 0;
            tracking = false;
            return;
        }
        if (dy <= 0 || window.scrollY > 0) {
            // 上方向、またはスクロールが始まった場合は引っ張りを中止
            if (pull > 0) hide();
            pull = 0;
            tracking = dy > 0 || window.scrollY === 0 ? tracking : false;
            return;
        }
        pull = dy * DAMPING;
        if (e.cancelable) e.preventDefault();
        show(pull);
    }, { passive: false });

    const end = async () => {
        if (!tracking) return;
        tracking = false;
        if (pull < THRESHOLD) {
            if (pull > 0) hide();
            pull = 0;
            return;
        }
        busy = true;
        pull = 0;
        icon.style.transform = '';
        ptr.classList.add('releasing', 'loading');
        ptr.style.transform = 'translateY(24px)';
        ptr.style.opacity = 1;
        try {
            await onRefresh();
        } finally {
            ptr.classList.remove('loading');
            hide();
            busy = false;
        }
    };
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);
}
