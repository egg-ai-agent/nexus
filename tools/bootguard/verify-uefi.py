"""Provision and boot an encrypted test root in isolated QEMU UEFI guests."""

import json
import re
import shutil
import socket
import subprocess
import sys
import time
from pathlib import Path
from typing import BinaryIO

LOCKED = "SYSTEM VOLUME LOCKED"
REJECTED = "USB KEY NOT ACCEPTED"
UNLOCKED = "NEXUS LUKS2 MAPPING OPEN"
ROOT_READY = "NEXUS ENCRYPTED ROOT USERSPACE"
PROVISIONED = "NEXUS ENCRYPTED FIXTURE ROOT PROVISIONED"
ENFORCED = "NEXUS SECURE BOOT ENFORCED"


def connect(path: str, guest: subprocess.Popen[bytes]) -> socket.socket:
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline and guest.poll() is None:
        client = socket.socket(socket.AF_UNIX, socket.SOCK_STREAM)
        try:
            client.connect(path)
            client.settimeout(8)
            return client
        except OSError:
            client.close()
            time.sleep(0.1)
    raise RuntimeError("Cannot connect to the private QEMU monitor")


def command(stream: BinaryIO, execute: str, arguments: dict[str, str]) -> None:
    stream.write(json.dumps({"execute": execute, "arguments": arguments}).encode() + b"\n")
    stream.flush()
    while True:
        line = stream.readline()
        if not line:
            raise RuntimeError("QEMU closed the monitor")
        reply = json.loads(line)
        if "error" in reply:
            raise RuntimeError(f"QEMU rejected {execute}: {reply['error']}")
        if "return" in reply:
            return


def wait_for(
    marker: str, guest: subprocess.Popen[bytes], timeout: int = 35, *, pattern: re.Pattern[str] | None = None,
) -> str:
    deadline = time.monotonic() + timeout
    log_path = Path("serial.log")
    while time.monotonic() < deadline and guest.poll() is None:
        if log_path.exists():
            output = log_path.read_text(errors="replace")
            matched = marker in output if pattern is None else pattern.search(output) is not None
            if matched:
                return output
            if any(value in output for value in ("NEXUS FIXTURE DRIVER FAILED", "NEXUS FAILED CLOSED", "Kernel panic - not syncing")):
                raise RuntimeError(f"Guest failed before {marker}")
        time.sleep(0.2)
    raise RuntimeError(f"Guest did not reach {marker}")


