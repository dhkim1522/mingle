#!/usr/bin/env bash
# 비공개 저장소의 검사를 돌리는 로컬 러너를 관리한다. 사용: infra/runner/runners.sh up|down|status|remove
set -euo pipefail
cd "$(dirname "$0")"

repo=dhkim1522/mingle
count=${MINGLE_RUNNERS:-3}
profile=mingle-ci
dk() { docker --context "colima-$profile" "$@"; }

up() {
  # A pull request from a stranger could run its code here, so a public repository is refused.
  [ "$(gh api "repos/$repo" --jq .private)" = true ] ||
    { echo '저장소가 비공개일 때만 러너를 연결합니다.' >&2; exit 1; }
  # No folder of this computer is shared with the virtual machine.
  colima status "$profile" > /dev/null 2>&1 ||
    colima start "$profile" --cpus 6 --memory 12 --disk 40 --mount none --activate=false
  dk build --tag mingle-runner .
  for i in $(seq "$count"); do
    name=mingle-runner-$i
    if dk container inspect "$name" > /dev/null 2>&1; then
      dk start "$name" > /dev/null
      continue
    fi
    dk create --interactive --name "$name" --hostname "$name" --privileged --restart unless-stopped \
      --shm-size 1g --env "REPOSITORY=https://github.com/$repo" \
      --volume "$name:/var/lib/docker" mingle-runner > /dev/null
    gh api --method POST "repos/$repo/actions/runners/registration-token" --jq .token |
      dk start --interactive --attach "$name" > /dev/null 2>&1 &
  done
  sleep 20
  status
}

status() {
  dk ps --all --filter name=mingle-runner- --format '{{.Names}}\t{{.Status}}'
  gh api "repos/$repo/actions/runners" --jq '.runners[] | [.name, .status, .busy] | @tsv'
}

case ${1:-} in
  up) up ;;
  status) status ;;
  # Jobs wait in the queue until the runners are back.
  down) colima stop "$profile" ;;
  remove)
    gh api "repos/$repo/actions/runners" --jq '.runners[] | select(.name | startswith("mingle-runner-")) | .id' |
      while read -r id; do gh api --method DELETE "repos/$repo/actions/runners/$id"; done
    colima delete "$profile" --data --force
    ;;
  *) sed -n 2p "$0"; exit 1 ;;
esac
