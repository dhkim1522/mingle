#!/usr/bin/env bash
# Starts this container's own Docker, registers the runner the first time, then waits for jobs.
set -euo pipefail

rm -f /var/run/docker.pid /run/docker/containerd/containerd.pid
dockerd > /var/log/dockerd.log 2>&1 &
for _ in $(seq 60); do
  docker info > /dev/null 2>&1 && break
  sleep 1
done
docker info > /dev/null

# Without a registration, a command can be run in the same environment to try it.
if [ $# -gt 0 ]; then exec sudo --user runner --set-home --preserve-env=CI "$@"; fi

cd /opt/runner
if [ ! -f .runner ]; then
  # The token works for one hour and only for registering. It is read from standard input, never stored.
  read -r token
  sudo --user runner --set-home ./config.sh --unattended --replace --url "$REPOSITORY" \
    --name "$(hostname)" --labels mingle --token "$token"
fi
exec sudo --user runner --set-home ./run.sh
