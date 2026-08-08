# 待办清单 · Todo List

一款使用 Python Flask 开发的待办事项管理软件。现代简洁的界面,丰富的动效,支持数据持久化、回收站还原、批量操作、24 小时临近截止提醒与桌面悬浮窗。

## 功能

### 基础功能
- ✅ 添加待办:标题 + 截止时间(可选备注、颜色标记)
- ✅ 删除待办:移入回收站,可还原或彻底删除
- ✅ 编辑待办:修改标题、截止时间、备注、颜色
- ✅ 标记完成 / 取消完成
- ✅ 查看全部待办(全部 / 进行中 / 已完成 / 回收站 四个视图)

### 加分功能
- ✨ **AI 智能解析**:输入"明天下午3点交房租 红色"这类自然语言,AI 自动解析成标题/截止时间/颜色/备注,预览确认后添加
- 🧩 **AI 任务拆解**:输入"准备面试"这样的大目标,AI 拆成 3-8 个可立即执行的子任务,可勾选后批量添加
- 💾 **数据持久化**:JSON 文件存储,原子写入(先写临时文件再替换),关闭软件数据不丢失
- ⏰ **24 小时临期提醒**:即将截止的事项高亮显示并实时倒计时,逾期标红
- 🗂️ **颜色标记分类**:红 / 橙 / 黄 / 绿 / 蓝 / 紫 / 灰 七种颜色
- ☑️ **批量操作**:多选模式支持批量完成、取消完成、删除、还原、彻底删除
- ↩️ **还原功能**:软删除实现回收站,删除后可还原;删除操作附带"撤销"toast
- 🔍 **搜索与筛选**:按标题 / 备注实时搜索,支持按视图、颜色筛选
- 🪟 **桌面悬浮窗**:独立小窗口常驻展示即将截止事项,每 30 秒自动刷新
- ✨ **Liquid Glass UI**:visionOS 风格玻璃拟态设计,两档圆角规范(rounded-2xl/rounded-full),支持深色/浅色模式切换(自动记忆),丰富物理动效
- 📝 **信纸黄基准配色**:暖黄信纸色系整体设计,卡片式布局(AI 拆解大卡片 / 添加与 AI 解析卡片),双端响应式适配
- 🕘 **起止时间**:每个待办可自定义开始时间与截止时间,列表徽标区分显示
- 🎨 **UI 与动效**:卡片入场/滑出动画、勾选打勾动画、数字跳动、漂浮背景光斑、悬浮窗渐入等
- 📊 顶部统计卡片:进行中 / 已完成 / 24h 内到期 / 已逾期 实时统计

## 技术栈

- Python 3.11+ / Flask
- uv 环境管理
- 原生 HTML / CSS / JS(无前端框架),RESTful JSON API

## 快速开始

```bash
uv sync            # 安装依赖
uv run todo-app    # 启动,默认 http://localhost:5000
```

### AI 功能配置(可选)

在项目根目录放一个 `api_key.key` 文件,内容为 DeepSeek API 密钥
(去 https://platform.deepseek.com 获取)。放置后 AI 解析/拆解按钮自动出现。

- 默认模型: `deepseek-v4-flash`(可在 `src/todo_app/llm.py` 中修改 `MODEL` / `BASE_URL`,支持任意 OpenAI 兼容接口)
- 未配置密钥时,AI 按钮隐藏,其余功能完全不受影响
- 密钥文件已加入 `.gitignore`,不会提交到仓库

其他启动方式:

```bash
uv run flask --app src.todo_app run        # flask 命令
PORT=8000 uv run todo-app                  # 自定义端口
FLASK_DEBUG=0 uv run todo-app              # 关闭调试模式
```

浏览器打开 http://localhost:5000 即可使用;点击顶部「悬浮窗」按钮可打开独立小窗。

## 项目结构

```
.
├── pyproject.toml          # uv 项目配置
├── MISSION.md              # 项目开发题说明
├── data/                   # 运行时数据(已 gitignore)
│   └── todos.json          # 待办数据(JSON 持久化)
└── src/todo_app/
    ├── __init__.py         # Flask 应用:REST API + 页面路由
    ├── store.py            # 数据层:模型 + JSON 原子持久化 + 软删除
    ├── templates/
    │   ├── index.html      # 主页面
    │   └── mini.html       # 悬浮窗页面
    └── static/
        ├── css/style.css   # 设计系统与动效
        └── js/app.js       # 主页面交互
        └── js/mini.js      # 悬浮窗交互
```

## API 一览

| 方法 | 路径 | 说明 |
| --- | --- | --- |
| GET | `/api/todos?filter=&q=&color=` | 列表(视图/搜索/颜色) |
| POST | `/api/todos` | 新建 `{title, due_at, note, color}` |
| PUT | `/api/todos/<id>` | 更新字段 |
| DELETE | `/api/todos/<id>` | 删除(回收站内再删=彻底删除) |
| POST | `/api/todos/<id>/toggle` | 完成 / 取消完成 |
| POST | `/api/todos/<id>/restore` | 从回收站还原 |
| POST | `/api/todos/batch` | 批量 `{ids, action}` action: delete/restore/done/undo/purge |
| GET | `/api/stats` | 统计:进行中/已完成/回收站/逾期/24h 内到期 |
| GET | `/api/ai/status` | AI 是否已配置 |
| POST | `/api/ai/parse` | AI 解析/拆解 `{text, mode: todo\|split}` |

统一响应格式:`{"ok": true, "data": ...}` 或 `{"ok": false, "error": "..."}`。

## 设计说明

- **软删除**:删除不直接清除数据,而是打上 `deleted` 标记进入回收站,可随时还原;在回收站内再次删除才会彻底清除。
- **原子写入**:持久化采用「写临时文件 → os.replace 原子替换」,避免进程中断导致 JSON 文件写一半损坏;文件损坏时有自动备份兜底。
- **排序**:进行中事项按截止时间升序(无截止时间的排最后),已完成事项排在后面;回收站按删除时间倒序。
- **时区约定**:截止时间由用户按本地时间填写(`datetime-local`),后端原样存储、不做时区换算,避免跨时区误解。
- **XSS 防护**:前端渲染用户输入前统一 HTML 转义。

## Git 提交记录

开发过程采用 Git 版本管理,分阶段提交(初始化 → 数据层 → API → 前端 → 悬浮窗 → 文档)。
