# 宁渡 · 心理健康 AI 助手

基于 Vue 3 + TypeScript + Vite 的心理健康对话应用，包含**用户端**（AI 对话、情绪花园、知识文章）与**管理端**（数据分析、咨询记录、内容管理、情绪日志）。

## 快速开始

```bash
npm install
npm run dev        # 本地开发，/api 代理到后端服务
npm run typecheck  # 类型检查
npm run build      # 生产构建
```

本地开发时 `/api` 由 Vite proxy 转发到 `http://159.75.169.224:1235`（见 `vite.config.ts`）。

## 技术栈

Vue 3（Composition API / `<script setup>`）、TypeScript、Vite、Pinia、Vue Router 4、Axios、Element Plus、ECharts、`@microsoft/fetch-event-source`、WangEditor。

## 目录结构

```
src/
├─ api/                 # frontend.ts / admin.ts / permission.ts
├─ router/index.ts      # 常量路由 + 权限树动态注册 + 导航守卫
├─ stores/
│  ├─ chat.ts           # 会话、消息、SSE 流式、持久化、首字计时
│  ├─ permission.ts     # 权限树生成的管理端菜单
│  └─ admin.ts          # 侧边栏折叠状态
├─ utils/request.ts     # 拦截器、单飞刷新、队列重放、有限重试
├─ components/          # 布局 / Markdown 渲染 / 富文本编辑器等
└─ views/               # 用户端与管理端页面

## 页面截图

将截图放到 `docs/` 后在此插入（示例，需自行补图）：

```markdown
![AI 对话页](docs/chat.png)
![管理端首页](docs/dashboard.png)
```