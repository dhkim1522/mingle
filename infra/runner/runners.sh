#!/usr/bin/env bash
# 비공개 저장소의 검사를 돌리는 로컬 러너를 관리한다. 사용: infra/runner/runners.sh up|down|status|remove
set -euo pipefail
cd "$(dirname "$0")"

repo=dhkim1522/mingle
count=${MINGLE_RUNNERS:-2}
profile=mingle-ci
dk() { docker --context "colima-$profile" "$@"; }

# The token works for one hour and only for registering. It is not stored.
register() {
  local known
  known=$(gh api "repos/$repo/actions/runners?per_page=100" --jq '.runners[].name')
  if dk exec "$1" test -f /opt/runner/.runner; then
    ! grep -qx "$1" <<< "$known" || return 0
    # GitHub forgets a runner that stayed away for 14 days.
    dk exec "$1" sh -c 'cd /opt/runner && rm -f .runner .credentials .credentials_rsaparams'
    dk restart "$1" > /dev/null
  fi
  gh api --method POST "repos/$repo/actions/runners/registration-token" --jq .token |
    dk exec --interactive --user runner --env HOME=/home/runner "$1" bash -c 'read -r token
      ./config.sh --unattended --replace --url "$0" --name "$1" --labels mingle --token "$token"' \
      "https://github.com/$repo" "$1"
}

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
    else
      dk run --detach --name "$name" --hostname "$name" --privileged --restart unless-stopped \
        --shm-size 1g --volume "$name:/var/lib/docker" mingle-runner > /dev/null
    fi
    register "$name"
  done
  sleep 5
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
