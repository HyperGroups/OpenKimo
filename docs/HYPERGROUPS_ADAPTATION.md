# OpenKimo × Hypergroups：Raw 方案适配与 KC 可迁移能力

本文定位：**对照** `knowledge_cycles_stitch_001/Raw/` 中的 kimi-cli 三层记忆改造草案，评估其与 **OpenKimo**（网关 + 每会话 Docker 沙箱 + `kimi-cli` 子模块）的适配关系；并列出 **KC 仓库已实现思路** 中可借鉴到本分叉的部分。

**关联草稿**：`Raw/改造方案：kimi-cli Agent 三层记忆系统.md`、`Raw/系统设计-智能体聊天记忆.md`、`docs/memory-and-knowledge-system-design.md`（KC 侧）。

---

## 1. OpenKimo 与 Raw 方案的运行时差异（适配前提）

| 维度 | Raw 草案假设 | OpenKimo 现状 |
|------|----------------|----------------|
| **进程模型** | 单机 `work_dir`，Soul 多 step，Hook/DynamicInjection 每步注入 | 网关 FastAPI + WebSocket；**每个会话一个容器**，Agent 在沙箱内跑 `kimi-cli` |
| **持久化根路径** | `{work_dir}/.kimi/memory/` 与 `sessions/{id}/state.json` | `docker-compose` 将 **`KIMI_SESSION_DATA_DIR`**（默认 `./data/sessions`）挂到网关并映射进沙箱（`KIMI_SHARE_DIR=/data/sessions`），**租户边界需按「用户/会话」显式约定子目录** |
| **注入时机** | `DynamicInjectionProvider` 每 LLM step | 若沿用 kimi-cli Soul：**语义可对齐**；若仅 HTTP 一轮一问：**需在单次请求组装 messages 时合并 Layer 2/3**，而非逐步注入 |
| **Layer 1 知识库** | 本地 markdown 目录合并进 System Prompt | 沙箱内可行；若要与 **KC 正式知识库 / RAG** 一致，需 **网关侧 API 拉取 + 注入**（可选第二阶段） |

**结论**：三层记忆的**概念分层（基准 / 近期 / 会话内）**可直接沿用；**存储实现**应优先落在 **`KIMI_SHARE_DIR` 下的规范子树**（兼容 Raw 目录草案），并与网关「用户隔离」一致。**Hook/DynamicInjection** 取决于上游 `kimi-cli` 是否已合并同类扩展；未合并时在本分叉内实现 **等价单次组装**。

---

## 2. 分层映射（Raw → OpenKimo HG）

| 层 | Raw | OpenKimo HG 建议落点 |
|----|-----|----------------------|
| **L1 持久基准** | `knowledge/` + `highlights.md`，进 System | 沙箱：`…/.kimi/memory/`（与草案一致）；可选网关：**只读 API** 暴露给 Web UI 编辑（Raw 已有 API 草图） |
| **L2 近期对话** | `recent.jsonl`，DynamicInjection | 与 **会话结束摘要任务** 绑定写文件；启动 session 时读入，注入 **system-reminder 或等效 role**（与 kimi-cli 消息管线一致即可） |
| **L3 会话内** | `session_memory` + Memory tool | **SessionState / state.json** 字段 + `remember/recall` 工具；路径需在「每会话独立容器」下仍指向 **当前会话目录**，避免跨会话泄漏 |

**护栏**：多用户 RBAC 下，任何「工作区级」记忆路径必须 **绑定 user_id / workspace_id**，不能只依赖全局 `{work_dir}` 字符串。

---

## 3. 从 `knowledge_cycles_stitch_001` 可参考的应用（思想与节奏，非照搬代码）

KC 文档与实现已经明确了 **HTTP 单次请求** 下的记忆与知识分工，下列可直接作为 **OpenKimo HG 产品与工程准则**：

1. **装配顺序（对齐 KC `memory-and-knowledge-system-design.md` §4）**  
   `system`（含可选静态知识块）→ **可选「系统侧 RAG / 管家上下文」** → **用户记忆层（L-B/L-C 类比）** → **会话内短期（L-A）** → **本轮用户正文**。  
   OpenKimo 侧落地时：静态 Layer1 进 system；L2/L3 放在 **user 侧 hint 或 tool 可见块**，避免与安全策略冲突。

2. **记忆与「正式知识库」分离**  
   KC 强调会话记忆 ≠ 可检索知识库的权威来源。HG 分叉若在后续接 KC API，应保持：**会话 scratch / highlights** 不自动等价于 **KnowledgeBase 文档**，升格需 **显式用户确认或独立流水线**。

3. **缺口清单的工程对应**  
   - **跨会话摘要**：KC 建议 `LONG_TERM` 或专用表；OpenKimo 先做 **文件型 `recent.jsonl`** 即可，日后可加网关 SQLite/Postgres 或与 KC 同步。  
   - **显式 Memory 工具**：KC 建议 REST/内部封装；HG 在 kimi-cli **tool 层**实现 remember/recall，与 Raw 一致。  
   - **可观测性**：KC 使用 Langfuse 等；OpenKimo 可在网关增加 **可选** OTel/Langfuse 环境变量（后续迭代）。

4. **前端与审计**  
   KC 的 Session/Message 与 Agent Bus 双轨；OpenKimo 以 **网关会话 id + 容器** 为主，HG 若暴露记忆 API，建议 **与现有 auth 一致**，避免 Raw 草案里的匿名调试接口。

---

## 4. 推荐实施阶段（本分叉）

| 阶段 | 内容 | 风险 |
|------|------|------|
| **P0** | 在沙箱内固化 `{share}/…/.kimi/memory/` 目录约定；SessionEnd（或网关钩子）写 **recent** 条目；启动读入 | 低 |
| **P1** | SessionState `session_memory` + Memory tool；与 kimi-cli Soul 管线对齐 | 中（依赖上游 API 稳定性） |
| **P2** | Gateway REST：`GET/PUT …/memory/*`（Raw §7）；管理页可选编辑 | 中（鉴权与路径遍历） |
| **P3** | 与 KC 后端同步摘要或偏好（HTTPS outbound） | 高（身份联邦与数据分级） |

---

## 5. 与本仓库分支的关系

- **`hg/openkimo-hypergroups`**：Hypergroups 定制开发与三层记忆相关改动的 **集成分支**（基于上游 OpenKimo `main`）。
- 上游同步：定期 `git fetch` OpenKimo 上游（若配置 `upstream` remote），在 HG 分支合并或变基。

---

## 6. 修订记录

| 版本 | 日期 | 说明 |
|------|------|------|
| 0.1 | 2026-04-28 | 初稿：适配评估 + KC 迁移建议 |
