# Auto To-do · AI 待办清单

一款使用 **Python Flask** 开发的待办事项管理软件。融合 **AI 智能解析/拆解**、**Liquid Glass 玻璃拟态 UI** 与**信纸黄基准配色**,帮你把模糊想法变成可执行任务、把大目标拆成今日行动。

## ✨ 功能亮点

### 核心功能
- ✅ **添加待办**:标题 + 开始/截止时间 + 备注 + 颜色标记
- ✅ **删除 / 编辑 / 标记完成**:回收站软删除,可一键还原或彻底删除
- ✅ **多视图查看**:全部 / 进行中 / 已完成 / 回收站,支持搜索与颜色筛选

### AI 功能
- ✨ **AI 解析**:输入"明天下午3点交房租 红色标记",AI 自动解析成标题/起止时间/颜色/备注,预览确认后添加
- 🧩 **AI 拆解**:输入"准备后端面试"这样的大目标,AI 拆成 3~8 个可立即执行的子任务,可勾选后批量添加

### 体验与设计
- 💾 **数据持久化**:JSON 文件存储,原子写入,关闭软件数据不丢失
- ⏰ **24h 临期提醒**:即将截止高亮 + 实时倒计时,逾期标红
- 🪟 **桌面悬浮窗**:独立小窗常驻展示即将截止事项,每 30 秒自动刷新
- 🖌️ **Liquid Glass UI**:玻璃拟态 + 两档圆角规范,深色/浅色主题(自动记忆)
- 📝 **信纸黄基准配色**:暖黄信纸色系,卡片式布局,双端响应式适配
- ☑️ **批量操作**:多选支持批量完成/取消/删除/还原

## 🛠 技术栈

- Python 3.11+ / Flask
- uv 环境管理
- DeepSeek API(OpenAI 兼容协议,可切换任意兼容服务)
- 原生 HTML / CSS / JS,零前端依赖

## 🚀 快速开始

```bash
uv sync             # 安装依赖
uv run todo-app     # 启动,默认 http://localhost:13000
```

浏览器打开 http://localhost:13000 即可使用。

其他启动方式:

```bash
uv run flask --app src.todo_app run    # flask 命令
PORT=8080 uv run todo-app              # 自定义端口
FLASK_DEBUG=0 uv run todo-app          # 关闭调试模式
```

### 🤖 AI 功能配置(可选)

在项目根目录放一个 `api_key.key` 文件,内容为 DeepSeek API 密钥
(去 https://platform.deepseek.com 获取)。放置后 AI 解析/拆解按钮自动出现。

- 默认模型: `deepseek-v4-flash`(可在 `src/todo_app/llm.py` 修改 `MODEL` / `BASE_URL`,支持任意 OpenAI 兼容接口)
- 未配置密钥时,AI 按钮自动隐藏,其余功能完全不受影响
- 密钥文件已加入 `.gitignore`,不会提交到仓库

## 📁 项目结构

```
.
├── pyproject.toml          # uv 项目配置
├── MISSION.md              # 项目开发题说明
├── api_key.key             # DeepSeek API 密钥(本地,不入库)
├── data/                   # 运行时数据(已 gitignore)
│   └── todos.json          # 待办数据(JSON 持久化)
└── src/todo_app/
    ├── __init__.py         # Flask 应用:REST API + 页面路由
    ├── store.py            # 数据层:模型 + JSON 原子持久化 + 软删除
    ├── llm.py              # LLM 客户端:AI 解析/拆解(JSON 强制输出 + 校验)
    ├── templates/
    │   ├── index.html      # 主页面(卡片式布局)
    │   └── mini.html       # 悬浮窗页面
    └── static/
        ├── css/style.css   # Liquid Glass 设计系统 + 信纸黄配色
        └── js/app.js       # 主页面交互
        └── js/mini.js      # 悬浮窗交互
```

## 🔌 API 一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/todos?filter=&q=&color=` | 列表(视图/搜索/颜色) |
| POST | `/api/todos` | 新建 `{title, start_at, due_at, note, color}` |
| PUT | `/api/todos/<id>` | 更新字段 |
| DELETE | `/api/todos/<id>` | 删除(回收站内再删=彻底删除) |
| POST | `/api/todos/<id>/toggle` | 完成 / 取消完成 |
| POST | `/api/todos/<id>/restore` | 从回收站还原 |
| POST | `/api/todos/batch` | 批量 `{ids, action}` action: delete/restore/done/undo/purge |
| GET | `/api/stats` | 统计:进行中/已完成/回收站/逾期/24h 内到期 |
| GET | `/api/ai/status` | AI 是否已配置 |
| POST | `/api/ai/parse` | AI 解析/拆解 `{text, mode: todo\|split}` |

统一响应格式:`{"ok": true, "data": ...}` 或 `{"ok": false, "error": "..."}`。

## 🧠 设计说明

- **软删除**:删除不直接清除数据,打上 `deleted` 标记进回收站,可随时还原;回收站内再次删除才彻底清除
- **原子写入**:先写临时文件再 `os.replace` 原子替换,避免进程中断损坏数据;文件损坏时有备份兜底
- **AI 三层保障**:prompt 约束 + `json_object` 协议层 + 代码校验;输出永远先进预览框,用户确认后才写入
- **起止时间**:`start_at` 开始时间 + `due_at` 截止时间,列表徽标区分显示
- **排序**:进行中事项按截止时间升序(无截止的排最后),已完成排后;回收站按删除时间倒序
- **主题切换**:`body.dark-mode` + localStorage 记忆 + 跟随系统偏好

## 🏷 版本

- `v0.1.0` — UI 重构前的稳定版本(含全部基础 + AI + 离线提示)

## 📝 Git 提交记录

开发过程采用 Git 版本管理,按功能分阶段提交(初始化 → 数据层 → API → 前端 → AI → UI 重构 → 布局配色)。
