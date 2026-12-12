// js/pager.js
// ホーム / カレンダー / 設定 を横に並べて、指の動きに合わせてスライドさせる

const COUNT = 3;              // 画面は 0:ホーム 1:カレンダー 2:設定（端はつながっていて、輪になっている）
const EDGE = 24;              // 画面の左端(px)は、ブラウザの「戻る」操作のため使わない
const FLICK_SPEED = 0.35;     // この速さ(px/ms)以上で払うと、距離が短くても切り替える
const FLICK_DISTANCE = 0.25;  // 画面幅のこの割合以上動かすと切り替える

export function setupPager({ onPrepare, onSettle }) {
    const pager = document.getElementById('pager');
    const panes = [...pager.querySelectorAll('.pane')];
    const indicator = document.querySelector('.nav-indicator');
    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let index = 0;     // 表示が確定している画面
    let anchor = 0;    // 高さの基準にする画面
    let pos = 0;       // 今の位置（途中は小数）
    let animTarget = 0;
    let raf = 0;
    let drag = null;

    const wrap = (n) => ((n % COUNT) + COUNT) % COUNT;

    // 下部メニューは「追加」ボタンが間に入るので、列の位置に変換する
    // （設定とホームの間は、光る板が右端から出て、左端から入ってくる）
    const navColumn = (p) => {
        const n = wrap(p);
        if (n <= 1) return n;
        if (n <= 2) return 1 + (n - 1) * 2;
        const t = n - 2;
        return t < 0.5 ? 3 + t * 2 : -1 + (t - 0.5) * 2;
    };

    function setPos(p) {
        pos = p;
        panes.forEach((pane, i) => {
            // 輪になっているので、一番近い側の位置にする（-1.5 〜 1.5）
            const offset = wrap(i - p + 1.5) - 1.5;
            const show = i === anchor || Math.abs(offset) < 1;
            pane.style.display = show ? 'block' : 'none';
            pane.style.transform = offset === 0 ? '' : `translate3d(${offset * 100}%, 0, 0)`;
            pane.classList.toggle('anchor', i === anchor);
        });
        if (indicator) indicator.style.transform = `translateX(${navColumn(p) * 100}%)`;
    }

    function finish(target) {
        raf = 0;
        const next = wrap(target);
        const changed = next !== index;
        index = next;
        anchor = next;
        setPos(next);
        if (changed) onSettle(next);
    }

    function animateTo(target) {
        cancelAnimationFrame(raf);
        animTarget = target;
        const from = pos;
        const distance = Math.abs(target - from);
        if (distance < 0.001 || reduceMotion) {
            finish(target);
            return;
        }
        const duration = Math.min(480, 240 + distance * 120);
        const t0 = performance.now();
        const step = (now) => {
            const t = Math.min((now - t0) / duration, 1);
            const eased = 1 - Math.pow(1 - t, 3);
            setPos(from + (target - from) * eased);
            if (t < 1) {
                raf = requestAnimationFrame(step);
            } else {
                finish(target);
            }
        };
        raf = requestAnimationFrame(step);
    }

    const blocked = (target) =>
        target.closest('.modal, #class-selection-ui, #native-popup, #bottom-nav, input, textarea, select');

    document.addEventListener('touchstart', (e) => {
        if (e.touches.length !== 1 || blocked(e.target)) return;
        const t = e.touches[0];
        if (t.clientX < EDGE) return;
        const resume = raf !== 0; // 動いている途中で触れたら、そこから指に追従させる
        cancelAnimationFrame(raf);
        raf = 0;
        drag = { x: t.clientX, y: t.clientY, lock: null, startPos: pos, resume, v: 0, lastX: t.clientX, lastT: e.timeStamp };
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
        if (!drag) return;
        const t = e.touches[0];
        const dx = t.clientX - drag.x;
        const dy = t.clientY - drag.y;

        if (!drag.lock) {
            if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
            drag.lock = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
            if (drag.lock === 'y') {
                if (drag.resume) animateTo(animTarget);
                drag = null;
                return;
            }
            // 隣の画面の中身を用意してから動かす
            const base = Math.round(drag.startPos);
            [base - 1, base + 1].forEach((i) => onPrepare(wrap(i)));
            if (window.scrollY > 0) window.scrollTo(0, 0);
        }

        const width = pager.clientWidth || window.innerWidth;
        setPos(drag.startPos - dx / width);

        const dt = e.timeStamp - drag.lastT;
        if (dt > 0) drag.v = (t.clientX - drag.lastX) / dt;
        drag.lastX = t.clientX;
        drag.lastT = e.timeStamp;
    }, { passive: true });

    const end = () => {
        if (!drag) return;
        const d = drag;
        drag = null;
        if (d.lock !== 'x') {
            if (d.resume) animateTo(animTarget);
            return;
        }
        const base = Math.round(d.startPos);
        const moved = pos - d.startPos;
        let target = base;
        if (Math.abs(d.v) > FLICK_SPEED) {
            target = base + (d.v < 0 ? 1 : -1);
        } else if (Math.abs(moved) > FLICK_DISTANCE) {
            target = base + (moved > 0 ? 1 : -1);
        }
        animateTo(target);
    };
    document.addEventListener('touchend', end);
    document.addEventListener('touchcancel', end);

    window.addEventListener('resize', () => { if (!raf && !drag) setPos(index); });

    setPos(0);

    return {
        // メニューのタップで、指定の画面まで滑らせる
        goTo(target) {
            onPrepare(target);
            animateTo(target);
        }
    };
}
