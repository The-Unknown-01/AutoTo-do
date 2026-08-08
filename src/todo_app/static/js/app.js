/* ============================================================
   待办清单 · 前端交互
   原生 JS,无框架;通过 REST API 与 Flask 后端通信
   ============================================================ */

"use strict";

const COLORS = ["", "red", "orange", "yellow", "green", "blue", "purple", "gray"];
const COLOR_NAME = { red: "红", orange: "橙", yellow: "黄", green: "绿", blue: "蓝", purple: "紫", gray: "灰" };
const HOUR = 3600 * 1000;

const state = {
  todos: [],
  filter: "all",
  q: "",
  color: "",
  multi: false,
  selected: new Set(),
  editingId: null,
  stats: { total: 0, active: 0, done: 0, trash: 0, overdue: 0 },
};

const els = {
  offlineBanner: document.getElementById("offlineBanner"),
  today: document.getElementById("today"),
  statActive: document.getElementById("statActive"),
  statDone: document.getElementById("statDone"),
  statSoon: document.getElementById("statSoon"),
  statOverdue: document.getElementById("statOverdue"),
  newTitle: document.getElementById("newTitle"),
  newStart: document.getElementById("newStart"),
  newDue: document.getElementById("newDue"),
  newNote: document.getElementById("newNote"),
  splitInput: document.getElementById("splitInput"),
  addBtn: document.getElementById("addBtn"),
  cpDots: document.getElementById("cpDots"),
  tabs: document.getElementById("tabs"),
  search: document.getElementById("search"),
  multiBtn: document.getElementById("multiBtn"),
  miniBtn: document.getElementById("miniBtn"),
  batchBar: document.getElementById("batchBar"),
  selectAll: document.getElementById("selectAll"),
  batchCount: document.getElementById("batchCount"),
  batchActions: document.getElementById("batchActions"),
  todoList: document.getElementById("todoList"),
  empty: document.getElementById("empty"),
  emptyIcon: document.getElementById("emptyIcon"),
  emptyTitle: document.getElementById("emptyTitle"),
  emptySub: document.getElementById("emptySub"),
  editModal: document.getElementById("editModal"),
  editTitle: document.getElementById("editTitle"),
  editStart: document.getElementById("editStart"),
  editDue: document.getElementById("editDue"),
  editNote: document.getElementById("editNote"),
  editCpDots: document.getElementById("editCpDots"),
  editCancel: document.getElementById("editCancel"),
  editSave: document.getElementById("editSave"),
  aiParseBtn: document.getElementById("aiParseBtn"),
  aiSplitBtn: document.getElementById("aiSplitBtn"),
  aiModal: document.getElementById("aiModal"),
  aiModalTitle: document.getElementById("aiModalTitle"),
  aiModalSub: document.getElementById("aiModalSub"),
  aiModalBody: document.getElementById("aiModalBody"),
  aiCancel: document.getElementById("aiCancel"),
  aiConfirm: document.getElementById("aiConfirm"),
  themeBtn: document.getElementById("themeBtn"),
  toasts: document.getElementById("toasts"),
};

/* ---------- 工具 ---------- */

function esc(s) {
  return String(s ?? "").replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[c]));
}

function fmtDue(dueStr) {
  // "YYYY-MM-DDTHH:MM" -> "MM-DD HH:MM"
  const d = new Date(dueStr);
  if (Number.isNaN(d.getTime())) return "";
  const pad = (n) => String(n).padStart(2, "0");
  return `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function remainingText(dueStr) {
  const due = new Date(dueStr);
  const diff = due.getTime() - Date.now();
  if (diff < 0) return `已逾期 ${fmtDuration(-diff)}`;
  return `${fmtDuration(diff)}后`;
}

function fmtDuration(ms) {
  const m = Math.floor(ms / 60000);
  if (m < 1) return "不到 1 分钟";
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} 小时 ${m % 60} 分`;
  return `${Math.floor(h / 24)} 天 ${h % 24} 小时`;
}

