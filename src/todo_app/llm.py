"""LLM 集成(最简方案):调用 DeepSeek API 做待办解析与任务拆解。

设计要点:
- 密钥从项目根目录 api_key.key 读取(文件不入 git)。
- 统一走 OpenAI 兼容协议,换供应商只需改 BASE_URL / MODEL。
- system prompt 注入当前时间,模型才能把"明天下午3点"转成具体时间。
- response_format=json_object 强制 JSON 输出,代码层再做二次校验。
- AI 不可用时抛 LLMError,由路由层转成可读错误,不影响手动功能。
"""

from __future__ import annotations

import json
from datetime import datetime
from pathlib import Path

from openai import OpenAI

# 项目根目录 = src/todo_app 的上上级
ROOT = Path(__file__).resolve().parent.parent.parent
KEY_FILE = ROOT / "api_key.key"

BASE_URL = "https://api.deepseek.com"
MODEL = "deepseek-v4-flash"
TIMEOUT = 20.0  # 秒


class LLMError(Exception):
    """LLM 调用失败(无密钥/网络/超时/解析失败)。"""


def _read_key() -> str:
    if not KEY_FILE.exists():
        raise LLMError("未找到 api_key.key,请把 DeepSeek API 密钥放在项目根目录")
    key = KEY_FILE.read_text(encoding="utf-8").strip()
    if not key:
        raise LLMError("api_key.key 为空,请填入 DeepSeek API 密钥")
    return key


def is_configured() -> bool:
    try:
        return bool(_read_key())
    except LLMError:
        return False


def _client() -> OpenAI:
    return OpenAI(api_key=_read_key(), base_url=BASE_URL, timeout=TIMEOUT)


def _now_hint() -> str:
    """给模型的时间上下文,例如: 当前时间 2026-08-08 18:00(星期六)"""
    now = datetime.now()
    week = "一二三四五六日"[now.weekday()]
    return f"当前时间:{now.strftime('%Y-%m-%d %H:%M')}(星期{week})。请基于此把相对时间(如'明天下午3点')换算成绝对时间。"


def chat_json(system: str, user: str) -> dict:
    """调用模型并解析 JSON 输出。解析失败抛 LLMError。"""
    try:
        resp = _client().chat.completions.create(
            model=MODEL,
            messages=[
                {"role": "system", "content": system},
                {"role": "user", "content": user},
            ],
            response_format={"type": "json_object"},
            temperature=0.2,
        )
    except Exception as e:  # openai 库各类网络/鉴权错误
        raise LLMError(f"LLM 调用失败:{e}") from e

    content = resp.choices[0].message.content or ""
    try:
        return json.loads(content)
    except json.JSONDecodeError:
        raise LLMError("模型输出不是合法 JSON,请重试") from None


# ---------- 业务提示词 ----------

_PARSE_SYSTEM = (
    "你是待办事项解析助手。用户会输入一句待办描述,你要把它解析成一个 JSON 对象。\n"
    "字段说明:\n"
    '- "title": 事项标题,去掉时间词,简洁具体(必填,非空字符串)\n'
    '- "start_at": 开始时间,格式 YYYY-MM-DDTHH:MM(如 2026-08-09T09:00);无法确定则空字符串 ""\n'
    '- "due_at": 截止时间,格式 YYYY-MM-DDTHH:MM(如 2026-08-09T15:00);无法确定则空字符串 ""\n'
    '- "note": 备注,补充说明;没有则空字符串 ""\n'
    '- "color": 颜色标记,只能是 "" 或 red/orange/yellow/green/blue/purple/gray 之一;无法判断则 ""\n'
    "规则:只输出一个 JSON 对象,不要输出任何其他文字。\n"
    "{now}"
)

_SPLIT_SYSTEM = (
    "你是任务拆解助手。用户输入一个较大的目标,你要把它拆成 3~8 个可立即执行的小任务。\n"
    "输出 JSON 对象:{{\"summary\":\"目标概述\",\"tasks\":[任务数组]}}\n"
    "每个任务:{{\"title\":\"标题(动词开头,具体可执行)\",\"start_at\":\"开始时间 YYYY-MM-DDTHH:MM 或空串\",\"due_at\":\"截止时间 YYYY-MM-DDTHH:MM,无法确定则空串\",\"note\":\"为什么做/注意点,空串\",\"color\":\"颜色或空串\"}}\n"
    "规则:任务之间要有先后逻辑;拆解要具体到当天就能开始做;只输出 JSON,不要输出其他文字。\n"
    "{now}"
)

_VALID_COLORS = {"", "red", "orange", "yellow", "green", "blue", "purple", "gray"}


def _sanitize_todo(raw: dict) -> dict:
    """清洗/校验单条待办字段,非法值回退默认,不抛错。"""
    title = str(raw.get("title") or "").strip()
    start_at = str(raw.get("start_at") or "").strip()
    if start_at and not _valid_due(start_at):
        start_at = ""
    due_at = str(raw.get("due_at") or "").strip()
    if due_at and not _valid_due(due_at):
        due_at = ""
    color = str(raw.get("color") or "").strip()
    if color not in _VALID_COLORS:
        color = ""
    return {
        "title": title[:120],
        "start_at": start_at,
        "due_at": due_at,
        "note": str(raw.get("note") or "").strip()[:500],
        "color": color,
    }


def _valid_due(s: str) -> bool:
    try:
        datetime.strptime(s, "%Y-%m-%dT%H:%M")
        return True
    except ValueError:
        return False


def parse_todo(text: str) -> dict:
    """自然语言 -> 单个待办字段。"""
    data = chat_json(_PARSE_SYSTEM.format(now=_now_hint()), text)
    if not isinstance(data, dict):
        raise LLMError("模型输出格式异常,请重试")
    result = _sanitize_todo(data)
    if not result["title"]:
        raise LLMError("未能从输入中提取出标题,请补充更明确的描述")
    return result


def split_tasks(text: str) -> list[dict]:
    """大目标 -> 子任务列表。"""
    data = chat_json(_SPLIT_SYSTEM.format(now=_now_hint()), text)
    if not isinstance(data, dict):
        raise LLMError("模型输出格式异常,请重试")
    raw_tasks = data.get("tasks")
    if not isinstance(raw_tasks, list) or not raw_tasks:
        raise LLMError("未能拆解出子任务,请换个说法试试")
    tasks = [_sanitize_todo(t) for t in raw_tasks if isinstance(t, dict)]
    tasks = [t for t in tasks if t["title"]]
    if not tasks:
        raise LLMError("未能拆解出有效子任务,请换个说法试试")
    return tasks[:8]  # 上限 8 条,防止模型一次性输出过多
