# 容器化部署问题修复记录

本文档记录在将 kimi-cli 改造为服务器端 Agent 框架（容器化部署）过程中遇到的问题及修复方案。

**相关**：双 `kimi-cli` 目录、镜像构建代理、DashScope `function.arguments`、浏览器噪声与 Cursor 路径困惑等，另见 **[openkimo-dev-troubleshooting.md](./openkimo-dev-troubleshooting.md)**。

## 2026-04-22

### 1. Docker CLI 架构映射错误（Gateway 镜像构建失败）

**问题**：在 ARM64 (Mac M系列) 上构建 Gateway 镜像时，下载 Docker 静态二进制文件报错 404。

**根因**：`dpkg --print-architecture` 返回 `arm64`，但 Docker 下载 URL 使用 `aarch64`。

**修复**：在 `Dockerfile.gateway` 中添加架构映射：

```dockerfile
&& DOCKER_ARCH=$(dpkg --print-architecture) \
&& if [ "$DOCKER_ARCH" = "arm64" ]; then DOCKER_ARCH="aarch64"; fi \
&& curl -fsSL "https://download.docker.com/linux/static/stable/${DOCKER_ARCH}/docker-27.3.1.tgz" \
```

---

### 2. Workspace 本地包未安装（`No module named 'kosong'`）

**问题**：容器启动后报错 `ModuleNotFoundError: No module named 'kosong'`。

**根因**：`pyproject.toml` 使用 uv workspace，但 `uv pip install -r pyproject.toml` 不会自动安装本地 workspace 包。

**修复**：在 Dockerfile 中显式安装 workspace 包：

```dockerfile
RUN uv pip install --system --no-deps \
    ./packages/kosong \
    ./packages/kaos
```

---

### 3. 包元数据缺失（`PackageNotFoundError: No package metadata for kimi-cli`）

**问题**：`importlib.metadata.version("kimi-cli")` 报错，因为源码直接复制到 site-packages 但没有 `.dist-info`。

**修复**：在 Dockerfile 中手动注册元数据：

```dockerfile
RUN mkdir -p /usr/local/lib/python3.12/site-packages/kimi_cli-1.37.0.dist-info \
    && printf 'Name: kimi-cli\nVersion: 1.37.0\n' > .../METADATA \
    && touch .../INSTALLER \
    && touch .../RECORD
```

---

### 4. Docker 卷名称不一致（Session 数据隔离）

**问题**：Gateway 容器和 Sandbox 容器使用不同的 Docker 卷，导致 session 数据不共享。

**根因**：`docker-compose` 默认创建 `<project>_session-data`，但 `container.py` 中使用的是 `session-data`。

**修复**：在 `docker-compose.yml` 中显式命名卷：

```yaml
volumes:
  session-data:
    driver: local
    name: session-data
```

---

### 5. 前端静态文件路径错误（`Not Found`）

**问题**：访问 `http://localhost:5494/` 返回 `{"detail":"Not Found"}`。

**根因**：`Dockerfile.gateway` 把前端构建产物放到 `/app/web/dist/`，但 `app.py` 中 `STATIC_DIR` 指向的是 `.../kimi_cli/web/static/`。

**修复**：修改 Dockerfile 中的 COPY 目标路径：

```dockerfile
COPY --from=web-builder /build/dist /app/src/kimi_cli/web/static
```

---

### 6. KIMI_WEB_SESSION_TOKEN 强制检查导致容器重启循环

**问题**：`.env` 中 token 被注释后，容器不断重启（CrashLoop）。

**根因**：`start-gateway.sh` 中 token 缺失时执行 `exit 1`。

**修复**：将强制退出改为 WARNING（适合本地开发）：

```bash
if [ -z "$KIMI_WEB_SESSION_TOKEN" ]; then
    echo "WARNING: KIMI_WEB_SESSION_TOKEN is not set."
    echo "         Running without authentication - suitable for local development only."
fi
```

---

### 7. FetchURL 频繁 404/403（Bot 检测）

**问题**：Agent 使用 FetchURL 抓取网页时频繁遇到 403 Forbidden 或 404 Not Found。

**根因**：
1. User-Agent 过时（Chrome 91）
2. 缺少现代浏览器请求头（`Accept`, `Sec-Fetch-*` 等）
3. 部分网站（Cloudflare 等）需要 JavaScript 渲染
4. 缺少 `brotli` 导致无法解码 `br` 编码的响应

**修复**：
1. **更新 User-Agent** 到 Chrome 120
2. **添加完整浏览器请求头**：`Accept`, `Accept-Language`, `Sec-Fetch-Dest/Mode/Site/User`, `DNT` 等
3. **Playwright 降级**：遇到 HTTP 403 时自动使用 Playwright + Chromium 无头浏览器抓取
4. **安装 brotli**：在 `Dockerfile.sandbox` 中添加 `brotli` pip 包

```python
_BROWSER_HEADERS = {
    "User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36",
    "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8",
    # ... 其他 Sec-Fetch 头
}
```

---

### 8. 前端构建失败：`Cannot find module '@/lib/...'`（`kimi-cli/web/src/lib` 缺失）

**现象**：在 `kimi-cli/web` 执行 `npm run build`，或构建 `Dockerfile.gateway` 的 web-builder 阶段时，大量 **TS2307**，找不到 `@/lib/utils`、`@/lib/api/*` 等。

**根因**：`@/` 映射到 `kimi-cli/web/src/`。其中 **`src/lib/`** 含手写模块（`utils.ts`、`auth.ts`、`apiClient.ts`、`version.ts`）以及 **OpenAPI 生成的 `src/lib/api/`**。若该目录不存在，构建必失败。