function dueState(todo, now = Date.now()) {
  // 返回徽标状态:none / soon(24h内) / overdue(已逾期)
  if (todo.done || !todo.due_at) return "none";
  const diff = new Date(todo.due_at).getTime() - now;
  if (diff < 0) return "overdue";
  if (diff <= 24 * HOUR) return "soon";
  return "none";
}

/* ---------- API ---------- */

async function api(path, options = {}) {
  let res;
  try {
    res = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options,
    });
  } catch (_) {
    // 网络层失败(服务器未启动/已停止),给用户可读提示而不是裸 ERR_CONNECTION_REFUSED
    throw new Error("无法连接服务器,请确认已运行 uv run todo-app");
  }
  let body = {};
  try { body = await res.json(); } catch (_) { /* 非 JSON 响应 */ }
  if (!res.ok || body.ok === false) {
    throw new Error(body.error || `请求失败(${res.status})`);
  }
  return body.data;
}

/* ---------- 数据加载 ---------- */

async function load() {
  const params = new URLSearchParams({ filter: state.filter });
  if (state.q) params.set("q", state.q);
  if (state.color) params.set("color", state.color);
  try {
    state.todos = await api(`/api/todos?${params}`);
    hideOffline();
  } catch (err) {
    showOffline();
    throw err;
  }
  render();
  loadStats();
}

async function loadStats() {
  let s;
  try {
    s = await api("/api/stats");
    hideOffline();
  } catch (_) {
    // 后台刷新失败不弹 toast,只显示离线横幅(避免 30 秒一次刷屏)
    showOffline();
    return;
  }
  const prev = state.stats;
  state.stats = s;
  setStat(els.statActive, s.active, prev.active);
  setStat(els.statDone, s.done, prev.done);
  setStat(els.statSoon, s.due_soon.length, prev.due_soon ? prev.due_soon.length : 0);
  setStat(els.statOverdue, s.overdue, prev.overdue);
  renderTabCounts(s);
}

function showOffline() {
  els.offlineBanner.classList.remove("hidden");
}

function hideOffline() {
  els.offlineBanner.classList.add("hidden");
}

function setStat(el, value, prevValue) {
  if (el.textContent !== String(value)) {
    el.textContent = value;
    el.classList.remove("pop");
    void el.offsetWidth; // 重启动画
    el.classList.add("pop");
  }
  void prevValue;
}

function renderTabCounts(s) {
  const counts = { all: s.total, active: s.active, done: s.done, trash: s.trash };
  document.querySelectorAll(".tab").forEach((tab) => {
    const key = tab.dataset.filter;
    let badge = tab.querySelector(".tab-count");
    if (counts[key] > 0) {
      if (!badge) {
        badge = document.createElement("span");
        badge.className = "tab-count";
        tab.appendChild(badge);
      }
      badge.textContent = counts[key];
    } else if (badge) {
      badge.remove();
    }
  });
}

/* ---------- 渲染 ---------- */

function render() {
  const beforeIds = new Set([...els.todoList.querySelectorAll(".todo-card")].map((n) => n.dataset.id));
  renderList(beforeIds);
  renderEmpty();
  renderBatchBar();
  updateMultiUI();
}

