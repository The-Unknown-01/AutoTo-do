/* ============================================================
   迷你悬浮窗:展示 24h 内即将截止 + 已逾期的事项
   每 30 秒自动刷新
   ============================================================ */

"use strict";

const HOUR = 3600 * 1000;
const els = {
  time: document.getElementById("miniTime"),
  mActive: document.getElementById("mActive"),
  mSoon: document.getElementById("mSoon"),
  mOverdue: document.getElementById("mOverdue"),
  list: document.getElementById("miniList"),
  empty: document.getElementById("miniEmpty"),
  close: document.getElementById("miniClose"),
};

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function fmtDuration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "不到 1 分钟";
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时 ${m % 60} 分`;
  return `${Math.floor(h / 24)} 天 ${h % 24} 小时`;
}

function fmtDue(dueStr) {
  const d = new Date(dueStr);
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

async function refresh() {
  let stats;
  try {
    const res = await fetch("/api/stats");
    const body = await res.json();
    if (!res.ok || !body.ok) throw new Error(body.error || "加载失败");
    stats = body.data;
  } catch (err) {
    els.list.innerHTML = `<li class="mini-item"><span class="mini-item-meta">⚠️ ${esc(err.message)}</span></li>`;
    return;
  }

  els.time.textContent = new Date().toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  els.mActive.textContent = stats.active;
  els.mSoon.textContent = stats.due_soon.length;
  els.mOverdue.textContent = stats.overdue;

  const now = Date.now();
  const items = stats.due_soon.map((t) => ({ t, kind: "soon" }));
  // 已逾期事项也需要展示(展示最近 5 个)
  const overdue = [];
  try {
    const res = await fetch("/api/todos?filter=active");
    const body = await res.json();
    if (body.ok) {
      body.data
        .filter((t) => t.due_at && new Date(t.due_at).getTime() < now)
        .slice(0, 5)
        .forEach((t) => overdue.push({ t, kind: "overdue" }));
    }
  } catch (_) { /* 忽略次要请求失败 */ }
  const all = [...items, ...overdue];

  els.empty.classList.toggle("hidden", all.length > 0);
  els.list.innerHTML = all
    .map(({ t, kind }, i) => {
      const diff = new Date(t.due_at).getTime() - now;
      const remain = kind === "overdue"
        ? `已逾期 ${fmtDuration(-diff)}`
        : `还有 ${fmtDuration(diff)}`;
      return `
        <li class="mini-item glass ${kind}" style="--i:${i}">
          <span class="mini-item-title">${esc(t.title)}</span>
          <span class="mini-item-meta">⏰ ${esc(fmtDue(t.due_at))} · ${remain}</span>
        </li>`;
    })
    .join("");
}

// 主题跟随主页面(读 localStorage 中的 lg-theme)
(function initTheme() {
  const saved = localStorage.getItem("lg-theme");
  if (saved === "dark") document.body.classList.add("dark-mode");
  else if (saved === "light") document.body.classList.remove("dark-mode");
  else if (window.matchMedia("(prefers-color-scheme: dark)").matches) document.body.classList.add("dark-mode");
})();

els.close.addEventListener("click", () => window.close());
setInterval(refresh, 30 * 1000);
refresh();