def rehearse(kernel: str, *, preinserted: bool, provision: bool = False, tampered: bool = False) -> None:
    # Each scenario must start with a fresh firmware state and serial log.
    Path("serial.log").unlink(missing_ok=True)
    Path("qmp.sock").unlink(missing_ok=True)
    shutil.copyfile("/usr/share/OVMF/OVMF_VARS_4M.fd" if provision else "enrolled.fd", "vars.fd")
    firmware = "OVMF_CODE_4M.fd" if provision else "OVMF_CODE_4M.secboot.fd"
    options = [
        "qemu-system-x86_64", "-machine", "q35,accel=tcg,smm=on", "-cpu", "max",
        "-m", "768M", "-display", "none", "-serial", "file:serial.log",
        "-monitor", "none", "-nic", "none", "-no-reboot",
        "-qmp", "unix:qmp.sock,server=on,wait=off",
        "-drive", f"if=pflash,format=raw,readonly=on,file=/usr/share/OVMF/{firmware}",
        "-drive", "if=pflash,format=raw,file=vars.fd",
        "-drive", "if=none,id=root,file=root.img,format=raw",
        "-device", "virtio-blk-pci,drive=root,addr=0x5,serial=NEXUS-FIXTURE-ROOT",
        "-device", "qemu-xhci,id=usb,addr=0x7",
    ]
    if provision:
        options += ["-kernel", kernel, "-initrd", "provision.gz", "-append", "console=ttyS0,115200 loglevel=4"]
    else:
        esp = "tampered.esp" if tampered else "trusted.esp"
        options += [
            "-global", "driver=cfi.pflash01,property=secure,value=on",
            "-drive", f"if=none,id=esp,file={esp},format=raw,readonly=on",
            "-device", "virtio-blk-pci,drive=esp,addr=0x6,bootindex=1",
        ]
    for credential in ("wrong", "valid"):
        options += ["-drive", f"if=none,id={credential},file={credential}.img,format=raw,readonly=on"]
    if preinserted:
        options += ["-device", "usb-storage,drive=valid,bus=usb.0,id=valid-key"]
    guest = subprocess.Popen(options, stdin=subprocess.DEVNULL)
    try:
        if tampered:
            # OVMF reports the EFI error on the ESP boot entry itself; a
            # timeout, no bootable device, or an unrelated error is not proof.
            denial = re.compile(r"BdsDxe: failed to load Boot[^\r\n]*?/Pci\(0x6,0x0\): (?:Access Denied|Security Violation)")
            output = wait_for("firmware rejection of the tampered ESP", guest, pattern=denial)
            if any(marker in output for marker in ("NEXUS UEFI FIXTURE", ENFORCED, UNLOCKED, ROOT_READY)):
                raise RuntimeError("The tampered UKI reached guest code")
            print("UEFI rejected a UKI with a modified signed command line despite a valid USB key.")
            return
        if preinserted:
            output = wait_for(PROVISIONED if provision else ROOT_READY, guest, timeout=90)
            if "NEXUS UEFI FIXTURE" not in output or UNLOCKED not in output:
                raise RuntimeError("Guest did not reach encrypted root via UEFI")
            if not provision:
                if ENFORCED not in output:
                    raise RuntimeError("Cold unlock did not use enforced Secure Boot")
                print("UEFI guest verified Secure Boot and entered encrypted userspace with a pre-inserted key and no input.")
            return
        with connect("qmp.sock", guest) as client, client.makefile("rwb") as stream:
            json.loads(stream.readline())
            command(stream, "qmp_capabilities", {})
            output = wait_for(LOCKED, guest, timeout=90)
            if ENFORCED not in output or UNLOCKED in output or ROOT_READY in output:
                raise RuntimeError("Guest did not reach the locked state with Secure Boot enforced")
            command(stream, "device_add", {"driver": "usb-storage", "drive": "wrong", "bus": "usb.0", "id": "wrong-key"})
            rejected = wait_for(REJECTED, guest)
            if UNLOCKED in rejected or ROOT_READY in rejected:
                raise RuntimeError("Guest opened the volume using an invalid key")
            command(stream, "device_del", {"id": "wrong-key"})
            command(stream, "device_add", {"driver": "usb-storage", "drive": "valid", "bus": "usb.0", "id": "valid-key"})
            output = wait_for(ROOT_READY, guest)
            if output.count("NEXUS UEFI FIXTURE") != 1 or UNLOCKED not in output:
                raise RuntimeError("Valid hot-plug did not reach encrypted userspace within the initial boot")
            print("UEFI guest stayed locked without a key, rejected a wrong key and entered encrypted userspace after valid hot-plug.")
    finally:
        guest.terminate()
        try:
            guest.wait(timeout=5)
        except subprocess.TimeoutExpired:
            guest.kill()
            guest.wait()
        if Path("serial.log").exists():
            print(Path("serial.log").read_text(errors="replace"))


if __name__ == "__main__":
    try:
        rehearse(sys.argv[1], preinserted=True, provision=True)
        rehearse(sys.argv[1], preinserted=False)
        rehearse(sys.argv[1], preinserted=True)
        rehearse(sys.argv[1], preinserted=True, tampered=True)
    except (OSError, RuntimeError, ValueError) as error:
        print(f"::error title=BootGuard UEFI rehearsal::{error}", file=sys.stderr)
        trace = Path("serial.log")
        if trace.is_file():
            serial = re.sub(r"\x1b\[[0-?]*[ -/]*[@-~]", "", trace.read_text(errors="replace"))
            excerpt = serial.replace("%", "%25").replace("\r", "").splitlines()[-16:]
            print("::error title=BootGuard guest serial::" + "%0A".join(excerpt)[-1800:], file=sys.stderr)
        sys.exit(1)
