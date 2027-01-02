#!/usr/bin/env bash
# Runs before every job. A job can leave its database behind, above all when it is cancelled, and the next
# one would then meet taken ports or an old password. This Docker belongs to this runner alone.
set -euo pipefail
docker ps --all --quiet | xargs --no-run-if-empty docker rm --force --volumes > /dev/null
docker volume prune --all --force > /dev/null
docker network prune --force > /dev/null
docker image prune --force > /dev/null
docker builder prune --force --keep-storage 4GB > /dev/null 2>&1
