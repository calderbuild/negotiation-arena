# 博弈圆桌 (Negotiation Arena)

你的 SecondMe 分身 vs AI 对手，三轮博弈自动达成共识。

**Live Demo:** https://negotiation-table.vercel.app

## 概述

博弈圆桌是一个 A2A (Agent-to-Agent) 谈判应用。用户通过 SecondMe OAuth 登录后，自己的 AI 分身作为甲方，与 LLM 驱动的乙方进行三轮自动谈判，最终生成结构化的共识分析报告。

### 核心流程

```
SecondMe OAuth 登录 → 设定议题和双方立场 → 三轮自动谈判 → 共识报告
```

- **甲方 (Agent A):** SecondMe Chat API 驱动，代表用户立场
- **乙方 (Agent B):** DeepSeek LLM 驱动，扮演谈判对手
- **谈判策略:** 基于 NeurIPS 2024 LLM-Deliberation 论文的渐进式让步框架

## 功能特性

- SecondMe OAuth 一键登录
- 5 个预设谈判场景（年终奖分配、周末聚餐、项目排期等）
- 实时 SSE 流式对话，思考状态可视化
- 三轮渐进式谈判（R1 阐述立场 → R2 渐进让步 → R3 最终方案）
- 结构化共识报告：收敛度评分、协议条款、双方让步、未解决分歧
- Markdown 富文本渲染

## 技术栈

| 模块 | 技术 |
|------|------|
| 框架 | Next.js 16 + React 19 + TypeScript |
| 样式 | Tailwind CSS v4 |
| 甲方 Agent | SecondMe Chat API (OAuth SSE) |
| 乙方 Agent | DeepSeek LLM (OpenAI-compatible) |
| 实时通信 | Server-Sent Events |
| 部署 | Vercel |

## 快速开始

### 前置条件

- Node.js 22 或更高版本
- SecondMe 开发者账号 ([develop.second.me](https://develop.second.me/))
- LLM API Key (DeepSeek 或兼容 OpenAI 接口的服务)

### 安装

```bash
cd negotiation-table
npm ci
```

### 配置环境变量

```bash
cp .env.example .env.local
```

编辑 `.env.local`：

```env
SECONDME_CLIENT_ID=your-client-id
SECONDME_CLIENT_SECRET=your-client-secret
LLM_API_KEY=your-llm-api-key
LLM_BASE_URL=https://newapi.deepwisdom.ai/v1   # 可选
LLM_MODEL=deepseek-chat                         # 可选
```

### 运行

```bash
npm run dev
```

访问 http://localhost:3000

运行 `npm test` 可复验流式响应、生产构建和登录后的谈判流程。测试使用本地模拟的 SecondMe 和模型响应。

## 项目结构

```
src/
├── app/
│   ├── api/
│   │   ├── auth/          # OAuth 登录/回调/登出/用户信息
│   │   ├── instances/     # SecondMe 实例列表代理
│   │   └── negotiate/     # 创建谈判 + SSE 流
│   ├── negotiate/
│   │   ├── new/           # 创建谈判页
│   │   └── [id]/          # 谈判实时对话页
│   └── page.tsx           # 首页
├── components/            # ChatBubble, ResultCard, MarkdownContent
└── lib/
    ├── auth.ts            # SecondMe OAuth
    ├── negotiation.ts     # 谈判引擎（3 轮对话 + 共识摘要）
    ├── secondme.ts        # SecondMe API 客户端
    ├── llm.ts             # LLM 客户端
    ├── api.ts             # 前端 HTTP/SSE 客户端
    └── types.ts           # TypeScript 类型定义
```

## 架构设计

### 谈判引擎

每轮谈判为两个 Agent 各发言一次，共 3 轮 6 条消息。系统提示词包含轮次策略：

- **第 1 轮:** 阐述核心立场，释放合作信号
- **第 2 轮:** 渐进让步，明确交换条件
- **第 3 轮:** 提出最终方案，超出可接受范围直接同意

立场文本使用 `---BEGIN POSITION---` / `---END POSITION---` 包裹，防止 prompt 注入。

### Serverless 适配

Vercel 函数之间不共享内存。浏览器在 `sessionStorage` 保存服务端签发的加密谈判凭据。服务端校验登录身份、谈判归属和有效期后恢复谈判，并为已完成的对话签发报告凭据。升级前的登录会话和谈判需要重新创建。

SecondMe 访问令牌加密保存在 Vercel Runtime Cache，最长两小时。浏览器的 HttpOnly Cookie 只保存随机会话编号。登出会删除服务端记录；缓存提前清退时，重新登录即可继续使用。

### SSE 事件协议

| 事件 | 说明 |
|------|------|
| `session_info` | 谈判元信息（议题） |
| `status` | Agent 思考状态 |
| `message` | 完整的一轮发言 |
| `summary` | 结构化共识分析 JSON |
| `done` | 谈判结束 |
| `error` | 错误信息 |

## 作者与引用

博弈圆桌由 **Calder（罗林 / Lin Luo）**开发与维护，专注 AI Agent 工程与实证评测。

- 个人主页与技术博客：[https://calderbuild.github.io/](https://calderbuild.github.io/)
- GitHub：[@calderbuild](https://github.com/calderbuild)
- X：[@CalderBuild](https://x.com/CalderBuild)
- LinkedIn：[Lin Luo](https://www.linkedin.com/in/lin-luo-2bb268454/)
- 邮箱：johnrobertdestiny@gmail.com

如需在论文或技术报告中引用本项目，可通过仓库右侧 Cite this repository（`CITATION.cff`）导出，或使用以下 BibTeX：

```bibtex
@software{luo_negotiation_arena_2026,
  author = {Luo, Lin},
  title  = {Negotiation Arena: Agent-to-Agent Negotiation Workspace},
  year   = {2026},
  url    = {https://github.com/calderbuild/negotiation-arena}
}
```

## Calder 的其他开源项目与研究

- [MeetSpot](https://github.com/calderbuild/MeetSpot)：多人会面公平选址 AI Agent，结合几何中心算法与 LLM 约束解析。
- [VibeDoc](https://github.com/calderbuild/VibeDoc)：将模糊产品想法转为 PRD、系统架构图与可执行 Coding Prompt 的开源 Agent。
- [WeFinance](https://github.com/calderbuild/WeFinance)：基于 Vision LLM 的账单结构化抽取与个人理财建议 Agent。
- [AgentCut](https://github.com/calderbuild/agentcut)：六智能体 AI 视频生产流水线（FastAPI SSE + FFmpeg）。
- [QualityAgent（IEEE IRAI 2026）](https://calderbuild.github.io/about/#research)与 [Who Speaks for Whom?](https://calderbuild.github.io/blog/2026/12/12/who-speaks-for-whom-on-behalf-constraints/)：工业缺陷诊断多智能体论文与多方对话约束提取实证研究。

## 许可

MIT