function renderList(beforeIds) {
  if (!state.todos.length) {
    els.todoList.innerHTML = "";
    return;
  }
  const now = Date.now();
  els.todoList.innerHTML = state.todos
    .map((t, i) => {
      const isNew = !beforeIds.has(t.id);
      const noAnim = isNew ? "" : " no-anim";
      const ds = dueState(t, now);
      const dueBadge = t.due_at
        ? `<span class="due-badge ${ds}" data-due="${esc(t.due_at)}">⏰ ${esc(fmtDue(t.due_at))} · <b class="due-remain">${esc(remainingText(t.due_at))}</b></span>`
        : `<span class="due-badge none">无截止时间</span>`;
      const startBadge = t.start_at
        ? `<span class="due-badge start">🕘 ${esc(fmtDue(t.start_at))} 开始</span>` : "";
      const noteDot = t.note
        ? `<span class="note-dot" title="${esc(t.note)}">📝</span>` : "";
      const created = `<span class="created">创建于 ${esc((t.created_at || "").replace("T", " ").slice(5, 16))}</span>`;
      const colorStyle = t.color ? `style="--c:var(--c-${t.color})"` : "";
      const actions = state.filter === "trash"
        ? `<button class="icon-btn" data-act="restore" title="还原">↩</button>
           <button class="icon-btn danger" data-act="purge" title="彻底删除">🗑</button>`
        : `<button class="icon-btn" data-act="edit" title="编辑">✎</button>
           <button class="icon-btn danger" data-act="delete" title="删除">🗑</button>`;
      const sel = state.selected.has(t.id) ? " selected" : "";
      return `
        <li class="todo-card glass glass-hover ${noAnim}${sel}${t.done ? " done" : ""}${t.deleted ? " trashed" : ""}"
            data-id="${t.id}" style="--i:${i}">
          <span class="color-strip" ${colorStyle}></span>
          <label class="check" title="${t.done ? "取消完成" : "标记完成"}">
            <input type="checkbox" data-act="toggle" ${t.done ? "checked" : ""}>
            <span class="checkmark"><svg viewBox="0 0 24 24"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/></svg></span>
          </label>
          <div class="card-body">
            <div class="card-title">${esc(t.title)}</div>
            <div class="card-meta">${startBadge}${dueBadge}${noteDot}${created}</div>
          </div>
          <div class="card-actions">${actions}</div>
        </li>`;
    })
    .join("");
}

function renderEmpty() {
  const has = state.todos.length > 0;
  els.empty.classList.toggle("hidden", has);
  if (has) return;
  if (state.filter === "trash") {
    els.emptyIcon.textContent = "🗑️";
    els.emptyTitle.textContent = "回收站是空的";
    els.emptySub.textContent = "删除的待办会出现在这里,可随时还原";
  } else if (state.filter === "done") {
    els.emptyIcon.textContent = "🏆";
    els.emptyTitle.textContent = "还没有已完成的事项";
    els.emptySub.textContent = "完成一件待办后,它会出现在这里";
  } else if (state.q) {
    els.emptyIcon.textContent = "🔍";
    els.emptyTitle.textContent = "没有找到匹配的事项";
    els.emptySub.textContent = "换个关键词试试";
  } else if (state.filter === "active") {
    els.emptyIcon.textContent = "🌤️";
    els.emptyTitle.textContent = "所有待办都完成了!";
    els.emptySub.textContent = "做得不错,可以添加新任务了";
  } else {
    els.emptyIcon.textContent = "🌸";
    els.emptyTitle.textContent = "这里还空空如也";
    els.emptySub.textContent = "在上方输入框写下第一件要做的事吧";
  }
}

function renderBatchBar() {
  const visible = state.multi;
  els.batchBar.classList.toggle("hidden", !visible);
  if (!visible) return;
  els.batchCount.textContent = `已选 ${state.selected.size} 项`;
  els.selectAll.checked = state.todos.length > 0 && state.selected.size === state.todos.length;
  const isTrash = state.filter === "trash";
  const actions = isTrash
    ? [["restore", "↩ 还原", ""], ["purge", "🗑 彻底删除", "btn-danger"]]
    : [["done", "✓ 完成", ""], ["undo", "↩ 取消完成", ""], ["delete", "🗑 删除", "btn-danger"]];
  els.batchActions.innerHTML = actions
    .map(([a, label, cls]) => `<button class="btn btn-sm ${cls}" data-batch="${a}">${label}</button>`)
    .join("");
}

function updateMultiUI() {
  document.body.classList.toggle("multi", state.multi);
  els.multiBtn.textContent = state.multi ? "✓ 退出多选" : "☑ 多选";
  if (!state.multi) state.selected.clear();
}

/* ---------- 颜色选择器 ---------- */

