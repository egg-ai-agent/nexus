#!/usr/bin/env bash
set -Eeuo pipefail

phase='host inputs'
trap 'printf "::error title=Offline viewer rehearsal::%s failed (line %s, exit %s).\n" "$phase" "$LINENO" "$?" >&2' ERR

if [[ $# != 2 || ! -f "$1" || -L "$1" || ! -d "$2" || -L "$2" ]]; then
  echo 'Usage: rehearse-offline-viewer.sh <locally built viewer .deb> <existing private output directory>' >&2
  exit 1
fi
if [[ $(uname -s) != Linux || $(uname -m) != x86_64 ]]; then
  echo 'Use a disposable Linux amd64 runner with Docker.' >&2
  exit 1
fi

archive=$(realpath -- "$1")
output=$(realpath -- "$2")
if [[ $(stat -c '%u:%a' -- "$output") != "$(id -u):700" ]]; then
  echo 'Use an output directory owned by the current user with mode 700.' >&2
  exit 1
fi
destination="$output/viewer-offline-rehearsal"
if [[ -e "$destination" || -L "$destination" ]]; then
  echo 'An offline rehearsal already exists at the destination.' >&2
  exit 1
fi
scratch=$(mktemp -d "$output/.viewer-offline.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
mkdir "$scratch/downloads"
install -m 0644 -- "$archive" "$scratch/seed.deb"
cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.."

image=docker.io/library/ubuntu:24.04
phase='Ubuntu image pull and digest verification'
docker pull --platform linux/amd64 "$image"
base=$(docker image inspect --format '{{index .RepoDigests 0}}' "$image")
[[ $base =~ ^(docker.io/library/)?ubuntu@sha256:[a-f0-9]{64}$ ]]
printf '%s\n' "$base" | tee "$scratch/base-image.txt"

phase='APT archive download'
docker run --rm --pull=never --platform linux/amd64 --interactive \
  --mount "type=bind,src=$scratch,dst=/work" "$base" bash -se <<'DOWNLOAD'
set -E
trap 'printf "::error title=Ubuntu archive download::Container command at line %s exited %s.\n" "$LINENO" "$?" >&2' ERR
export LC_ALL=C
sha256sum /var/lib/dpkg/status > /work/base-status.sha256
apt-get -o APT::Update::Error-Mode=any update
mkdir -p /tmp/viewer-cache/partial
apt-get --assume-yes --download-only --no-install-recommends --no-remove \
  -o Dir::Cache::archives=/tmp/viewer-cache install /work/seed.deb
sha256sum --check /work/base-status.sha256
(cd /var/lib/apt/lists && sha256sum -- *_InRelease) > /work/ubuntu-indices.sha256
install -m 0644 /work/seed.deb /work/downloads/nexus-local-viewer.deb
for archive in /tmp/viewer-cache/*.deb; do
  if [[ -f "$archive" ]] && ! cmp --silent -- /work/seed.deb "$archive"; then
    install -m 0644 -t /work/downloads -- "$archive"
  fi
done
DOWNLOAD

phase='archive inventory'
if ! npm run --silent prepare:viewer-archives -- "$scratch/downloads" "$scratch/artifacts" > "$scratch/inventory.log" 2>&1; then
  cat "$scratch/inventory.log"
  count=$(find "$scratch/downloads" -maxdepth 1 -name '*.deb' -type f -printf . | wc -c)
  reason=$(grep -E '^(Too many Debian archives|Download directory must|Cannot read an amd64|A Debian package has no safe|Archive names must identify unique|The amd64 Nexus viewer archive|Dependency lock exceeds|Cannot prepare the archive inventory)' "$scratch/inventory.log" | tail -n 1 || true)
  printf '::error title=Offline archive inventory::%s archives. %s\n' "$count" "${reason:-See the inventory command output.}" >&2
  exit 1
fi
cat "$scratch/inventory.log"

phase='network-disabled verification container'
docker run --rm --pull=never --platform linux/amd64 --network none --interactive \
  --mount "type=bind,src=$scratch/artifacts,dst=/archives,readonly" \
  --mount "type=bind,src=$scratch/base-status.sha256,dst=/base-status.sha256,readonly" \
  --env "NEXUS_NODE_VERSION=$(cat .nvmrc)" "$base" bash -se <<'OFFLINE'
set -E
phase='baseline package status'
trap 'printf "::error title=Ubuntu offline install::%s failed (line %s, exit %s).\n" "$phase" "$LINENO" "$?" >&2' ERR
export LC_ALL=C DEBIAN_FRONTEND=noninteractive
sha256sum --check /base-status.sha256
mkdir /tmp/no-sources
printf '#!/bin/sh\nexit 101\n' > /usr/sbin/policy-rc.d
chmod 0755 /usr/sbin/policy-rc.d
# Let APT acquire the explicit local files. The fresh container has no
# package sources or network, independently of APT's acquisition flags.
apt=(apt-get --no-install-recommends --no-remove
  -o Dir::Etc::sourcelist=/dev/null -o Dir::Etc::sourceparts=/tmp/no-sources)

run_apt() {
  if "${apt[@]}" "$@" > /tmp/apt-operation.log 2>&1; then
    cat /tmp/apt-operation.log
  else
    local result=$?
    cat /tmp/apt-operation.log
    awk '/^(E: |dpkg: error)/ && ++errors <= 6 {
      line = substr($0, 1, 240); gsub(/%/, "%25", line); gsub(/\r/, "%0D", line);
      print "::error title=Offline APT::" line;
    }' /tmp/apt-operation.log >&2
    return "$result"
  fi
}

phase='incomplete closure rejection'
if "${apt[@]}" --simulate install /archives/nexus-local-viewer.deb > /tmp/incomplete-plan 2>&1; then
  echo '::error::The incomplete bundle unexpectedly resolved.' >&2
  exit 1
fi
grep -F 'unmet dependencies' /tmp/incomplete-plan

phase='complete closure resolution'
run_apt --simulate install /archives/*.deb
phase='offline installation and exact package versions'
run_apt --assume-yes install /archives/*.deb
run_apt check
for archive in /archives/*.deb; do
  expected=$(dpkg-deb --show --showformat='${Package}\t${Version}\t${Architecture}\n' "$archive")
  name=${expected%%$'\t'*}
  actual=$(dpkg-query --show --showformat='${Status}\t${Package}\t${Version}\t${Architecture}\n' "$name")
  test "$actual" = "install ok installed"$'\t'"$expected"
done

phase='packaged runtime and linked libraries'
runtime=/opt/nexus/viewer
test "$("$runtime/bin/node" --version)" = "v$NEXUS_NODE_VERSION"
mpv --version
ldd "$runtime/bin/node" > /tmp/viewer-linked-libraries
ldd "$runtime/node_modules/electron/dist/electron" >> /tmp/viewer-linked-libraries
if grep -F 'not found' /tmp/viewer-linked-libraries; then
  awk '/=> not found/ { print "::error title=Missing viewer runtime library::" $1 }' /tmp/viewer-linked-libraries
  exit 1
fi

phase='no-change reapply'
sha256sum /var/lib/dpkg/status > /tmp/installed-status.sha256
"${apt[@]}" --simulate install /archives/*.deb > /tmp/reapply-plan
if grep -E '^(Inst|Conf|Remv|Purg) ' /tmp/reapply-plan; then exit 1; fi
run_apt --assume-yes install /archives/*.deb
sha256sum --check /tmp/installed-status.sha256
OFFLINE

phase='publish rehearsal evidence'
rm -rf -- "$scratch/downloads" "$scratch/seed.deb" "$scratch/inventory.log"
mv --no-clobber --no-target-directory -- "$scratch" "$destination"
test ! -e "$scratch"
echo 'Offline install and no-change reapply passed on the recorded Ubuntu base.'
