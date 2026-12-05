"""
tools/sync_server_backups.py
Dent2025 Academic Portal - Local Server Backup Synchronizer

Syncs automated nightly server backups (/var/backups/dent2025_daily/) from
the Azure VPS to your local Windows PC (server_backups_dent2025_daily/).
Enforces a 14-day rolling retention policy locally, matching the server.

Usage:
  python tools/sync_server_backups.py
"""

import sys
import os
import json
import time
import socket
import tarfile
import threading
import subprocess
import urllib.request
from datetime import datetime

# Windows console encoding fix
if hasattr(sys.stdout, 'reconfigure'):
    try:
        sys.stdout.reconfigure(encoding='utf-8')
    except Exception:
        pass

import _toolkit
_toolkit.add_tools_to_path()
import deploy_health
PROJECT_ROOT = _toolkit.PROJECT_ROOT

LOCAL_BACKUP_DIR = os.path.join(PROJECT_ROOT, "server_backups_dent2025_daily")
LOCAL_UPLOADS_DIR = os.path.join(LOCAL_BACKUP_DIR, "wp_uploads_mirror")
REMOTE_BACKUP_DIR = "/var/backups/dent2025_daily"
REMOTE_UPLOADS_DIR = "/var/www/dent2025/wp-content/uploads"
SSH_USER, SSH_HOST = _toolkit.get_ssh_target()
RETENTION_DAYS = 14

def log(msg):
    """Outputs to console and writes to persistent local sync.log."""
    ts = datetime.now().strftime("%Y-%m-%d %H:%M:%S")
    formatted = f"[{ts}] {msg}"
    print(formatted, flush=True)
    try:
        ensure_local_dir()
        log_path = os.path.join(LOCAL_BACKUP_DIR, "sync.log")
        with open(log_path, "a", encoding="utf-8") as f:
            f.write(formatted + "\n")
    except Exception:
        pass

def ensure_local_dir():
    os.makedirs(LOCAL_BACKUP_DIR, exist_ok=True)

WIN32_FLAGS = subprocess.CREATE_NO_WINDOW if sys.platform == 'win32' else 0

def list_remote_backups():
    """Queries VPS via SSH for list of available backup archives."""
    cmd = [
        'ssh', '-n', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10',
        f'{SSH_USER}@{SSH_HOST}',
        f'ls -1 {REMOTE_BACKUP_DIR}/*.gz 2>/dev/null'
    ]
    try:
        res = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, errors='ignore', timeout=15, creationflags=WIN32_FLAGS)
        if res.returncode != 0:
            return []
        lines = [line.strip() for line in res.stdout.splitlines() if line.strip().endswith('.gz')]
        return lines
    except Exception as e:
        print(f"[SYNC BACKUPS] Warning: Failed to query remote backups ({e})")
        return []

def download_file(remote_path, local_path):
    """Downloads a single file via SCP."""
    scp_cmd = [
        'scp', '-O', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10',
        f'{SSH_USER}@{SSH_HOST}:{remote_path}',
        local_path
    ]
    res = subprocess.run(scp_cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, errors='ignore', timeout=60, creationflags=WIN32_FLAGS)
    return res.returncode == 0

def prune_old_local_backups():
    """Removes local backup files older than RETENTION_DAYS (14 days)."""
    if not os.path.exists(LOCAL_BACKUP_DIR):
        return 0
    now = time.time()
    cutoff_seconds = RETENTION_DAYS * 86400
    pruned_count = 0
    
    for fname in os.listdir(LOCAL_BACKUP_DIR):
        fpath = os.path.join(LOCAL_BACKUP_DIR, fname)
        if not os.path.isfile(fpath):
            continue
        # Check file age
        mtime = os.path.getmtime(fpath)
        if (now - mtime) > cutoff_seconds:
            try:
                os.remove(fpath)
                log(f"[RETENTION] Pruned old local backup (>14d): {fname}")
                pruned_count += 1
            except Exception as e:
                log(f"[RETENTION] Failed to prune {fname}: {e}")
    return pruned_count

