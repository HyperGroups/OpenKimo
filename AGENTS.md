# OpenKimo — Notes for agents and automation

This file is for **AI coding agents** and **CI/automation** that work on this repository. It encodes context that is easy to miss from file layout alone.

## What this repo is

- **OpenKimo** ships a **containerized gateway** (`kimi-gateway`) plus **per-session sandboxes**. The gateway embeds **Kimi Code CLI** as a Python tree under `kimi-cli/` (import path `kimi_cli`).
- **Docker Compose** entry: `docker-compose.yml`. The `gateway` service builds from `Dockerfile.gateway` and uses image `ghcr.io/j0x7c4/kimi-agent-gateway` (tag from `KIMI_IMAGE_TAG`, default `latest`).

## Critical: `kimi-cli/web/src/lib` must exist

The web UI lives in `kimi-cli/web/`. Imports like `@/lib/utils` resolve to **`kimi-cli/web/src/lib/`**.

That directory must contain at least:

| Path | Role |
|------|------|
| `src/lib/utils.ts` | `cn()`, `shortenTitle()`, etc. (Tailwind / shadcn helpers) |
| `src/lib/auth.ts` | Session token helpers (`getAuthToken`, `getAuthHeader`, URL token handling) |
| `src/lib/apiClient.ts` | Thin client wiring OpenAPI-generated APIs with auth middleware |
| `src/lib/version.ts` | Exposes CLI version (aligns with Vite `__KIMI_CLI_VERSION__`) |
| `src/lib/api/` | **Generated** OpenAPI TypeScript client (`openapi-generator`, `typescript-fetch`) |

Without `src/lib`, **`npm run build`** in `kimi-cli/web` fails with **`TS2307`** (cannot find `@/lib/...`). The **`Dockerfile.gateway` web-builder stage fails** for the same reason.

### Why clones sometimes lacked `src/lib`

The repository root **`.gitignore`** used an unqualified pattern **`lib/`**. In Git ignore rules, that matches a directory named `lib` **anywhere**, including **`kimi-cli/web/src/lib`**. Files under that tree were therefore **never tracked**, even if present on a developer machine.

**Fix for the repo:** only ignore project-root Python-style lib dirs, e.g. **`/lib/`** and **`/lib64/`**, **not** every `**/lib/` (or add explicit negation rules for `kimi-cli/web/src/lib/` if you keep a broad pattern).

### How to restore or refresh `src/lib`

1. **Copy from upstream Kimi CLI**  
   Sync `web/src/lib` from the official **`MoonshotAI/kimi-cli`** tree (or a local sibling checkout of kimi-cli). OpenKimo’s `kimi-cli` subtree is intended to stay compatible with that layout.

2. **Regenerate only the API client** (when OpenAPI changed)  
   From `kimi-cli/web`:
   - `npm run generate` runs `scripts/generate-api.sh`, which pulls **`/openapi.json`** from a running gateway by default ([`kimi-cli/web/scripts/generate-api.sh`](kimi-cli/web/scripts/generate-api.sh)).
   - The repo also commits [`kimi-cli/web/openapi.json`](kimi-cli/web/openapi.json); adapt the script or invoke `openapi-generator` against that file if no server is up.

[`kimi-cli/web/tsconfig.app.json`](kimi-cli/web/tsconfig.app.json) excludes `src/lib/api` from some checks (`exclude`), but the **files must exist** on disk for `npm run build`.

## Gateway image build (local)

```bash
docker build -f Dockerfile.gateway \
  -t ghcr.io/j0x7c4/kimi-agent-gateway:latest \
  -t kimi-agent-gateway:latest .

# or
docker compose build gateway
```

Runtime entrypoint: [`scripts/start-gateway.sh`](scripts/start-gateway.sh); listens on **`5494`** by default (`KIMI_WEB_PORT`).

## Sandbox session volume (gateway in Docker + `docker.sock`)

Child sandbox containers need `-v HOST_PATH:GUEST_PATH` paths that resolve on the **Docker host**. A relative **`KIMI_SESSION_DATA_DIR`** inside the gateway (e.g. `./data/sessions`) is **not** the same directory as Compose’s bind mount to `/data/sessions`; sandboxes could get an empty mount, **`load_session_by_id`** returns nothing, and the worker exits with **code 1** after `"Connecting to session..."`.

