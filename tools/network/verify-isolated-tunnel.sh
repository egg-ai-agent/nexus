#!/usr/bin/env bash
# Root is used only inside an already isolated disposable GitHub runner lab.
set -euo pipefail
umask 077
trap 'printf "::error title=Tunnel fixture::Lab failed at line %s (exit %s).\n" "$LINENO" "$?" >&2' ERR
if [[ $# != 0 || ${GITHUB_ACTIONS:-} != true || ${NEXUS_NETWORK_CI:-} != 1 || $EUID != 0 ]]; then
  echo 'Use the dedicated disposable Ubuntu CI network rehearsal.' >&2
  exit 1
fi
if [[ /proc/1/ns/net -ef /proc/self/ns/net || /proc/1/ns/mnt -ef /proc/self/ns/mnt
  || $(ip -o link show | wc -l) != 1 || $(ip -o link show dev lo | wc -l) != 1 ]]; then
  echo 'Run in a fresh unshared network namespace with only loopback.' >&2
  exit 1
fi

scratch=$(mktemp -d)
capture_pid=
cleanup() {
  if [[ -n $capture_pid ]]; then kill -INT "$capture_pid" 2>/dev/null || :; wait "$capture_pid" || :; fi
  for namespace in worker underlay peer; do ip netns delete "$namespace" 2>/dev/null || :; done
  rm -rf -- "$scratch"
}
trap cleanup EXIT
mkdir -p /run/netns
mount -t tmpfs tmpfs /run/netns
for ns in worker underlay peer; do
  ip netns add "$ns"
  ip -n "$ns" link set lo up
done
ip link add outer type veth peer name remote
ip link set outer netns underlay
ip link set remote netns peer
ip -n underlay addr add 198.18.0.1/30 dev outer
ip -n peer addr add 198.18.0.2/30 dev remote
# The fixture's outer transport is IPv4-only; IPv6 attempts originate in
# the worker rather than from automatic IPv6 discovery on the lab cable.
ip netns exec underlay sysctl -qw net.ipv6.conf.outer.disable_ipv6=1
ip netns exec peer sysctl -qw net.ipv6.conf.remote.disable_ipv6=1
ip -n underlay link set outer up
ip -n peer link set remote up

wg genkey > "$scratch/client"
wg genkey > "$scratch/server"
client_public=$(wg pubkey < "$scratch/client")
server_public=$(wg pubkey < "$scratch/server")
# The socket stays in the underlay when the client interface is moved.
ip -n underlay link add wg0 type wireguard
ip -n underlay link set wg0 netns worker
ip -n peer link add wg0 type wireguard
ip netns exec worker wg set wg0 private-key "$scratch/client" listen-port 51901 \
  peer "$server_public" allowed-ips 0.0.0.0/0 endpoint 198.18.0.2:51902
ip netns exec peer wg set wg0 private-key "$scratch/server" listen-port 51902 \
  peer "$client_public" allowed-ips 10.119.0.1/32
ip -n worker addr add 10.119.0.1/30 dev wg0
ip -n peer addr add 10.119.0.2/30 dev wg0
ip -n worker link set wg0 up
ip -n peer link set wg0 up
ip -n worker route add default dev wg0
ip netns exec worker nft -f - <<'NFT'
table inet nexus_fixture {
  chain input {
    type filter hook input priority filter; policy drop;
    iifname "lo" accept
    iifname "wg0" meta nfproto ipv4 accept
  }
  chain output {
    type filter hook output priority filter; policy drop;
    oifname "lo" accept
    oifname "wg0" meta nfproto ipv4 accept
  }
  chain forward {
    type filter hook forward priority filter; policy drop;
  }
}
NFT
[[ $(ip -n worker -o link show | wc -l) == 2 ]]

ip netns exec underlay tcpdump -Z root -i outer -U -w "$scratch/underlay.pcap" 'ip or ip6' 2>"$scratch/capture.log" &
capture_pid=$!
for attempt in {1..50}; do
  if grep -Fq 'listening on outer' "$scratch/capture.log"; then break; fi
  kill -0 "$capture_pid"
  sleep 0.1
done
grep -Fq 'listening on outer' "$scratch/capture.log"
ip netns exec worker ping -n -c 2 -W 3 10.119.0.2

must_fail_ping() {
  if ip netns exec worker ping -n -c 1 -W 1 "$@"; then
    echo 'A packet unexpectedly reached its destination under failure injection.' >&2
    exit 1
  fi
}

# Loss of the tunnel peer must not cause use of the clear underlay.
ip netns exec peer nft -f - <<'NFT'
table inet silent_peer {
  chain input {
    type filter hook input priority filter; policy accept;
    iifname "remote" udp dport 51902 drop
  }
}
NFT
ip -n peer link delete wg0
must_fail_ping 10.119.0.2
must_fail_ping 198.18.0.2
ip -n worker route del default
must_fail_ping 198.18.0.2
ip -n worker link delete wg0
must_fail_ping 10.119.0.2
must_fail_ping -6 2001:db8::53
ip netns exec worker python3 - <<'PY'
import errno
import socket
with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as probe:
    try:
        probe.sendto(b"nexus-synthetic-resolver-probe", ("198.18.0.2", 53))
    except OSError as exc:
        if exc.errno != errno.ENETUNREACH:
            raise
    else:
        raise SystemExit("The worker still has a route to an off-tunnel resolver")
PY

kill -INT "$capture_pid"
wait "$capture_pid"
capture_pid=
grep -Eq '^0 packets dropped by kernel' "$scratch/capture.log" || { cat "$scratch/capture.log"; exit 1; }
tunnel='udp and ((src host 198.18.0.1 and src port 51901 and dst host 198.18.0.2 and dst port 51902) or (src host 198.18.0.2 and src port 51902 and dst host 198.18.0.1 and dst port 51901))'
tcpdump -nn -r "$scratch/underlay.pcap" "$tunnel" > "$scratch/expected"
tcpdump -nn -r "$scratch/underlay.pcap" "not ($tunnel)" > "$scratch/unexpected"
test -s "$scratch/expected"
if [[ -s "$scratch/unexpected" ]]; then
  echo 'Unexpected IP frames on the synthetic underlay:'
  head -n 5 "$scratch/unexpected"
  exit 1
fi
printf 'Isolated underlay capture saw %s WireGuard packets and no unexpected IP packets.\n' "$(wc -l < "$scratch/expected")"
