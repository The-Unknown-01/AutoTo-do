"""待办事项数据层:内存模型 + JSON 文件持久化(原子写入)。

设计要点:
- 软删除:deleted=True 表示进入回收站,可还原;回收站内再删除才真正清除。
- 原子写入:先写临时文件再 os.replace,避免进程中途崩溃导致数据文件损坏。
- 线程锁:Flask 开发服务器默认多线程,读写都要加锁保护。
"""

from __future__ import annotations

import json
import os
import threading
from dataclasses import asdict, dataclass, field, fields
from datetime import datetime, timedelta
from pathlib import Path
from uuid import uuid4

# 预定义颜色标记(空字符串 = 不标记)
COLORS = ("", "red", "orange", "yellow", "green", "blue", "purple", "gray")

TIME_FMT = "%Y-%m-%dT%H:%M"  # 用户填写的截止时间(本地时间,无时区)
NOW_FMT = "%Y-%m-%dT%H:%M:%S"  # 系统记录时间


def _now() -> str:
    return datetime.now().strftime(NOW_FMT)


def parse_due(due_at: str) -> datetime | None:
    """解析截止时间字符串,格式非法时返回 None。"""
    if not due_at:
        return None
    try:
        return datetime.strptime(due_at, TIME_FMT)
    except ValueError:
        return None


@dataclass
class Todo:
    id: str = field(default_factory=lambda: uuid4().hex[:12])
    title: str = ""
    start_at: str = ""  # 开始时间(可选),"YYYY-MM-DDTHH:MM",空串表示无
    due_at: str = ""  # 截止时间,"YYYY-MM-DDTHH:MM",空串表示无
    note: str = ""
    color: str = ""  # COLORS 之一
    done: bool = False
    deleted: bool = False  # 软删除标记:True 表示在回收站
    created_at: str = field(default_factory=_now)
    updated_at: str = field(default_factory=_now)

    @classmethod
    def from_dict(cls, d: dict) -> "Todo":
        """从 JSON 恢复对象,自动忽略未知字段、补默认值,兼容旧数据。"""
        known = {f.name for f in fields(cls)}
        return cls(**{k: v for k, v in d.items() if k in known})

    def to_dict(self) -> dict:
        return asdict(self)


def _sort_key(t: Todo):
    """列表排序:未完成在前;有截止时间按时间升序,无截止时间最后;其余按创建时间倒序。"""
    due = parse_due(t.due_at) or datetime.max
    return (t.done, due, t.created_at)