def send_telegram_alert(title, lines):
    """Best-effort Telegram bot notification on backup/sync errors (or --test-telegram)."""
    cfg = _toolkit.load_deploy_config()
    token = os.environ.get("DENT2025_TELEGRAM_BOT_TOKEN") or cfg.get("telegram_bot_token", "")
    chat_id = os.environ.get("DENT2025_TELEGRAM_CHAT_ID") or str(cfg.get("telegram_chat_id", "") or "")
    if not token or not chat_id:
        return False

    body_text = f"⚠️ *{title}*\nHost: `{socket.gethostname()}`\nTime: `{datetime.now().strftime('%Y-%m-%d %H:%M:%S')}`\n\n" + "\n".join(lines)
    payload = json.dumps({
        "chat_id": chat_id,
        "text": body_text[:3900],
        "parse_mode": "Markdown",
        "disable_web_page_preview": True
    }).encode("utf-8")
    req = urllib.request.Request(
        f"https://api.telegram.org/bot{token}/sendMessage",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            if resp.status == 200:
                log("[TELEGRAM] Alert sent successfully.")
                return True
    except Exception as e:
        log(f"[TELEGRAM] Warning: could not send alert ({e})")
    return False

def _is_safe_rel_path(rel_path):
    if not rel_path or rel_path.startswith("/") or "\\" in rel_path:
        return False
    parts = rel_path.split("/")
    return all(p and p not in (".", "..") for p in parts)

def sync_wp_uploads():
    """Incrementally mirrors /var/www/dent2025/wp-content/uploads to LOCAL_UPLOADS_DIR via SSH tar stream."""
    os.makedirs(LOCAL_UPLOADS_DIR, exist_ok=True)
    log("[UPLOADS] Checking remote wp-content/uploads manifest...")
    cmd = [
        'ssh', '-n', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10',
        f'{SSH_USER}@{SSH_HOST}',
        f"find {REMOTE_UPLOADS_DIR} -type f -printf '%P\\t%s\\t%T@\\n' 2>/dev/null"
    ]
    try:
        res = subprocess.run(cmd, stdin=subprocess.DEVNULL, capture_output=True, text=True, errors='ignore', timeout=25, creationflags=WIN32_FLAGS)
    except Exception as e:
        log(f"[UPLOADS] Failed to list remote uploads ({e})")
        return {"ok": False, "synced_now": 0, "total_files": 0, "total_bytes": 0, "error": str(e)}

    if res.returncode != 0:
        err = (res.stderr or "").strip() or f"ssh exit {res.returncode}"
        log(f"[UPLOADS] Remote manifest query failed: {err}")
        return {"ok": False, "synced_now": 0, "total_files": 0, "total_bytes": 0, "error": err}

    to_download = []
    remote_count = 0
    for line in res.stdout.splitlines():
        parts = line.split("\t")
        if len(parts) != 3:
            continue
        rel_path, size_str, mtime_str = parts
        if not _is_safe_rel_path(rel_path):
            continue
        remote_count += 1
        try:
            r_size = int(size_str)
            r_mtime = float(mtime_str)
        except ValueError:
            continue

        local_path = os.path.join(LOCAL_UPLOADS_DIR, *rel_path.split("/"))
        if (not os.path.exists(local_path)
                or os.path.getsize(local_path) != r_size
                or abs(os.path.getmtime(local_path) - r_mtime) > 2.0):
            to_download.append((rel_path, r_mtime))

    synced_now = 0
    stream_error = ""
    if to_download:
        log(f"[UPLOADS] Downloading {len(to_download)} new/changed file(s) out of {remote_count} via compressed SSH stream...")
        tar_cmd = [
            'ssh', '-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10',
            f'{SSH_USER}@{SSH_HOST}',
            f"tar -czf - -C {REMOTE_UPLOADS_DIR} --null -T -"
        ]
        proc = subprocess.Popen(
            tar_cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            creationflags=WIN32_FLAGS
        )
        stderr_chunks = []
        def _drain_err():
            try:
                stderr_chunks.append(proc.stderr.read())
            except Exception:
                pass
        err_thread = threading.Thread(target=_drain_err, daemon=True)
        err_thread.start()

        nul_paths = b"\0".join(p.encode("utf-8") for p, _ in to_download)
        def _write_in():
            try:
                proc.stdin.write(nul_paths)
                proc.stdin.close()
            except Exception:
                pass
        in_thread = threading.Thread(target=_write_in, daemon=True)
        in_thread.start()

        base_real = os.path.realpath(LOCAL_UPLOADS_DIR)
        mtime_map = {p: m for p, m in to_download}
        try:
            with tarfile.open(fileobj=proc.stdout, mode="r|gz") as tf:
                for member in tf:
                    if not member.isfile():
                        continue
                    rel = member.name.lstrip("./")
                    if not _is_safe_rel_path(rel):
                        continue
                    dest_path = os.path.realpath(os.path.join(base_real, *rel.split("/")))
                    if os.path.commonpath([base_real, dest_path]) != base_real:
                        continue
                    os.makedirs(os.path.dirname(dest_path), exist_ok=True)
                    src_f = tf.extractfile(member)
                    if src_f is None:
                        continue
                    tmp_path = dest_path + ".part"
                    with open(tmp_path, "wb") as out_f:
                        while True:
                            chunk = src_f.read(65536)
                            if not chunk:
                                break
                            out_f.write(chunk)
                    os.replace(tmp_path, dest_path)
                    target_mtime = mtime_map.get(rel, member.mtime)
                    os.utime(dest_path, (target_mtime, target_mtime))
                    synced_now += 1
        except Exception as e:
            stream_error = str(e)
            log(f"[UPLOADS] Stream extract error: {e}")
        finally:
            try:
                proc.stdout.close()
            except Exception:
                pass
            in_thread.join(timeout=5)
            err_thread.join(timeout=5)
            rc = proc.wait(timeout=15)
            if rc != 0 and not stream_error:
                err_txt = b"".join(stderr_chunks).decode("utf-8", errors="ignore").strip()
                stream_error = err_txt or f"tar ssh exit {rc}"
                log(f"[UPLOADS] Remote tar error: {stream_error}")
    else:
        log(f"[UPLOADS] All {remote_count} uploads are already up to date locally.")

    total_files = 0
    total_bytes = 0
    for root_dir, _, files in os.walk(LOCAL_UPLOADS_DIR):
        for fn in files:
            if fn.endswith(".part"):
                continue
            fp = os.path.join(root_dir, fn)
            try:
                total_bytes += os.path.getsize(fp)
                total_files += 1
            except OSError:
                pass

    log(f"[UPLOADS] Local mirror status: {total_files} file(s) ({total_bytes / (1024 * 1024):.2f} MB), synced {synced_now} now.")
    return {
        "ok": (not stream_error),
        "synced_now": synced_now,
        "total_files": total_files,
        "total_bytes": total_bytes,
        "error": stream_error
    }

def report_sync_telemetry(status, archive_count, total_bytes, downloaded_now, pruned_now, latest_file, uploads_info=None):
    """Best-effort telemetry ping to Dent2025 Admin Dashboard."""
    passkey = deploy_health._load_health_passkey()
    if not passkey:
        return
    u = uploads_info or {}
    payload = json.dumps({
        "action": "report_backup_ping",
        "password": passkey,
        "system": "local_pc_sync",
        "status": status,
        "archive_count": archive_count,
        "total_bytes": total_bytes,
        "downloaded_now": downloaded_now,
        "pruned_now": pruned_now,
        "retention_days": RETENTION_DAYS,
        "latest_file": latest_file,
        "host": socket.gethostname(),
        "uploads_files_count": int(u.get("total_files", 0)),
        "uploads_total_bytes": int(u.get("total_bytes", 0)),
        "uploads_synced_now": int(u.get("synced_now", 0))
    }).encode("utf-8")
    req = urllib.request.Request(
        "https://dent2025.com/history_api.php",
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": "Dent2025-BackupSync/1.0"},
        method="POST"
    )
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            if resp.status == 200:
                log("[TELEMETRY] Sync status reported to Admin Dashboard.")
    except Exception as e:
        log(f"[TELEMETRY] Notice: could not report status ({e})")

def sync_backups():
    """Performs full sync of server backups to local machine."""
    ensure_local_dir()
    log("=== DENT2025 LOCAL SERVER BACKUP SYNC ===")
    log(f"Target Local Folder: {LOCAL_BACKUP_DIR}")
    log(f"Retention Policy   : {RETENTION_DAYS} days rolling window")
    
    log("[1/3] Checking available backups on Azure VPS...")
    remote_files = list_remote_backups()
    downloaded = 0
    sync_status = "ok"

    if not remote_files:
        log("[NOTICE] No backup archives found on server or server unreachable.")
        sync_status = "server_unreachable"
        pruned = prune_old_local_backups()
    else:
        log(f"Found {len(remote_files)} remote archive(s). Checking local cache...")
        for rpath in remote_files:
            fname = os.path.basename(rpath)
            lpath = os.path.join(LOCAL_BACKUP_DIR, fname)
            if os.path.exists(lpath) and os.path.getsize(lpath) > 0:
                continue  # Already downloaded
            
            log(f"  ⬇ Downloading: {fname}...")
            t_start = time.time()
            ok = download_file(rpath, lpath)
            if ok and os.path.exists(lpath) and os.path.getsize(lpath) > 0:
                sz_kb = os.path.getsize(lpath) / 1024
                log(f"    Done ({sz_kb:.1f} KB in {time.time() - t_start:.1f}s)")
                downloaded += 1
            else:
                log(f"    FAILED to download {fname}")
                sync_status = "partial_error"

        log(f"[2/3] Local synchronization complete. {downloaded} new archive(s) downloaded.")
        
        # Prune old local backups
        log("[3/3] Enforcing 14-day retention policy...")
        pruned = prune_old_local_backups()
        if pruned == 0:
            log("All existing backups are within the 14-day retention window.")

    # Sync wp-content/uploads incrementally to local PC mirror
    uploads_info = sync_wp_uploads()
    if not uploads_info.get("ok") and sync_status == "ok":
        sync_status = "partial_error"

    # Show summary
    local_files = [f for f in os.listdir(LOCAL_BACKUP_DIR) if os.path.isfile(os.path.join(LOCAL_BACKUP_DIR, f)) and f != "sync.log"]
    total_sz_bytes = sum(os.path.getsize(os.path.join(LOCAL_BACKUP_DIR, f)) for f in local_files)
    total_sz_mb = total_sz_bytes / (1024 * 1024)
    sorted_files = sorted(local_files, reverse=True)
    log(f"=== BACKUP STATUS: {len(local_files)} archives stored locally ({total_sz_mb:.2f} MB total) ===")
    for f in sorted_files[:6]:
        sz_kb = os.path.getsize(os.path.join(LOCAL_BACKUP_DIR, f)) / 1024
        log(f"  - {f} ({sz_kb:.1f} KB)")
    if len(local_files) > 6:
        log(f"  ... and {len(local_files) - 6} more file(s)")

    if sync_status != "ok":
        alert_lines = [f"Status: `{sync_status}`", f"Local archives: `{len(local_files)}`"]
        if uploads_info.get("error"):
            alert_lines.append(f"Uploads error: `{uploads_info['error'][:200]}`")
        send_telegram_alert("Dent2025 PC Backup Sync Error", alert_lines)

    report_sync_telemetry(
        sync_status,
        len(local_files),
        total_sz_bytes,
        downloaded,
        pruned,
        sorted_files[0] if sorted_files else "",
        uploads_info=uploads_info
    )

if __name__ == '__main__':
    if '--test-telegram' in sys.argv:
        ok = send_telegram_alert("Dent2025 PC Sync Test Alert", ["Telegram bot alerts from your Windows PC backup sync are working!"])
        sys.exit(0 if ok else 1)
    sync_backups()
