#!/usr/bin/env bash
# Installs git/curl/ca-certificates and static Docker CLI in the gateway image.
# Separate script so Dockerfile stays POSIX/bash-safe (dash may reject $(( )) in RUN lines).

set -euo pipefail

unset HTTP_PROXY HTTPS_PROXY ALL_PROXY http_proxy https_proxy all_proxy NO_PROXY no_proxy

printf 'Acquire::Retries "5";\n' >/etc/apt/apt.conf.d/80-retries

success=0
for attempt in 1 2 3 4 5; do
  if apt-get -o Acquire::http::Proxy= -o Acquire::https::Proxy= update \
    && apt-get -o Acquire::http::Proxy= -o Acquire::https::Proxy= install -y --no-install-recommends \
      git curl ca-certificates; then
    success=1
    break
  fi
  echo "apt attempt ${attempt}/5 failed (retry after cleaning lists)..."
  apt-get clean || true
  rm -rf /var/lib/apt/lists/*
  sleep "$((attempt * 10))"
done

if [[ "${success}" -ne 1 ]]; then
  echo >&2 "apt-get failed after retries"
  exit 1
fi

rm -rf /var/lib/apt/lists/*

DOCKER_ARCH="$(dpkg --print-architecture)"
if [[ "${DOCKER_ARCH}" == "arm64" ]]; then
  DOCKER_ARCH="aarch64"
elif [[ "${DOCKER_ARCH}" == "amd64" ]]; then
  DOCKER_ARCH="x86_64"
fi

curl -fsSL "https://download.docker.com/linux/static/stable/${DOCKER_ARCH}/docker-27.3.1.tgz" |
  tar xz -C /tmp --strip-components=1 docker/docker
mv /tmp/docker /usr/local/bin/docker
chmod +x /usr/local/bin/docker