function buildColorPicker(container, current, onPick) {
  container.innerHTML = COLORS.map((c) =>
    `<button type="button" class="color-dot${c === current ? " active" : ""}" data-color="${c}"
       title="${c ? COLOR_NAME[c] + " 标记" : "无颜色标记"}"
       style="${c ? `--c:var(--c-${c})` : ""}"></button>`
  ).join("");
  container.querySelectorAll(".color-dot").forEach((dot) => {
    dot.addEventListener("click", () => {
      container.querySelectorAll(".color-dot").forEach((d) => d.classList.remove("active"));
      dot.classList.add("active");
      onPick(dot.dataset.color);
    });
  });
}

/* ---------- Toast ---------- */

function showToast(msg, opts = {}) {
  const el = document.createElement("div");
  el.className = `toast glass ${opts.type || ""}`;
  el.innerHTML = `<span>${esc(msg)}</span>`;
  if (opts.actionLabel) {
    const btn = document.createElement("button");
    btn.className = "toast-action";
    btn.textContent = opts.actionLabel;
    btn.addEventListener("click", async () => {
      try { await opts.onAction(); } catch (e) { showToast(e.message, { type: "error" }); }
      dismiss();
    });
    el.appendChild(btn);
  }
  els.toasts.appendChild(el);
  const dismiss = () => {
    if (!el.parentNode) return;
    el.classList.add("out");
    setTimeout(() => el.remove(), 300);
  };
  const timer = setTimeout(dismiss, opts.duration || 3200);
  el.addEventListener("click", (e) => {
    if (e.target === el) { clearTimeout(timer); dismiss(); }
  });
}

/* ---------- 增删改查 ---------- */

async function addTodo() {
  const title = els.newTitle.value.trim();
  if (!title) {
    els.newTitle.focus();
    els.newTitle.classList.add("shake");
    setTimeout(() => els.newTitle.classList.remove("shake"), 500);
    return;
  }
  const todo = await api("/api/todos", {
    method: "POST",
    body: JSON.stringify({
      title,
      start_at: els.newStart.value,
      due_at: els.newDue.value,
      note: els.newNote.value.trim(),
      color: state.color,
    }),
  });
  els.newTitle.value = "";
  els.newStart.value = "";
  els.newDue.value = "";
  els.newNote.value = "";
  els.newTitle.focus();
  state.color = "";
  syncComposerColor();
  await load();
  showToast(`已添加「${todo.title}」`, { type: "success" });
}

function openEdit(todo) {
  state.editingId = todo.id;
  els.editTitle.value = todo.title;
  els.editStart.value = todo.start_at || "";
  els.editDue.value = todo.due_at || "";
  els.editNote.value = todo.note || "";
  let editColor = todo.color || "";
  buildColorPicker(els.editCpDots, editColor, (c) => { editColor = c; });
  els.editModal.classList.remove("hidden");
  setTimeout(() => els.editTitle.focus(), 120);
}

function closeEdit() {
  state.editingId = null;
  els.editModal.classList.add("hidden");
}

async function saveEdit() {
  const title = els.editTitle.value.trim();
  if (!title) { showToast("标题不能为空", { type: "error" }); return; }
  await api(`/api/todos/${state.editingId}`, {
    method: "PUT",
    body: JSON.stringify({
      title,
      start_at: els.editStart.value,
      due_at: els.editDue.value,
      note: els.editNote.value.trim(),
      color: editColorOf(),
    }),
  });
  closeEdit();
  await load();
  showToast("已保存修改", { type: "success" });
}

function editColorOf() {
  const dot = els.editCpDots.querySelector(".color-dot.active");
  return dot ? dot.dataset.color : "";
}

async function toggleTodo(id) {
  await api(`/api/todos/${id}/toggle`, { method: "POST" });
  await load();
}

async function deleteTodo(id, { purge = false } = {}) {
  await api(`/api/todos/${id}`, { method: "DELETE" });
  await load();
  if (!purge) {
    showToast("已移入回收站", {
      type: "success",
      actionLabel: "撤销",
      onAction: async () => { await api(`/api/todos/${id}/restore`, { method: "POST" }); await load(); },
    });
  } else {
    showToast("已彻底删除", { type: "success" });
  }
}