另：仓库根目录 **`.gitignore`** 曾使用无锚定的 **`lib/`**，会匹配仓库内 **任意路径**下名为 `lib` 的目录，导致 **`kimi-cli/web/src/lib/`** 被 Git 忽略、无法提交克隆后缺失。

**修复**：

1. 将忽略规则收窄为仅在仓库根目录的 **`/lib/`**、**`/lib64/`**（或对 `kimi-cli/web/src/lib` 使用 `!` 反选规则）。
2. 从上游 **`kimi-cli`**（如 `MoonshotAI/kimi-cli`）或与本仓库同源的 **`kimi-cli`** 拷贝中同步 **`web/src/lib`** 至本仓库的 **`kimi-cli/web/src/lib`**。
3. 仅重建 API 客户端时：在 `kimi-cli/web` 运行 **`npm run generate`**（需可访问的网关 **`/openapi.json`**，或使用已提交的 **`openapi.json`** 配合 openapi-generator）。

详细说明见仓库根目录 **[`AGENTS.md`](../AGENTS.md)**（面向智能体与自动化）。

---

### 9. 聊天「Connecting to session…」后失败 / Worker 立刻退出码 1

**现象**：WebSocket 已建立，很快报错；网关日志出现 `Process exited with 1:`，其后跟着 `kimi-agent-sandbox` 的 `[1/4]…[4/4]` 启动脚本输出（该脚本大量写到 **stderr**，易与 Python 报错混在一起）。

**根因**：网关容器内通过 **`docker.sock`** 执行 `docker run -v HOST:CONTAINER` 时，`HOST` 必须是 **宿主机** 路径。若 **`KIMI_SESSION_DATA_DIR=./data/sessions`**，会在网关工作目录下解析成错误路径，沙箱挂载到**空目录**，与网关实际使用的 **`/data/sessions`（宿主 `…/OpenKimo/data/sessions`）** 不一致。沙箱内 **`kimi.json` / sessions 缺失** → `load_session_by_id` 失败 → Worker 退出。

**修复**：已在 [`kimi-cli/src/kimi_cli/web/runner/container.py`](kimi-cli/src/kimi_cli/web/runner/container.py) 通过 **`/proc/self/mountinfo`** 推导 **`KIMI_SHARE_DIR`** 对应的宿主机 bind 路径；仍可手动设置绝对路径 **`KIMI_SESSION_DATA_DIR`**。

---

### 10. 仅百炼 Key 仍报 `401 incorrect_api_key`（网关已修复）

**现象**：DashScope API Key 有效，`GET /api/config`、网关内 `curl` 百炼均正常，但**会话里聊天**仍返回 OpenAI 风格的 401。

**常见根因**：

1. **沙箱镜像未随仓库更新**  
   聊天 Worker 跑在 **sandbox 容器**（`SANDBOX_IMAGE`），其中的 `kimi-cli` 是 **镜像构建时**打进 `Dockerfile.sandbox` 的。仅从 GHCR **拉取的预构建沙箱**，可能不包含你本地/当前分支里刚改的 **`kimi_cli` 代码**（`load_config` 环境回退、`resolve_openai_compat_base_url_env` 等）。  
   **处理**：在项目根目录执行  
   `./scripts/build-sandbox-image.sh`  
   或：`docker build -f Dockerfile.sandbox -t ghcr.io/j0x7c4/kimi-agent-sandbox:latest .`，再建新会话验证。

2. **`docker-compose` 曾默认注入 `OPENAI_BASE_URL=api.openai.com`**  
   与「仅填百炼、OPENAI_* 留空」的意图冲突，污染环境变量。**现 compose 已对 `OPENAI_BASE_URL` 使用空默认**；使用 OpenAI 官方时请在 `.env` **显式**写 `OPENAI_BASE_URL=https://api.openai.com/v1`。  
   修改 compose 后需 **`docker compose up -d --force-recreate gateway`**。

---

### 11. 「能写文件但 Agent 不运行 Shell / 像不能执行代码」

**现象**：会话里可以生成或修改文件，但运行 `python xxx.py`、安装依赖等不执行，或模型只说「请在本机运行」。

**常见根因**：

1. **`default_yolo = false`（默认）**  
   **`Shell`** 工具每次执行前要走 **审批**；未在 Web UI 批准时，命令不会跑。写文件类工具与 Shell 的审批是分开的。
2. **`KIMI_DEFAULT_YOLO` 未开启**  
   在隔离/自用环境可设 **`KIMI_DEFAULT_YOLO=true`**（**`docker-compose.yml`** 已透传），会在加载 `config.toml` 后由 **`apply_kimi_web_env_overrides`** 将 **`default_yolo`** 置为 `true`，等价于自动批准（**仅建议在可信、隔离环境使用**）。
3. **沙箱镜像过旧**  
   若改过 **`kimi-cli/src/kimi_cli/config.py`**，须 **重建 sandbox 镜像** 并重新拉取/打 tag，否则 worker 仍用旧逻辑。

---

## 架构变更摘要

### 新增文件
- `src/kimi_cli/web/runner/container.py` — ContainerRunner 实现
- `Dockerfile.gateway` — Gateway 容器镜像
- `Dockerfile.sandbox` — Sandbox 容器镜像
- `docker-compose.yml` — 编排配置
- `scripts/start-gateway.sh` — Gateway 启动脚本
- `scripts/start-sandbox.sh` — Sandbox 启动脚本

### 修改文件
- `src/kimi_cli/web/runner/__init__.py` — 导出 ContainerRunner
- `src/kimi_cli/web/app.py` — 集成容器模式
- `src/kimi_cli/tools/web/fetch.py` — 增强抓取能力
- `docker-compose.yml` — 显式卷命名
