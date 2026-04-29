# OpenKimo / kimi-cli 开发与排障备忘

本文档整理本地开发、双仓库布局、Docker 构建与百炼（DashScope）相关问题，便于排查「改错了树」「镜像里仍是旧代码」「代理 / API 报错」等现象。

更多部署史见 **[deployment-fixes.md](./deployment-fixes.md)**；仓库结构与智能体注意事项见根目录 **[AGENTS.md](../AGENTS.md)**。

---

## 1. 两套 `kimi-cli` 目录是否会冲突？

常见布局：

| 路径 | 含义 |
|------|------|
| **`OpenKimo_HG/kimi-cli/`** | **随 OpenKimo 仓库一起的版本**，`Dockerfile.gateway` / `Dockerfile.sandbox` 的 **`COPY kimi-cli/...`** 仅以**本仓库根目录相对路径**为准。 |
| **`~/githubhg/kimi-cli/`**（或其它位置的独立克隆） | **单独的 MoonshotAI/kimi-cli 同源树**，用于本地 CLI、与上游同步等。 |

两者**不会自动同步**。打镜像、跑 Compose **不会**读独立克隆，除非你 **rsync / 复制** 进 `OpenKimo_HG/kimi-cli` 后再构建。

**单一事实来源（打镜像 / 线上行为）**：以 **`OpenKimo_HG`** 内 `kimi-cli/` 为准。

---

## 2. Docker 构建时的 HTTP(S) 代理

### 现象

- `apt-get` / `pip` 尝试连 **`127.0.0.1:7890`** → **Connection refused**
- 或连 **`172.17.0.1:7890`** → refused（代理只在宿主机 **回环** 监听，未开「允许局域网」或未绑定 `0.0.0.0`）

### 说明

- **`docker build` 构建容器里**，`127.0.0.1` **不是**宿主机上的 Clash/V2Ray，除非使用 **`docker build --network host`（仅 Linux dockerd 语义可靠；Docker Desktop 常为 VM，行为不同）**。
- **`host.docker.internal`**：Docker Desktop / WSL 常用于访问宿主机代理；**不要随意**加 `--add-host host.docker.internal:host-gateway`（Linux 上往往指向 **docker0**，会与仅监听回环的代理错位）。脚本 **`scripts/build-sandbox-image.sh`** 中 `DOCKER_BUILD_ADD_HOST_GATEWAY_MAP` 默认关闭，见脚本内注释。

### 无代理直连

宿主机与 WSL 均不挂代理时：**不要**设置 `DOCKER_BUILD_HTTP_PROXY`；并对当前 shell 执行 **`unset HTTP_PROXY HTTPS_PROXY ...`** 后再构建。详见脚本头注释与 **`.env.example`** 中 Sandbox 小节。

---

## 3. 仅重建 Gateway 不够：Sandbox 镜像

- **Gateway** 镜像包含 `kimi-cli/src`（Web、编排逻辑等）。
- **每个会话的 Worker** 跑在 **sandbox 镜像**（`SANDBOX_IMAGE`）里，构建时同样嵌入 **`kimi-cli/src`** 与 **`packages/kosong` 等依赖**。

改过 **`kimi-cli` 或 `packages/kosong`** 后，需 **重建 sandbox 镜像** 并 **新开会话**（旧 session 容器仍为旧层）。说明见 **[AGENTS.md](../AGENTS.md)**「Sandbox image must match gateway」一节与 **[deployment-fixes.md](./deployment-fixes.md)** 第 10 节。

---

## 4. 百炼报错：`function.arguments` 须为 JSON（`-32003`）

### 现象（浏览器 / SessionStream）

```text
InternalError.Algo.InvalidParameter: The "function.arguments" parameter of the code model must be in JSON format.
```

### 根因简述

DashScope 对 **OpenAI 兼容** 路径下 **assistant 消息里的 `tool_calls[].function.arguments`** 校验较严：`None`、空串、非 JSON、双层字符串编码等均可能触发。

### 代码侧

