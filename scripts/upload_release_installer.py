"""Upload the current CNC Costify installer to the VPS with resume support."""

from __future__ import annotations

import hashlib
import json
import os
from pathlib import Path
import shlex
import sys
import time

import paramiko


ROOT = Path(__file__).resolve().parents[1]
PACKAGE = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))
VERSION = ".".join(PACKAGE["version"].split(".")[:2])
LOCAL = ROOT / "release_v5" / f"CNC Costify AI V{VERSION} Setup.exe"
REMOTE_DIR = "/opt/cnc-costify/backend/downloads"
REMOTE_NAME = f"CNC-Costify-AI-V{VERSION}-Setup.exe"
REMOTE = f"{REMOTE_DIR}/{REMOTE_NAME}"
REMOTE_PART = f"{REMOTE}.part"
HOST = os.environ.get("CNC_VPS_HOST", "72.62.254.216")
USER = os.environ.get("CNC_VPS_USER", "root")
KEY_PATH = Path(os.environ.get("CNC_VPS_KEY", "~/.ssh/cnc_vps")).expanduser()
KNOWN_HOSTS = Path(
    os.environ.get("CNC_VPS_KNOWN_HOSTS", "~/.ssh/known_hosts")
).expanduser()
CHUNK_SIZE = 4 * 1024 * 1024
MAX_ATTEMPTS = 8


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as stream:
        for chunk in iter(lambda: stream.read(8 * 1024 * 1024), b""):
            digest.update(chunk)
    return digest.hexdigest()


def connect() -> paramiko.SSHClient:
    if not KNOWN_HOSTS.is_file():
        raise FileNotFoundError(f"SSH known_hosts not found: {KNOWN_HOSTS}")

    client = paramiko.SSHClient()
    client.load_system_host_keys()
    client.load_host_keys(str(KNOWN_HOSTS))
    client.set_missing_host_key_policy(paramiko.RejectPolicy())
    key = paramiko.Ed25519Key.from_private_key_file(str(KEY_PATH))
    client.connect(
        HOST,
        username=USER,
        pkey=key,
        timeout=30,
        banner_timeout=30,
        auth_timeout=30,
        allow_agent=False,
        look_for_keys=False,
    )
    transport = client.get_transport()
    if transport:
        transport.set_keepalive(20)
    return client


def remote_size(sftp: paramiko.SFTPClient, path: str) -> int:
    try:
        return int(sftp.stat(path).st_size)
    except FileNotFoundError:
        return 0


def upload() -> None:
    if not LOCAL.is_file():
        raise FileNotFoundError(f"Installer not found: {LOCAL}")

    total = LOCAL.stat().st_size
    local_hash = sha256(LOCAL)
    print(f"Installer: {LOCAL}")
    print(f"Bytes: {total}")
    print(f"SHA256: {local_hash}")
    print(f"Remote: {REMOTE}")

    for attempt in range(1, MAX_ATTEMPTS + 1):
        client = None
        sftp = None
        try:
            client = connect()
            _, mkdir_stdout, mkdir_stderr = client.exec_command(
                f"mkdir -p -- {shlex.quote(REMOTE_DIR)}"
            )
            mkdir_status = mkdir_stdout.channel.recv_exit_status()
            if mkdir_status:
                mkdir_error = mkdir_stderr.read().decode(
                    "utf-8", errors="replace"
                ).strip()
                raise RuntimeError(f"Unable to create remote directory: {mkdir_error}")
            sftp = client.open_sftp()
            offset = remote_size(sftp, REMOTE_PART)
            if offset > total:
                sftp.remove(REMOTE_PART)
                offset = 0
            print(f"Attempt {attempt}: resume at {offset}/{total} bytes")

            mode = "r+b" if offset else "wb"
            with LOCAL.open("rb") as source, sftp.open(REMOTE_PART, mode) as target:
                target.set_pipelined(True)
                source.seek(offset)
                target.seek(offset)
                transferred = offset
                next_report = offset
                while transferred < total:
                    chunk = source.read(min(CHUNK_SIZE, total - transferred))
                    if not chunk:
                        break
                    target.write(chunk)
                    transferred += len(chunk)
                    if transferred >= next_report:
                        print(f"  {transferred * 100 / total:5.1f}%")
                        next_report = transferred + (64 * 1024 * 1024)
                target.flush()

            if remote_size(sftp, REMOTE_PART) != total:
                raise RuntimeError("Remote partial size does not match the installer")

            command = f"sha256sum -- {shlex.quote(REMOTE_PART)}"
            _, stdout, stderr = client.exec_command(command, timeout=300)
            hash_output = stdout.read().decode("utf-8", errors="replace").split()
            hash_status = stdout.channel.recv_exit_status()
            remote_hash = hash_output[0].lower() if hash_output else ""
            error = stderr.read().decode("utf-8", errors="replace").strip()
            if hash_status or error or remote_hash != local_hash.lower():
                try:
                    sftp.remove(REMOTE_PART)
                except FileNotFoundError:
                    pass
                raise RuntimeError(f"Remote SHA256 mismatch: {remote_hash or error}")

            try:
                sftp.posix_rename(REMOTE_PART, REMOTE)
            except OSError:
                _, move_stdout, move_stderr = client.exec_command(
                    "mv -f -- "
                    f"{shlex.quote(REMOTE_PART)} {shlex.quote(REMOTE)}"
                )
                move_status = move_stdout.channel.recv_exit_status()
                if move_status:
                    move_error = move_stderr.read().decode(
                        "utf-8", errors="replace"
                    ).strip()
                    raise RuntimeError(f"Unable to publish installer: {move_error}")

            final_size = remote_size(sftp, REMOTE)
            if final_size != total:
                raise RuntimeError("Final remote size does not match the installer")
            print(f"Upload complete: {REMOTE_NAME} ({final_size} bytes)")
            return
        except Exception as exc:
            print(f"Attempt {attempt} failed: {exc}", file=sys.stderr)
            if attempt == MAX_ATTEMPTS:
                raise
            time.sleep(min(5 * attempt, 30))
        finally:
            if sftp:
                sftp.close()
            if client:
                client.close()


if __name__ == "__main__":
    upload()
