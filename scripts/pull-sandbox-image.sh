#!/usr/bin/env bash
# 单独拉取 Session 沙箱镜像（compose 中无此 service，首次用 OpenKimo 对话/建会话前建议执行一次）
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="${1:-$ROOT/.env}"
IMAGE="ghcr.io/j0x7c4/kimi-agent-sandbox:latest"
if [ -f "$ENV_FILE" ]; then
  line="$(grep -E '^SANDBOX_IMAGE=' "$ENV_FILE" | tail -1 || true)"
  if [ -n "${line:-}" ]; then
    IMAGE="$(echo "$line" | cut -d= -f2- | tr -d '\r')"
  fi
fi
echo "Pulling sandbox image: $IMAGE"
docker pull "$IMAGE"
echo "Done."
