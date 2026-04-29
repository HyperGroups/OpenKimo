#!/usr/bin/env bash
# Build the kimi-agent-sandbox image from this repo so session workers use the SAME
# kimi-cli/src as the gateway (DashScope routing, load_config env fallback, etc.).
# Pre-built images from GHCR may lag behind local kimi-cli — rebuild after pulling OpenKimo updates.
#
# Proxy during build (apt / pip / playwright):
#   - 127.0.0.1 inside a build container is not the host unless you use Linux + real "docker build --network host".
#   - DOCKER_BUILD_HTTP_PROXY=http://host.docker.internal:PORT — Docker Desktop resolves this to the real host
#     (do NOT set DOCKER_BUILD_ADD_HOST_GATEWAY_MAP unless you know you need it).
#   - --add-host host.docker.internal:host-gateway maps the name to docker0 (often 172.17.0.1). If your proxy only
#     listens on 127.0.0.1 on the host, connecting via 172.17.0.1:PORT → "connection refused"; fix: enable
#     «Allow LAN» / bind HTTP proxy to 0.0.0.0 in Clash, or set DOCKER_BUILD_ADD_HOST_GATEWAY_MAP=0 (default) and
#     use plain host.docker.internal so Docker Desktop routing works.
#   - Pure Linux Docker (no Desktop) and build fails with «Could not resolve host.docker.internal»:
#     DOCKER_BUILD_ADD_HOST_GATEWAY_MAP=1 plus proxy must accept connections on the bridge/LAN (see above).
#   - DOCKER_BUILD_NETWORK_HOST=1 is only useful on Linux dockerd; Docker Desktop still uses a VM → 127.0.0.1
#     is not your Windows proxy.
#
# No proxy (host + WSL2 均不挂代理): do not set DOCKER_BUILD_HTTP_PROXY; if you ever exported proxy vars, run:
#   unset DOCKER_BUILD_HTTP_PROXY DOCKER_BUILD_HTTPS_PROXY HTTP_PROXY HTTPS_PROXY http_proxy https_proxy ALL_PROXY
#   The script passes empty build-args; Dockerfile unsets per-RUN and uses direct egress for apt/pip.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
cd "$ROOT"
TAG="${SANDBOX_IMAGE:-ghcr.io/j0x7c4/kimi-agent-sandbox:latest}"

_build_http="${DOCKER_BUILD_HTTP_PROXY:-}"
_build_https="${DOCKER_BUILD_HTTPS_PROXY:-}"
_remap="${DOCKER_BUILD_REMAP_LOCALHOST_PROXY:-1}"
_network_host="${DOCKER_BUILD_NETWORK_HOST:-0}"

_extra=()
if [[ "${_network_host}" =~ ^(1|true|yes)$ ]]; then
  _extra+=(--network host)
  # With host networking, localhost in RUN is the actual host → use same HTTP_PROXY as on host (127.0.0.1).
  if [[ -z "${_build_http}" && -n "${HTTP_PROXY:-}" ]]; then
    _build_http="${HTTP_PROXY}"
    _build_https="${_build_https:-${HTTPS_PROXY:-${HTTP_PROXY}}}"
    echo "DOCKER_BUILD_NETWORK_HOST: using HTTP_PROXY from environment for build: ${_build_http}"
  fi
  _remap=0
  echo "docker build --network host (Linux; on Docker Desktop behavior may differ — prefer host.docker.internal if this fails)"
fi

if [[ -z "${_build_http}" && "${_remap}" == "1" && -n "${HTTP_PROXY:-}" ]]; then
  if [[ "${HTTP_PROXY}" =~ ^https?://(127\.0\.0\.1|localhost):([0-9]+) ]]; then
    _port="${BASH_REMATCH[2]}"
    _build_http="http://host.docker.internal:${_port}"
    _build_https="${_build_https:-${_build_http}}"
    echo "Remapped host HTTP_PROXY ${HTTP_PROXY} -> build proxy ${_build_http}"
  fi
fi

# Stale shells often leave DOCKER_BUILD_HTTPS_PROXY=http://127.0.0.1 while HTTP uses host.docker.internal;
# CONNECT-style proxies must use the same host for both — otherwise apt/curl breaks.
if [[ -n "${_build_http}" ]] && [[ "${_build_https}" =~ ^https?://(127\.0\.0\.1|localhost): ]] && [[ ! "${_build_http}" =~ 127\.0\.0\.1|localhost ]]; then
  echo "DOCKER_BUILD_HTTPS_PROXY (${_build_https}) does not reach the Docker host; aligning with HTTP (${_build_http})"
  _build_https="${_build_http}"
fi

# Opt-in ONLY for Linux docker engine builds that cannot resolve host.docker.internal (hurts Docker Desktop —
# Docker Desktop supplies a proper host.docker.internal entry; forcing host-gateway points at docker0 → often
# 172.17.0.1 and clashes with proxies that only bind 127.0.0.1).
if [[ "${_build_http}${_build_https}" =~ host\.docker\.internal ]] && [[ "${DOCKER_BUILD_ADD_HOST_GATEWAY_MAP:-0}" =~ ^(1|true|yes)$ ]]; then
  _extra+=(--add-host "host.docker.internal:host-gateway")
  echo "Using --add-host host.docker.internal:host-gateway (override with DOCKER_BUILD_ADD_HOST_GATEWAY_MAP=0 on Desktop)"
fi

if [[ -n "${_build_http}" ]]; then
  echo "Building with HTTP(S)_PROXY for fetch: HTTP=${_build_http} HTTPS=${_build_https:-${_build_http}}"
fi

docker build "${_extra[@]}" -f Dockerfile.sandbox \
  --build-arg "HTTP_PROXY=${_build_http}" \
  --build-arg "HTTPS_PROXY=${_build_https:-${_build_http}}" \
  -t "${TAG}" .