**Prefer** letting the gateway resolve the host bind source via **`/proc/self/mountinfo`** for **`KIMI_SHARE_DIR`** (implemented in [`kimi-cli/src/kimi_cli/web/runner/container.py`](kimi-cli/src/kimi_cli/web/runner/container.py)). You can still set an absolute host **`KIMI_SESSION_DATA_DIR`** if required.

## Agent execution (`Shell` tool vs “only write files”)

Kimi **`Shell`** runs arbitrary commands inside the sandbox; by default (**`default_yolo = false`** in `data/sessions/config.toml`) each run goes through **approval** (YOLO auto-approve is off). The **`Write`/file tools can succeed** while **`Shell`** appears “stuck” or the model refuses with “please run locally”—that is consistent with approvals not being granted, or with the assistant choosing not to call **`Shell`**.

- **Interactive UI**: Approve Shell requests when prompted.
- **`KIMI_DEFAULT_YOLO`**: Gateway and sandbox inherit this env; when set to `true`, [`apply_kimi_web_env_overrides`](kimi-cli/src/kimi_cli/config.py) forces **`default_yolo = true`** so tools auto-approve (use **only** in isolated/trusted setups). Compose default is `false` (see **`docker-compose.yml`**).

Rebuild **both** gateway and sandbox images after changing **`kimi-cli`** so workers pick up **`apply_kimi_web_env_overrides`**.

## Sandbox image must match gateway `kimi-cli` (DashScope / 401 symptoms)

Wire **sessions run `kimi_cli` inside the sandbox** (`SANDBOX_IMAGE`; default **`ghcr.io/j0x7c4/kimi-agent-sandbox:latest`**), which **embeds** `kimi-cli/src/` **at sandbox image build time**. The gateway image rebuild alone does **not** update GHCR-hosted sandbox binaries you may still be pulling.

If chat returns OpenAI-shaped **`401` / `incorrect_api_key`** with a valid **DashScope** key despite a fixed gateway, **rebuild the sandbox image** from this repo so workers include the same `kimi-cli` fixes (env-based `load_config`, `resolve_openai_compat_base_url_env`, session bind paths, etc.):

```bash
./scripts/build-sandbox-image.sh
# or: docker build -f Dockerfile.sandbox -t ghcr.io/j0x7c4/kimi-agent-sandbox:latest .
```

**Compose:** `docker-compose.yml` does **not** inject a default **`OPENAI_BASE_URL=https://api.openai.com/v1`** into containers (avoids poisoning DashScope-only `.env`). Use OpenAI official only when you **explicitly** set `OPENAI_BASE_URL` in `.env`.

## `Dockerfile.gateway` and shim package metadata

The image installs `kimi-cli` **from source** under `/app/src` and registers a minimal **`.dist-info`** directory so **`importlib.metadata.version("kimi-cli")`** works. The directory name (**`kimi_cli-<version>.dist-info`**) and **`METADATA`** `Version:` line must stay aligned with **[`kimi-cli/pyproject.toml`](kimi-cli/pyproject.toml)** `project.version`. If versions drift, fix the Dockerfile shim or bump `pyproject.toml` consistently.

## Where else to read

| Doc | Contents |
|-----|----------|
| [`docs/deployment-fixes.md`](docs/deployment-fixes.md) | Container/Kimi migration fixes (Docker CLI arch, volumes, static path, gateway token warnings, etc.) |
| [`docs/openkimo-dev-troubleshooting.md`](docs/openkimo-dev-troubleshooting.md) | CN: dual `kimi-cli` trees, Docker build proxy, sandbox vs gateway rebuilds, DashScope `function.arguments`, Web UI **`ReadMediaFile`/生成的图片**，浏览器扩展噪声，Cursor 路径混淆 |
| [`kimi-cli/AGENTS.md`](kimi-cli/AGENTS.md) | Kimi Code CLI internals (Soul, Wire, tools, MCP) |

**Triage heuristic for agents:** If CI or Docker reports TypeScript **`@/lib/*`** missing, check **`.gitignore`** and the **presence of `kimi-cli/web/src/lib`** before changing `Dockerfile.gateway` or dependencies. If chat fails right after **“Connecting to session…”** with gateway logs **`Process exited with 1`** and sandbox startup text on stderr, verify **session bind mounts** for nested `docker run` (see above).
