#!/usr/bin/env bash
# Build the kimi-agent-sandbox image from this repo so session workers use the SAME
# kimi-cli/src as the gateway (DashScope routing, load_config env fallback, etc.).
# Pre-built images from GHCR may lag behind local kimi-cli — rebuild after pulling OpenKimo updates.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
TAG="${SANDBOX_IMAGE:-ghcr.io/j0x7c4/kimi-agent-sandbox:latest}"
echo "Building sandbox image: ${TAG}"
docker build -f Dockerfile.sandbox -t "${TAG}" .
