# syntax=docker/dockerfile:1

ARG NODE_IMAGE=node:24-bookworm-slim
ARG PYTHON_IMAGE=python:3-bookworm
ARG GO_IMAGE=golang:bookworm
ARG UV_IMAGE=ghcr.io/astral-sh/uv:latest

FROM ${PYTHON_IMAGE} AS python
FROM ${GO_IMAGE} AS go
FROM ${UV_IMAGE} AS uv

FROM ${NODE_IMAGE} AS base
ENV CI=true
ENV PNPM_HOME="/pnpm"
ENV GOPATH="/home/node/go"
ENV PATH="/home/node/.local/bin:$GOPATH/bin:/usr/local/go/bin:$PNPM_HOME:$PATH"
WORKDIR /app
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.json vitest.config.ts ./
COPY apps/agent/package.json apps/agent/package.json
COPY packages/cron/package.json packages/cron/package.json
RUN pnpm install --frozen-lockfile

FROM deps AS build
COPY . .
RUN pnpm build

FROM base AS runtime
ENV NODE_ENV=production
ENV SHELL_RAINING_PORT=3457
COPY --from=python /usr/local /usr/local
COPY --from=go /usr/local/go /usr/local/go
COPY --from=uv /uv /uvx /usr/local/bin/
RUN apt-get update \
  && apt-get install -y --no-install-recommends \
    ca-certificates \
    coreutils \
    curl \
    fd-find \
    file \
    findutils \
    git \
    git-lfs \
    gzip \
    jq \
    libbz2-1.0 \
    libdb5.3 \
    libexpat1 \
    libffi8 \
    libgdbm6 \
    liblzma5 \
    libncursesw6 \
    libreadline8 \
    libsqlite3-0 \
    libssl3 \
    openssh-client \
    procps \
    ripgrep \
    sudo \
    tar \
    unzip \
    xz-utils \
    zlib1g \
  && ln -s /usr/bin/fdfind /usr/local/bin/fd \
  && ln -s /usr/local/go/bin/go /usr/local/bin/go \
  && ln -s /usr/local/go/bin/gofmt /usr/local/bin/gofmt \
  && python -m pip install --no-cache-dir pipx \
  && mkdir -p /home/node/.local/bin /home/node/go \
  && chown -R node:node /home/node/.local /home/node/go \
  && printf 'export GOROOT=/usr/local/go\nexport GOPATH="${GOPATH:-$HOME/go}"\ncase ":$PATH:" in *":$HOME/.local/bin:"*) ;; *) PATH="$HOME/.local/bin:$PATH" ;; esac\ncase ":$PATH:" in *":$GOPATH/bin:"*) ;; *) PATH="$GOPATH/bin:$PATH" ;; esac\nexport PATH\n' > /etc/profile.d/shellraining-toolchain.sh \
  && printf 'node ALL=(ALL) NOPASSWD:ALL\n' > /etc/sudoers.d/node \
  && chmod 0440 /etc/sudoers.d/node \
  && rm -rf /var/lib/apt/lists/*
COPY --from=build --chown=node:node /app /app
USER node
EXPOSE 3457
CMD ["pnpm", "start"]
