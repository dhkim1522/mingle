# GitHub Actions runner for the private repository. Each container has its own ports and its own Docker,
# so several jobs can run side by side. See README.md.
FROM node:24-bookworm-slim@sha256:115c0283a4266dd3efe6c0cd3841738842d8fd66fb8b4fd2eebbaee2ff7d27b8 AS node

FROM ubuntu:24.04
ARG RUNNER_VERSION=2.339.1
ARG RUNNER_SHA256=e281e58381a03c67a5f4387b0323ac57c879e24872a46e14570b1ef0690f49d0
ARG PLAYWRIGHT=1.66.0
ENV DEBIAN_FRONTEND=noninteractive LANG=C.UTF-8 TZ=UTC
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates curl git gh jq zip unzip xz-utils zstd sudo \
    procps iproute2 iptables python3 python3-venv openssl tini \
    docker.io docker-buildx docker-compose-v2 \
  && rm -rf /var/lib/apt/lists/*
# Only for the browser packages below. Each job sets up its own Node.
COPY --from=node /usr/local/bin/node /usr/local/bin/node
COPY --from=node /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/npm
RUN node /usr/local/lib/node_modules/npm/bin/npx-cli.js --yes playwright@${PLAYWRIGHT} install-deps chromium webkit \
  && rm -rf /var/lib/apt/lists/* /root/.npm
RUN useradd --create-home --shell /bin/bash --groups docker runner \
  && echo 'runner ALL=(ALL) NOPASSWD:ALL' > /etc/sudoers.d/runner
WORKDIR /opt/runner
RUN curl -fsSL -o /tmp/runner.tar.gz \
    "https://github.com/actions/runner/releases/download/v${RUNNER_VERSION}/actions-runner-linux-arm64-${RUNNER_VERSION}.tar.gz" \
  && echo "${RUNNER_SHA256}  /tmp/runner.tar.gz" | sha256sum -c - \
  && tar -xzf /tmp/runner.tar.gz \
  && rm /tmp/runner.tar.gz \
  && ./bin/installdependencies.sh \
  && chown -R runner:runner /opt/runner \
  && rm -rf /var/lib/apt/lists/*
COPY start.sh clean.sh /
RUN echo ACTIONS_RUNNER_HOOK_JOB_STARTED=/clean.sh > .env
VOLUME /var/lib/docker
ENTRYPOINT ["tini", "-g", "--", "/start.sh"]