async function restoreTodo(id) {
  await api(`/api/todos/${id}/restore`, { method: "POST" });
  await load();
  showToast("已还原", { type: "success" });
}

async function purgeTodo(id) {
  await api(`/api/todos/${id}`, { method: "DELETE" });
  await load();
  showToast("已彻底删除", { type: "success" });
}

async function runBatch(action) {
  const ids = [...state.selected];
  if (!ids.length) { showToast("请先选择事项", { type: "error" }); return; }
  if (action === "purge" && !confirm(`确定彻底删除选中的 ${ids.length} 项吗?此操作不可恢复。`)) return;
  const data = await api("/api/todos/batch", {
    method: "POST",
    body: JSON.stringify({ ids, action }),
  });
  state.selected.clear();
  await load();
  const msgs = {
    delete: `已将 ${data.affected} 项移入回收站`,
    purge: `已彻底删除 ${data.affected} 项`,
    restore: `已还原 ${data.affected} 项`,
    done: `已完成 ${data.affected} 项`,
    undo: `已取消完成 ${data.affected} 项`,
  };
  showToast(msgs[action], { type: "success" });
}

/* ---------- 倒计时刷新(每 30 秒) ---------- */

function refreshDueBadges() {
  const now = Date.now();
  document.querySelectorAll(".due-badge[data-due]").forEach((badge) => {
    const due = badge.dataset.due;
    const card = badge.closest(".todo-card");
    const isDone = card && card.classList.contains("done");
    const remain = badge.querySelector(".due-remain");
    if (remain) remain.textContent = remainingText(due);
    if (!isDone) {
      const diff = new Date(due).getTime() - now;
      badge.classList.toggle("soon", diff > 0 && diff <= 24 * HOUR);
      badge.classList.toggle("overdue", diff < 0);
    }
  });
  loadStats(); // 同步刷新统计(即将截止数会变化)
}

/* ---------- 事件绑定 ---------- */

els.addBtn.addEventListener("click", addTodo);
els.newTitle.addEventListener("keydown", (e) => { if (e.key === "Enter") addTodo(); });
els.splitInput.addEventListener("keydown", (e) => { if (e.key === "Enter") runAI("split"); });

els.tabs.addEventListener("click", (e) => {
  const tab = e.target.closest(".tab");
  if (!tab) return;
  document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
  tab.classList.add("active");
  state.filter = tab.dataset.filter;
  state.selected.clear();
  load();
});

let searchTimer = null;
els.search.addEventListener("input", () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => {
    state.q = els.search.value.trim();
    state.selected.clear();
    load();
  }, 300);
});

els.multiBtn.addEventListener("click", () => {
  state.multi = !state.multi;
  updateMultiUI();
  renderBatchBar();
  els.selectAll.checked = false;
});

els.miniBtn.addEventListener("click", () => {
  window.open("/mini", "todoMini", "width=400,height=560,menubar=no,toolbar=no,location=no,status=no,resizable=yes");
});

els.selectAll.addEventListener("change", () => {
  if (els.selectAll.checked) {
    state.todos.forEach((t) => state.selected.add(t.id));
  } else {
    state.selected.clear();
  }
  renderBatchBar();
  document.querySelectorAll(".todo-card").forEach((card) => {
    card.classList.toggle("selected", state.selected.has(card.dataset.id));
  });
});

els.batchActions.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-batch]");
  if (btn) runBatch(btn.dataset.batch);
});

