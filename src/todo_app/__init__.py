"""待办事项管理软件 - Flask 应用入口。

启动方式:
    uv run todo-app                 # 通过 pyproject 的 [project.scripts]
    uv run flask --app src.todo_app run   # 或标准 flask 命令

环境变量:
    PORT         监听端口,默认 13000
    FLASK_DEBUG  是否开启调试模式,默认 1(开启)
"""

from __future__ import annotations

import os
from pathlib import Path

from flask import Flask, jsonify, render_template, request

from .llm import LLMError, is_configured, parse_todo, split_tasks
from .store import COLORS, TodoStore, parse_due

DATA_PATH = Path(__file__).resolve().parent.parent.parent / "data" / "todos.json"

BATCH_ACTIONS = ("delete", "restore", "done", "undo", "purge")


def _ok(data, status: int = 200):
    return jsonify({"ok": True, "data": data}), status


def _fail(error: str, status: int = 400):
    return jsonify({"ok": False, "error": error}), status


def create_app() -> Flask:
    app = Flask(__name__)
    store = TodoStore(DATA_PATH)

    # ---------- 页面 ----------

    @app.get("/")
    def index():
        return render_template("index.html")

    @app.get("/mini")
    def mini():
        return render_template("mini.html")

    # ---------- 列表 / 统计 ----------

    @app.get("/api/todos")
    def api_list():
        filter_ = request.args.get("filter", "all")
        q = request.args.get("q", "")
        color = request.args.get("color", "")
        if filter_ not in ("all", "active", "done", "trash"):
            filter_ = "all"
        if color not in COLORS:
            color = ""
        items = store.list_todos(filter_, q, color)
        return _ok([t.to_dict() for t in items])

    @app.get("/api/stats")
    def api_stats():
        return _ok(store.stats())

    # ---------- 新增 / 编辑 / 删除 ----------

    @app.post("/api/todos")
    def api_create():
        data = request.get_json(silent=True) or {}
        title = str(data.get("title") or "").strip()
        if not title:
            return _fail("标题不能为空")
        start_at = str(data.get("start_at") or "").strip()
        if start_at and parse_due(start_at) is None:
            return _fail("开始时间格式应为 YYYY-MM-DDTHH:MM")
        due_at = str(data.get("due_at") or "").strip()
        if due_at and parse_due(due_at) is None:
            return _fail("截止时间格式应为 YYYY-MM-DDTHH:MM")
        color = data.get("color") or ""
        if color not in COLORS:
            color = ""
        todo = store.create(
            title=title,
            start_at=start_at,
            due_at=due_at,
            note=str(data.get("note") or "").strip(),
            color=color,
        )
        return _ok(todo.to_dict(), 201)

    @app.put("/api/todos/<tid>")
    def api_update(tid: str):
        todo = store.get(tid)
        if todo is None:
            return _fail("事项不存在", 404)
        if todo.deleted:
            return _fail("事项已在回收站,请先还原", 409)
        data = request.get_json(silent=True) or {}
        fields: dict = {}
        if "title" in data:
            title = str(data["title"] or "").strip()
            if not title:
                return _fail("标题不能为空")
            fields["title"] = title
        if "due_at" in data:
            due_at = str(data["due_at"] or "").strip()
            if due_at and parse_due(due_at) is None:
                return _fail("截止时间格式应为 YYYY-MM-DDTHH:MM")
            fields["due_at"] = due_at
        if "start_at" in data:
            start_at = str(data["start_at"] or "").strip()
            if start_at and parse_due(start_at) is None:
                return _fail("开始时间格式应为 YYYY-MM-DDTHH:MM")
            fields["start_at"] = start_at
        if "note" in data:
            fields["note"] = str(data["note"] or "").strip()
        if "color" in data:
            color = data["color"] or ""
            fields["color"] = color if color in COLORS else ""
        updated = store.update(tid, **fields)
        return _ok(updated.to_dict())

    @app.delete("/api/todos/<tid>")
    def api_delete(tid: str):
        todo = store.get(tid)
        if todo is None:
            return _fail("事项不存在", 404)
        if todo.deleted:
            # 回收站内再删除 = 彻底删除
            store.purge(tid)
            return _ok({"purged": True})
        store.soft_delete(tid)
        return _ok({"trashed": True})

    # ---------- 完成切换 / 还原 ----------

    @app.post("/api/todos/<tid>/toggle")
    def api_toggle(tid: str):
        todo = store.get(tid)
        if todo is None:
            return _fail("事项不存在", 404)
        if todo.deleted:
            return _fail("事项已在回收站,请先还原", 409)
        updated = store.toggle(tid)
        return _ok(updated.to_dict())

    @app.post("/api/todos/<tid>/restore")
    def api_restore(tid: str):
        todo = store.get(tid)
        if todo is None:
            return _fail("事项不存在", 404)
        if not todo.deleted:
            return _ok(todo.to_dict())
        updated = store.restore(tid)
        return _ok(updated.to_dict())

    # ---------- AI 功能 ----------

    @app.get("/api/ai/status")
    def api_ai_status():
        return _ok({"configured": is_configured(), "model": "deepseek-v4-flash"})

    @app.post("/api/ai/parse")
    def api_ai_parse():
        data = request.get_json(silent=True) or {}
        text = str(data.get("text") or "").strip()
        if not text:
            return _fail("请输入要解析的内容")
        mode = data.get("mode", "todo")
        try:
            if mode == "split":
                tasks = split_tasks(text)
                return _ok({"mode": "split", "summary": text, "tasks": tasks})
            tasks = parse_todo(text)
            return _ok({"mode": "todo", "tasks": [tasks]})
        except LLMError as e:
            return _fail(str(e), 502)

    # ---------- 批量操作 ----------

    @app.post("/api/todos/batch")
    def api_batch():
        data = request.get_json(silent=True) or {}
        ids = data.get("ids")
        action = data.get("action")
        if not isinstance(ids, list) or not ids:
            return _fail("请选择要操作的事项")
        if action not in BATCH_ACTIONS:
            return _fail("不支持的操作")
        count = store.batch(ids, action)
        return _ok({"affected": count})

    return app


def main() -> None:
    app = create_app()
    port = int(os.environ.get("PORT", "13000"))
    debug = os.environ.get("FLASK_DEBUG", "1") == "1"
    app.run(host="0.0.0.0", port=port, debug=debug)


if __name__ == "__main__":
    main()