在 **`packages/kosong`** 的 **`OpenAILegacy._convert_message`** 发往 API 前会对 assistant 的 `tool_calls` 做规范化（见 **`kosong/contrib/chat_provider/openai_legacy.py`** 中 **`_normalize_assistant_tool_calls_arguments_for_openai_compat`**）。

**生效条件**：沙箱 / 网关镜像内安装的 **`kosong`** 须包含该改动 → 需 **重建镜像** 并重试会话。

---

## 5. Gateway 与 Compose 中的代理环境变量

若在宿主机 `.env` 中为「本机科学上网」配置了 **`HTTP_PROXY=http://127.0.0.1:7890`**，**网关容器内** 该地址不可用。**`docker-compose.yml`** 曾对 gateway 使用 **显式空值** 覆盖 `HTTP_PROXY` / `HTTPS_PROXY` 等（避免误用宿主机代理）；若你 **必须**让网关走代理，应使用 **容器可达** 的代理地址并自行评估安全性。

---

## 6. 浏览器控制台：哪些可忽略？

以下通常 **与 OpenKimo 应用逻辑无关**：

- **`chrome-extension://invalid/`**、`net::ERR_FAILED`
- **`Unchecked runtime.lastError: The message port closed before a response was received`**

多为浏览器扩展注入页面导致。排障 `SessionStream` / `-32003` / **401** 时请以 **应用自身域名** 下的请求与网关日志为准。

---

## 7. Cursor IDE：为什么聊天里引用的路径像「外部 kimi-cli」？

- 聊天里的 **文件路径** 指向 **磁盘上实际被编辑的那个文件**；若工作区同时打开 **`~/githubhg/kimi-cli`** 与 **`OpenKimo_HG`**，引用会显示你 **当前打开的那份**。
- **`~/.cursor/ide_state.json`** 中的「最近打开」可能长期包含外部路径，**不等于**项目规则要求「只能改外部仓库」。
- **仓库内 `AGENTS.md`** 未规定「打包必须只用独立克隆」；默认应以 **`OpenKimo_HG/kimi-cli`** 与镜像构建为准。

若在 Cursor **User Rules** 中写过自定义指令，需在 **设置中自行搜索**「kimi」「githubhg」等关键字（该内容不一定在 Git 仓库内）。

---

## 8. Web UI：生成的图片不在聊天框里／误用 localhost 链接

### 期望行为

会话里生成的 PNG 等保存在 **`${KIMI_OUTPUT_DIR}`**（沙箱一般为 **`/app/output/`**）后，助手应 **`ReadMediaFile("/app/output/foo.png")`**；工具返回值里的 **`image_url`（常为 data URL）** 会被前端转成 **Tool 区块内的缩略预览**。

### 常见错误（不是「再拼一个网址」）

- **`ReadFile`** 读 `.png` 会报错（仅文本）。
- **`http://localhost:8000/output/...`**：沙箱里 **没有为你在浏览器宿主上提供 HTTP 静态站**（端口也不固定为 8000）；这是无效引导。
- 若曾有一版 **`ReadMediaFile` 在多模模型未勾选 `image_in` 时直接不加载工具**：已通过代码修正为 **仍返回 data URL**，以便 UI 预览；改过 **`read_media.py`** 后需 **重建 sandbox 镜像并重试会话**。

---

## 9. 简短自检清单

| 检查项 | 期望 |
|--------|------|
| 修改是否落在 **`OpenKimo_HG/kimi-cli`**（或 `packages/`）？ | 打镜像前确认 |
| 是否已 **`./scripts/build-sandbox-image.sh`**（及必要时 **`docker compose build gateway`**）？ | 改过 worker / kosong 后必做 |
| 是否 **新 session** 验证？ | 避免旧容器镜像层 |
| DashScope `-32003` 仍出现？ | 确认镜像内 **`openai_legacy.py`** 是否含 normalize；必要时贴完整 `message` |
| 生成图后不显示 | 会话内是否 **`ReadMediaFile`**、`read_media.py` 是否已更新、`SANDBOX` 是否重建 |

---

*文档随排障过程更新；若与源码不一致，以仓库内实现为准。*