// 列表事件委托
els.todoList.addEventListener("click", async (e) => {
  const card = e.target.closest(".todo-card");
  if (!card) return;
  const id = card.dataset.id;
  const actBtn = e.target.closest("[data-act]");

  if (state.multi) {
    // 多选模式:点击卡片切换选中(操作按钮除外)
    if (actBtn) return;
    state.selected.has(id) ? state.selected.delete(id) : state.selected.add(id);
    card.classList.toggle("selected", state.selected.has(id));
    renderBatchBar();
    return;
  }

  if (actBtn) {
    const act = actBtn.dataset.act;
    const todo = state.todos.find((t) => t.id === id);
    if (act === "edit") openEdit(todo);
    else if (act === "delete") {
      card.classList.add("leaving");
      setTimeout(() => deleteTodo(id).catch((err) => showToast(err.message, { type: "error" })), 320);
    } else if (act === "restore") restoreTodo(id).catch((err) => showToast(err.message, { type: "error" }));
    else if (act === "purge") {
      if (confirm("确定彻底删除该事项吗?此操作不可恢复。")) {
        card.classList.add("leaving");
        setTimeout(() => purgeTodo(id).catch((err) => showToast(err.message, { type: "error" })), 320);
      }
    }
    return;
  }

  // 点击卡片其他区域:完成切换
  const toggle = e.target.closest('[data-act="toggle"]');
  if (toggle) {
    toggleTodo(id).catch((err) => showToast(err.message, { type: "error" }));
  }
});

els.todoList.addEventListener("change", (e) => {
  const input = e.target.closest('[data-act="toggle"]');
  if (input) {
    const id = input.closest(".todo-card").dataset.id;
    toggleTodo(id).catch((err) => showToast(err.message, { type: "error" }));
  }
});

els.editCancel.addEventListener("click", closeEdit);
els.editSave.addEventListener("click", () => saveEdit().catch((err) => showToast(err.message, { type: "error" })));
els.editModal.addEventListener("click", (e) => { if (e.target === els.editModal) closeEdit(); });
els.editTitle.addEventListener("keydown", (e) => { if (e.key === "Enter") saveEdit().catch((err) => showToast(err.message, { type: "error" })); });

/* ---------- AI 功能 ---------- */

const ai = { mode: "todo", tasks: [], color: "" };

async function initAI() {
  try {
    const status = await api("/api/ai/status");
    if (status.configured) {
      els.aiParseBtn.classList.remove("hidden");
      els.aiSplitBtn.classList.remove("hidden");
    }
  } catch (_) { /* AI 不可用则隐藏按钮,不影响手动功能 */ }
}

function setAiLoading(btn, loading) {
  if (!btn) return;
  btn.disabled = loading;
  btn.classList.toggle("loading", loading);
}

async function runAI(mode) {
  const text = (mode === "split" ? els.splitInput.value : els.newTitle.value).trim();
  if (!text) {
    const box = mode === "split" ? els.splitInput : els.newTitle;
    box.focus();
    box.classList.add("shake");
    setTimeout(() => box.classList.remove("shake"), 500);
    return;
  }
  const btn = mode === "split" ? els.aiSplitBtn : els.aiParseBtn;
  setAiLoading(btn, true);
  try {
    const res = await api("/api/ai/parse", { method: "POST", body: JSON.stringify({ text, mode }) });
    ai.mode = res.mode;
    ai.tasks = res.tasks.map((t) => ({ ...t, checked: true }));
    openAIModal(res.mode);
  } catch (err) {
    showToast(`AI ${mode === "split" ? "拆解" : "解析"}失败:${err.message}`, { type: "error" });
  } finally {
    setAiLoading(btn, false);
  }
}

function openAIModal(mode) {
  if (mode === "split") {
    els.aiModalTitle.textContent = "🧩 AI 任务拆解";
    els.aiModalSub.textContent = `「${els.splitInput.value.trim()}」拆解为以下子任务,取消勾选不需要的项`;
    els.aiModalBody.innerHTML = ai.tasks
      .map((t, i) => `
        <label class="ai-task glass" style="--i:${i}">
          <input type="checkbox" data-i="${i}" ${t.checked ? "checked" : ""}>
          <span class="ai-task-body">
            <span class="ai-task-title">${esc(t.title)}</span>
            ${t.due_at ? `<span class="ai-task-due">⏰ ${esc(fmtDue(t.due_at))}</span>` : ""}
          </span>
        </label>`)
      .join("");
  } else {
    els.aiModalTitle.textContent = "✨ AI 解析结果";
    els.aiModalSub.textContent = "AI 识别出的待办信息,可修改后确认";
    const t = ai.tasks[0] || { title: "", start_at: "", due_at: "", note: "", color: "" };
    ai.color = t.color || "";
    els.aiModalBody.innerHTML = `
      <label class="modal-label">标题</label>
      <input id="aiTitle" class="input" value="${esc(t.title)}" maxlength="120">
      <label class="modal-label">开始时间(可留空)</label>
      <input id="aiStart" type="datetime-local" class="input" value="${esc(t.start_at)}">
      <label class="modal-label">截止时间(可留空)</label>
      <input id="aiDue" type="datetime-local" class="input" value="${esc(t.due_at)}">
      <label class="modal-label">备注</label>
      <input id="aiNote" class="input" value="${esc(t.note)}" maxlength="500">
      <label class="modal-label">标记颜色</label>
      <div class="color-picker"><div class="cp-dots" id="aiCpDots"></div></div>`;
    buildColorPicker(document.getElementById("aiCpDots"), t.color, (c) => { ai.color = c; });
  }
  els.aiModal.classList.remove("hidden");
}

