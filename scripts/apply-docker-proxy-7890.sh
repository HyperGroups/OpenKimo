#!/usr/bin/env bash
# 为 dockerd 配置 HTTP/HTTPS 代理（默认 127.0.0.1:7890），并可选拉取沙箱镜像。
# Clash 若在 Windows 宿主机，请设置环境变量后执行，例如:
#   export PROXY_HOST=192.168.176.1   # 常见为 /etc/resolv.conf 里 nameserver
#   bash scripts/apply-docker-proxy-7890.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PROXY_HOST="${PROXY_HOST:-127.0.0.1}"
PROXY_PORT="${PROXY_PORT:-7890}"
PROXY_URL="http://${PROXY_HOST}:${PROXY_PORT}"

DROPIN_DIR="/etc/systemd/system/docker.service.d"
DROPIN_FILE="${DROPIN_DIR}/http-proxy.conf"

echo "Will configure Docker daemon proxy: $PROXY_URL"
echo "Requires sudo to write ${DROPIN_FILE} and restart docker."
sudo mkdir -p "$DROPIN_DIR"
sudo tee "$DROPIN_FILE" >/dev/null <<EOF
[Service]
Environment="HTTP_PROXY=${PROXY_URL}"
Environment="HTTPS_PROXY=${PROXY_URL}"
Environment="NO_PROXY=localhost,127.0.0.1,::1"
EOF

sudo systemctl daemon-reload
sudo systemctl restart docker

echo "Docker restarted. Pulling sandbox image..."
docker pull ghcr.io/j0x7c4/kimi-agent-sandbox:latest

echo "Pulling gateway image (optional refresh)..."
docker pull ghcr.io/j0x7c4/kimi-agent-gateway:latest || true

echo "Done. Restart OpenKimo: cd \"$ROOT\" && docker compose up -d gateway"