class TodoStore:
    def __init__(self, path: Path):
        self._path = path
        self._lock = threading.Lock()
        self._todos: list[Todo] = []
        self._load()

    # ---------- 持久化 ----------

    def _load(self) -> None:
        if not self._path.exists():
            self._todos = []
            return
        try:
            data = json.loads(self._path.read_text(encoding="utf-8"))
            self._todos = [Todo.from_dict(item) for item in data if isinstance(item, dict)]
        except (json.JSONDecodeError, OSError, TypeError):
            # 文件损坏时兜底:备份坏文件,从空列表开始,避免应用崩溃
            try:
                self._path.replace(self._path.with_suffix(".json.bak"))
            except OSError:
                pass
            self._todos = []

    def _save(self) -> None:
        self._path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self._path.with_suffix(".json.tmp")
        tmp.write_text(
            json.dumps([asdict(t) for t in self._todos], ensure_ascii=False, indent=2),
            encoding="utf-8",
        )
        os.replace(tmp, self._path)  # 原子替换

    # ---------- 查询 ----------

    def get(self, tid: str) -> Todo | None:
        with self._lock:
            return next((t for t in self._todos if t.id == tid), None)

    def list_todos(self, filter_: str = "all", q: str = "", color: str = "") -> list[Todo]:
        with self._lock:
            items = list(self._todos)

        if filter_ == "active":
            items = [t for t in items if not t.done and not t.deleted]
        elif filter_ == "done":
            items = [t for t in items if t.done and not t.deleted]
        elif filter_ == "trash":
            items = [t for t in items if t.deleted]
        else:  # all
            items = [t for t in items if not t.deleted]

        if q:
            ql = q.strip().lower()
            if ql:
                items = [t for t in items if ql in t.title.lower() or ql in t.note.lower()]
        if color:
            items = [t for t in items if t.color == color]

        if filter_ == "trash":
            # 回收站按删除时间(近似 updated_at)倒序,最近删除的在前
            items.sort(key=lambda t: t.updated_at, reverse=True)
        else:
            items.sort(key=_sort_key)
        return items

    # ---------- 写操作 ----------

    def create(self, title: str, start_at: str = "", due_at: str = "", note: str = "", color: str = "") -> Todo:
        todo = Todo(title=title, start_at=start_at, due_at=due_at, note=note, color=color)
        with self._lock:
            self._todos.append(todo)
            self._save()
        return todo

    def update(self, tid: str, **fields) -> Todo | None:
        todo = self.get(tid)
        if todo is None:
            return None
        with self._lock:
            for key, value in fields.items():
                if hasattr(todo, key):
                    setattr(todo, key, value)
            todo.updated_at = _now()
            self._save()
        return todo

    def toggle(self, tid: str) -> Todo | None:
        todo = self.get(tid)
        if todo is None:
            return None
        with self._lock:
            todo.done = not todo.done
            todo.updated_at = _now()
            self._save()
        return todo

    def soft_delete(self, tid: str) -> Todo | None:
        """移入回收站(软删除)。"""
        todo = self.get(tid)
        if todo is None:
            return None
        with self._lock:
            todo.deleted = True
            todo.updated_at = _now()
            self._save()
        return todo

    def restore(self, tid: str) -> Todo | None:
        """从回收站还原。"""
        todo = self.get(tid)
        if todo is None:
            return None
        with self._lock:
            todo.deleted = False
            todo.updated_at = _now()
            self._save()
        return todo

    def purge(self, tid: str) -> bool:
        """彻底删除(仅回收站内允许)。"""
        with self._lock:
            before = len(self._todos)
            self._todos = [t for t in self._todos if t.id != tid]
            if len(self._todos) != before:
                self._save()
                return True
        return False

    def batch(self, ids: list[str], action: str) -> int:
        """批量操作,返回实际受影响数量。action: delete/restore/done/undo/purge"""
        id_set = set(ids)
        count = 0
        with self._lock:
            for t in self._todos:
                if t.id not in id_set:
                    continue
                if action == "delete" and not t.deleted:
                    t.deleted, t.updated_at = True, _now()
                    count += 1
                elif action == "restore" and t.deleted:
                    t.deleted, t.updated_at = False, _now()
                    count += 1
                elif action == "done" and not t.done and not t.deleted:
                    t.done, t.updated_at = True, _now()
                    count += 1
                elif action == "undo" and t.done and not t.deleted:
                    t.done, t.updated_at = False, _now()
                    count += 1
                elif action == "purge" and t.deleted:
                    self._todos.remove(t)
                    count += 1
            self._save()
        return count

    # ---------- 统计 ----------

    def stats(self) -> dict:
        with self._lock:
            items = list(self._todos)
        now = datetime.now()
        active = [t for t in items if not t.deleted and not t.done]
        done = [t for t in items if not t.deleted and t.done]
        trash = [t for t in items if t.deleted]

        due_soon: list[Todo] = []  # 24 小时内即将截止(未完成)
        overdue = 0
        for t in active:
            due = parse_due(t.due_at)
            if due is None:
                continue
            remaining = due - now
            if remaining < timedelta(0):
                overdue += 1
            elif remaining <= timedelta(hours=24):
                due_soon.append(t)

        due_soon.sort(key=lambda t: t.due_at)
        return {
            "total": len(active) + len(done),
            "active": len(active),
            "done": len(done),
            "trash": len(trash),
            "overdue": overdue,
            "due_soon": [t.to_dict() for t in due_soon],
        }