function closeAIModal() {
  els.aiModal.classList.add("hidden");
  ai.tasks = [];
}

async function confirmAI() {
  let tasks = [];
  if (ai.mode === "split") {
    els.aiModalBody.querySelectorAll("input[type=checkbox]:checked").forEach((cb) => {
      tasks.push(ai.tasks[Number(cb.dataset.i)]);
    });
  } else {
    tasks = [{
      title: document.getElementById("aiTitle").value.trim(),
      start_at: document.getElementById("aiStart").value,
      due_at: document.getElementById("aiDue").value,
      note: document.getElementById("aiNote").value.trim(),
      color: ai.color,
    }];
  }
  tasks = tasks.filter((t) => t && t.title);
  if (!tasks.length) { showToast("没有可添加的事项", { type: "error" }); return; }
  els.aiConfirm.disabled = true;
  try {
    for (const t of tasks) {
      await api("/api/todos", { method: "POST", body: JSON.stringify(t) });
    }
    closeAIModal();
    await load();
    showToast(`已添加 ${tasks.length} 项`, { type: "success" });
  } catch (err) {
    showToast(`添加失败:${err.message}`, { type: "error" });
  } finally {
    els.aiConfirm.disabled = false;
  }
}

els.aiParseBtn.addEventListener("click", () => runAI("todo"));
els.aiSplitBtn.addEventListener("click", () => runAI("split"));
els.aiCancel.addEventListener("click", closeAIModal);
els.aiConfirm.addEventListener("click", () => confirmAI().catch((err) => showToast(err.message, { type: "error" })));
els.aiModal.addEventListener("click", (e) => { if (e.target === els.aiModal) closeAIModal(); });

/* ---------- 主题切换(Liquid Glass 深色模式) ---------- */

function applyTheme(dark) {
  document.body.classList.toggle("dark-mode", dark);
  if (els.themeBtn) {
    els.themeBtn.classList.toggle("dark", dark);
  }
}

function initTheme() {
  const saved = localStorage.getItem("lg-theme");
  let dark;
  if (saved === "dark") dark = true;
  else if (saved === "light") dark = false;
  else dark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  applyTheme(dark);
  if (els.themeBtn) {
    els.themeBtn.addEventListener("click", () => {
      const next = !document.body.classList.contains("dark-mode");
      applyTheme(next);
      localStorage.setItem("lg-theme", next ? "dark" : "light");
    });
  }
  window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", (e) => {
    if (!localStorage.getItem("lg-theme")) applyTheme(e.matches);
  });
}

/* ---------- 初始化 ---------- */

function syncComposerColor() {
  const dot = els.cpDots.querySelector(".color-dot.active");
  state.color = dot ? dot.dataset.color : "";
}

buildColorPicker(els.cpDots, "", (c) => { state.color = c; });
els.today.textContent = new Date().toLocaleDateString("zh-CN", {
  year: "numeric", month: "long", day: "numeric", weekday: "long",
});
setInterval(refreshDueBadges, 30 * 1000);

initTheme();
initAI();
load().catch((err) => showToast(`加载失败:${err.message}`, { type: "error" }));
