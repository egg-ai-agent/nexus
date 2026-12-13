# Intel i5-6500: non-destructive Ubuntu live-USB discovery

Purpose: collect Phase 0 hardware evidence and establish a Phase 2/3 test
environment. This run does not authorize installation or partition changes.

## Before boot

1. Back up the existing OS and owner data; confirm recovery media and any disk
   encryption recovery key are available offline. Record that restore was
   checked, but do not record keys, serials, or personal data.
2. Obtain the official Ubuntu 24.04 LTS **amd64 desktop** live image from
   [Ubuntu Releases](https://releases.ubuntu.com/24.04/) and verify its checksum
   against Ubuntu's authenticated checksum list. Use an already prepared,
   dedicated live USB; preparing one overwrites that USB and is a separate
   owner action. Unplug other removable drives.
3. Follow [Ubuntu's live-session guide](https://ubuntu.com/tutorials/try-ubuntu-before-you-install)
   for the boot menu and choose the USB’s UEFI entry.
   Do not change SATA mode, Secure Boot, or permanent boot order just to make
   the test pass. Choose **Try Ubuntu**, never **Install Ubuntu**.
4. Do not open internal volumes in the file manager, run repair tools, change
   firmware, or request erasure. If an internal disk appears mounted or swap
   is active on it, stop and investigate rather than collecting further data
   under a write-free assumption.

## Collect evidence from the live session

Run from a terminal. Review/redact output before sharing it; omit identifying
device names, addresses, mount paths, serial numbers and EDID details that
aren't needed.

```sh
uname -m
cat /etc/os-release
lscpu
free -h
lsblk -o NAME,TYPE,SIZE,MODEL,TRAN,RO,MOUNTPOINTS
findmnt -rn -o SOURCE,TARGET,FSTYPE
swapon --show
lspci -nnk | grep -A3 -Ei 'VGA|Display|Audio|Ethernet|Network'
```

| Check | Record and expected result |
|---|---|
| Boot and storage | UEFI/legacy selection, time to usable desktop, RAM detected, USB capacity, internal drives by model/capacity, and that the internal disks were not used for mounts/swap. An i5-6500 is expected; record the observed hardware. |
| Display and GPU | Kernel driver, observed monitor mode, refresh rate, desktop session type, and whether text and screen edges are visible at 1920×1080. Record output from `vainfo` only if available; otherwise GPU decode profiles remain unverified. |
| Audio | Device and selected output via Sound settings. Play the original fixture or test tone and record audible left/right and mute/unmute over the intended output. |
| Input | Confirm keyboard, wired remote or receiver pairing only as applicable. Capture which controls work and any repeated/stuck events. Do not claim PDP compatibility without testing the actual device. |
| Network | Observe adapter/driver and link in desktop settings. Offline discovery is valid; any LAN test is limited to owner-approved connectivity, not VPN isolation. |
| Playback | If mpv and tooling are already available in the live session, use the [native smoke probe](native-playback-smoke.md) with an original fixture. Separately observe audio, subtitles, and focus handoff. A missing tool or failed check is an open item, not a reason to install to internal storage. |

## Exit

Shut down the live session before removing the USB, then boot the original OS
and confirm it remains usable. Report pass/fail/not run for each row and list
remaining verification. Report any unexpected use of an internal disk. Do not
advance to installation, security acceptance, or any irreversible action
from this report alone.
