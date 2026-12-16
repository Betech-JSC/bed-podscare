#!/usr/bin/env bash
# ==============================================================================
# PodsCare Repair OS — VPS 45.119.85.236 (api.fixo.com.vn)
# Hardening & Optional Redis Setup Script
# ==============================================================================
#
# Purpose:
#   Safe, idempotent, staged setup for VPS .236 covering:
#     1) Nginx `/apps` restriction (localhost-only Reverb HTTP API) without
#        touching `fastcgi_pass /run/php/php8.3-fpm-bed-podscare.sock` or
#        overwriting the vhost file.
#     2) Supervisor `bed-podscare-worker` in-place cleanup (drop
#        `threads-seeding`, keep `--memory=192`, set `--timeout=90` and
#        `stopwaitsecs=120`) without spawning duplicate worker groups.
#     3) Laravel Scheduler cron (`artisan schedule:run`) for `www-data`.
#     4) Optional Phase 2 Redis (`redis-server` + `php8.3-redis`) with strict
#        pre-`.env` verification before enabling Redis in Laravel `.env`.
#
# Usage (run as root on VPS 45.119.85.236):
#   sudo bash deploy/scripts/setup-vps-236-hardening-and-redis.sh --check
#   sudo bash deploy/scripts/setup-vps-236-hardening-and-redis.sh --phase1
#   sudo bash deploy/scripts/setup-vps-236-hardening-and-redis.sh --verify
#   sudo bash deploy/scripts/setup-vps-236-hardening-and-redis.sh --phase2-redis
#   sudo bash deploy/scripts/setup-vps-236-hardening-and-redis.sh --verify
#
# Environment overrides (optional):
#   NGINX_CONF=/etc/nginx/sites-available/api.fixo.com.vn
#   SUPERVISOR_WORKER_CONF=/etc/supervisor/conf.d/bed-podscare-worker.conf
#   APP_DIR=/var/www/bed-podscare/apps/api
#   API_DOMAIN=api.fixo.com.vn
# ==============================================================================

set -euo pipefail

# ------------------------------------------------------------------------------
# Configuration & Defaults (aligned with repo & VPS 45.119.85.236)
# ------------------------------------------------------------------------------
readonly SCRIPT_NAME="$(basename "$0")"
readonly API_DOMAIN="${API_DOMAIN:-api.fixo.com.vn}"
readonly APP_DIR="${APP_DIR:-/var/www/bed-podscare/apps/api}"
readonly ENV_FILE="${ENV_FILE:-${APP_DIR}/.env}"
readonly APP_USER="${APP_USER:-www-data}"
readonly PHP_BIN="${PHP_BIN:-/usr/bin/php8.3}"
readonly WORKER_PROGRAM="bed-podscare-worker"
readonly CRON_FILE="/etc/cron.d/bed-podscare-scheduler"
readonly REDIS_CONF="/etc/redis/redis.conf"
readonly BACKUP_ROOT="/root/backups"

BACKUP_DIR=""

# ------------------------------------------------------------------------------
# Logging Helpers
# ------------------------------------------------------------------------------
log_info()  { printf '[INFO]  %s\n' "$*"; }
log_ok()    { printf '[OK]    %s\n' "$*"; }
log_warn()  { printf '[WARN]  %s\n' "$*" >&2; }
log_error() { printf '[ERROR] %s\n' "$*" >&2; }
log_sec()   { printf '\n=== %s ===\n' "$*"; }

# ------------------------------------------------------------------------------
# Usage / Help
# ------------------------------------------------------------------------------
usage() {
  cat <<EOF
Usage: ${SCRIPT_NAME} <command>

Commands (run one stage at a time):
  --check          Read-only audit of Nginx /apps, PHP-FPM socket, Supervisor
                   worker config, Laravel Scheduler cron, Redis status, and
                   required .env keys (never prints secret values).
  --phase1         Hardening without Redis:
                     - Inject localhost-only ACL into Nginx 'location /apps'
                       without touching fastcgi_pass, verify nginx -t & reload
                     - Update existing [program:${WORKER_PROGRAM}] in-place
                       (drop threads-seeding, keep --memory=192, --timeout=90,
                       stopwaitsecs=120), supervisorctl reread & update
                     - Ensure Laravel Scheduler cron exists
  --phase2-redis   Install & configure Redis + php8.3-redis:
                     - Install redis-server & php8.3-redis
                     - Configure bind 127.0.0.1 ::1, maxmemory 256mb,
                       maxmemory-policy allkeys-lru
                     - Enable/start redis-server, reload php8.3-fpm
                     - Strictly verify redis-cli ping == PONG AND php8.3 -m
                       has redis BEFORE updating .env
                     - Update .env (CACHE_STORE, QUEUE_CONNECTION,
                       SESSION_DRIVER, REDIS_CLIENT) and run artisan optimize
                       + queue:restart
  --verify         Post-change health & smoke check (nginx -t, supervisorctl,
                   php8.3 redis module, redis-cli ping, /up, /apps HTTP status,
                   required .env keys without printing secrets).
  -h, --help       Show this help message.

Recommended order:
  1. sudo bash ${SCRIPT_NAME} --check
  2. sudo bash ${SCRIPT_NAME} --phase1
  3. sudo bash ${SCRIPT_NAME} --verify
  4. sudo bash ${SCRIPT_NAME} --phase2-redis   (optional)
  5. sudo bash ${SCRIPT_NAME} --verify
EOF
}

# ------------------------------------------------------------------------------
# Guardrails & Common Helpers
# ------------------------------------------------------------------------------
require_root() {
  if [[ "${EUID:-$(id -u)}" -ne 0 ]]; then
    log_error "This script must be run as root (e.g., sudo bash ${SCRIPT_NAME} ...)."
    exit 1
  fi
}

require_cmd() {
  local cmd="$1"
  if ! command -v "$cmd" >/dev/null 2>&1; then
    log_error "Required command not found: ${cmd}"
    exit 1
  fi
}

ensure_backup_dir() {
  if [[ -z "$BACKUP_DIR" ]]; then
    local ts
    ts="$(date +%Y%m%d-%H%M%S)"
    BACKUP_DIR="${BACKUP_ROOT}/bed-podscare-${ts}"
    mkdir -p "$BACKUP_DIR"
    chmod 700 "$BACKUP_DIR"
    log_info "Backup directory initialized: ${BACKUP_DIR} (mode 700)"
  fi
}

backup_file() {
  local src="$1"
  ensure_backup_dir
  if [[ -f "$src" ]]; then
    cp -a --parents "$src" "${BACKUP_DIR}/"
    log_info "Backed up ${src} -> ${BACKUP_DIR}${src}"
  else
    log_warn "Backup skipped (file does not exist yet): ${src}"
  fi
}

# Safely read a single .env value without sourcing the file.
# NEVER call this for secret values to print them — only use for non-secret
# driver names (CACHE_STORE, QUEUE_CONNECTION, etc.) or presence checks.
get_env_value() {
  local key="$1"
  local file="${2:-$ENV_FILE}"
  if [[ ! -f "$file" ]]; then
    return 1
  fi
  local line
  line="$(grep -E "^[[:space:]]*${key}=" "$file" | tail -n 1 || true)"
  if [[ -z "$line" ]]; then
    return 1
  fi
  local val="${line#*=}"
  # Strip inline whitespace and surrounding single/double quotes
  val="${val#"${val%%[![:space:]]*}"}"
  val="${val%"${val##*[![:space:]]}"}"
  val="${val%\"}"
  val="${val#\"}"
  val="${val%\'}"
  val="${val#\'}"
  printf '%s' "$val"
}

check_env_key_presence() {
  local key="$1"
  local file="${2:-$ENV_FILE}"
  if [[ ! -f "$file" ]]; then
    printf 'MISSING_ENV_FILE'
    return 0
  fi
  if ! grep -Eq "^[[:space:]]*${key}=" "$file"; then
    printf 'MISSING'
    return 0
  fi
  local val
  val="$(get_env_value "$key" "$file" || true)"
  if [[ -z "$val" ]]; then
    printf 'EMPTY'
  else
    printf 'SET'
  fi
}

# Locate active Nginx vhost file for api.fixo.com.vn (resolving symlinks)
find_nginx_conf() {
  if [[ -n "${NGINX_CONF:-}" ]]; then
    if [[ -f "$NGINX_CONF" ]]; then
      readlink -f "$NGINX_CONF"
      return 0
    fi
    log_error "NGINX_CONF override does not exist: ${NGINX_CONF}"
    return 1
  fi

  local matches=()
  local f
  for f in /etc/nginx/sites-enabled/* /etc/nginx/conf.d/*.conf; do
    [[ -f "$f" ]] || continue
    if grep -Eq "server_name[[:space:]].*${API_DOMAIN}" "$f"; then
      matches+=("$(readlink -f "$f")")
    fi
  done

  if [[ "${#matches[@]}" -eq 0 ]]; then
    log_error "Could not find active Nginx vhost for ${API_DOMAIN} under /etc/nginx/sites-enabled or /etc/nginx/conf.d."
    return 1
  fi

  # Deduplicate resolved paths
  local unique
  unique="$(printf '%s\n' "${matches[@]}" | sort -u)"
  local count
  count="$(printf '%s\n' "$unique" | wc -l | tr -d ' ')"
  if [[ "$count" -gt 1 ]]; then
    log_error "Multiple Nginx vhost files match ${API_DOMAIN}:"
    printf '%s\n' "$unique" >&2
    log_error "Set NGINX_CONF=/path/to/vhost explicitly and re-run."
    return 1
  fi

  printf '%s\n' "$unique"
}

# Locate existing Supervisor conf defining [program:bed-podscare-worker]
find_supervisor_worker_conf() {
  if [[ -n "${SUPERVISOR_WORKER_CONF:-}" ]]; then
    if [[ -f "$SUPERVISOR_WORKER_CONF" ]]; then
      readlink -f "$SUPERVISOR_WORKER_CONF"
      return 0
    fi
    log_error "SUPERVISOR_WORKER_CONF override does not exist: ${SUPERVISOR_WORKER_CONF}"
    return 1
  fi

  local matches=()
  local f
  for f in /etc/supervisor/conf.d/*.conf; do
    [[ -f "$f" ]] || continue
    if grep -Eq "^[[:space:]]*\[program:${WORKER_PROGRAM}\][[:space:]]*$" "$f"; then
      matches+=("$(readlink -f "$f")")
    fi
  done

  if [[ "${#matches[@]}" -eq 0 ]]; then
    log_error "Could not find [program:${WORKER_PROGRAM}] in /etc/supervisor/conf.d/*.conf."
    return 1
  fi

  local unique
  unique="$(printf '%s\n' "${matches[@]}" | sort -u)"
  local count
  count="$(printf '%s\n' "$unique" | wc -l | tr -d ' ')"
  if [[ "$count" -gt 1 ]]; then
    log_error "Duplicate [program:${WORKER_PROGRAM}] definitions found:"
    printf '%s\n' "$unique" >&2
    log_error "Resolve duplicates manually or set SUPERVISOR_WORKER_CONF explicitly."
    return 1
  fi

  printf '%s\n' "$unique"
}

# Check whether Laravel Scheduler cron is already configured anywhere
scheduler_cron_exists() {
  local found=1
  if crontab -u "$APP_USER" -l 2>/dev/null | grep -Fq "${APP_DIR}/artisan schedule:run"; then
    log_info "Found scheduler cron in ${APP_USER} crontab."
    found=0
  fi
  if crontab -l 2>/dev/null | grep -Fq "${APP_DIR}/artisan schedule:run"; then
    log_info "Found scheduler cron in root crontab."
    found=0
  fi
  if grep -RqsF "${APP_DIR}/artisan schedule:run" /etc/cron.d 2>/dev/null; then
    local cron_match
    cron_match="$(grep -RlF "${APP_DIR}/artisan schedule:run" /etc/cron.d 2>/dev/null | tr '\n' ' ')"
    log_info "Found scheduler cron in /etc/cron.d: ${cron_match}"
    found=0
  fi
  return "$found"
}

# ==============================================================================
# SUBCOMMAND: --check (Read-only audit)
# ==============================================================================
cmd_check() {
  log_sec "1. Nginx /apps & PHP-FPM Socket Audit (Read-Only)"
  local nginx_conf=""
  if nginx_conf="$(find_nginx_conf)"; then
    log_info "Active Nginx vhost: ${nginx_conf}"
    if grep -Eq 'location[[:space:]]+(\^~[[:space:]]+)?/apps/?[[:space:]]*\{' "$nginx_conf"; then
      log_info "Current 'location /apps' block:"
      awk '/location[[:space:]]+(\^~[[:space:]]+)?\/apps\/?[[:space:]]*\{/{flag=1} flag{print "  " $0} flag && /\}/{exit}' "$nginx_conf"
    else
      log_warn "No 'location /apps' block found in ${nginx_conf}."
    fi

    log_info "Current fastcgi_pass directives:"
    grep -n 'fastcgi_pass' "$nginx_conf" | sed 's/^/  /' || log_warn "No fastcgi_pass found."

    local sock_path
    sock_path="$(grep -Eo 'unix:[^;[:space:]]+' "$nginx_conf" | head -n 1 | sed 's/^unix://' || true)"
    if [[ -n "$sock_path" ]]; then
      if [[ -S "$sock_path" ]]; then
        log_ok "PHP-FPM socket exists: $(ls -la "$sock_path")"
      else
        log_warn "PHP-FPM socket path not found as socket: ${sock_path}"
      fi
    fi
  fi
  if command -v nginx >/dev/null 2>&1; then
    nginx -t || log_warn "nginx -t reported an issue."
  else
    log_warn "nginx binary not installed."
  fi

  log_sec "2. Supervisor Worker Audit (Read-Only)"
  local worker_conf=""
  if worker_conf="$(find_supervisor_worker_conf)"; then
    log_info "Active worker config: ${worker_conf}"
    awk -v prog="[program:${WORKER_PROGRAM}]" '
      $0 ~ "^[[:space:]]*\\[program:" { in_sec = ($0 ~ "^[[:space:]]*\\[program:'"${WORKER_PROGRAM}"'\\][[:space:]]*$") }
      in_sec { print "  " $0 }
    ' "$worker_conf"
    if grep -Fq "threads-seeding" "$worker_conf"; then
      log_warn "Legacy queue 'threads-seeding' is still present in ${worker_conf}."
    else
      log_ok "No 'threads-seeding' found in ${worker_conf}."
    fi
  fi
  log_info "All Supervisor program definitions in /etc/supervisor/conf.d/:"
  grep -Hn '^\[program:' /etc/supervisor/conf.d/*.conf 2>/dev/null | sed 's/^/  /' || log_warn "No program definitions found."
  if command -v supervisorctl >/dev/null 2>&1; then
    supervisorctl status || true
  fi

  log_sec "3. Laravel Scheduler Cron Audit (Read-Only)"
  if scheduler_cron_exists; then
    log_ok "Laravel Scheduler cron is configured."
  else
    log_warn "Laravel Scheduler cron NOT found for ${APP_DIR}/artisan schedule:run."
  fi

  log_sec "4. Redis & PHP 8.3 Redis Extension Audit (Read-Only)"
  if systemctl list-unit-files redis-server.service >/dev/null 2>&1; then
    log_info "redis-server service state: $(systemctl is-active redis-server 2>/dev/null || true) (enabled: $(systemctl is-enabled redis-server 2>/dev/null || true))"
  else
    log_info "redis-server is NOT installed yet."
  fi
  if command -v redis-cli >/dev/null 2>&1; then
    local ping_out
    ping_out="$(redis-cli ping 2>/dev/null || true)"
    log_info "redis-cli ping: ${ping_out:-<no response>}"
  fi
  if [[ -f "$REDIS_CONF" ]]; then
    log_info "Key settings in ${REDIS_CONF}:"
    grep -En '^[[:space:]]*(bind|maxmemory|maxmemory-policy)[[:space:]]' "$REDIS_CONF" | sed 's/^/  /' || log_info "  (using defaults / commented)"
  fi
  if [[ -x "$PHP_BIN" ]]; then
    if "$PHP_BIN" -m | grep -qi '^redis$'; then
      log_ok "php8.3-redis extension is LOADED."
    else
      log_info "php8.3-redis extension is NOT loaded."
    fi
  else
    log_warn "PHP binary not found at ${PHP_BIN}."
  fi

  log_sec "5. Laravel .env Keys Audit (Read-Only, Secrets Redacted)"
  if [[ ! -f "$ENV_FILE" ]]; then
    log_warn ".env file not found at ${ENV_FILE}"
  else
    local k val status
    for k in CACHE_STORE QUEUE_CONNECTION SESSION_DRIVER REDIS_CLIENT REDIS_HOST REDIS_PORT REDIS_DB REDIS_CACHE_DB; do
      val="$(get_env_value "$k" "$ENV_FILE" || true)"
      printf '  %-24s = %s\n' "$k" "${val:-<unset>}"
    done
    for k in FRONTEND_URL TELEGRAM_WEBHOOK_SECRET REDIS_PASSWORD; do
      status="$(check_env_key_presence "$k" "$ENV_FILE")"
      printf '  %-24s = [%s] (value redacted)\n' "$k" "$status"
    done
  fi
}

# ==============================================================================
# SUBCOMMAND: --phase1 (Hardening without Redis)
# ==============================================================================
phase1_harden_nginx() {
  log_sec "Phase 1A: Harden Nginx 'location /apps' (Localhost-Only)"
  require_cmd nginx
  require_cmd python3

  local nginx_conf
  nginx_conf="$(find_nginx_conf)"
  log_info "Target Nginx vhost: ${nginx_conf}"

  # Snapshot fastcgi_pass lines before any edit to guarantee zero drift
  local fastcgi_before
  fastcgi_before="$(grep -E '^[[:space:]]*fastcgi_pass[[:space:]]' "$nginx_conf" || true)"

  backup_file "$nginx_conf"
  local backup_copy="${BACKUP_DIR}${nginx_conf}"

  local py_status=0
  python3 - "$nginx_conf" <<'PY' || py_status=$?
import re
import sys
from pathlib import Path

conf_path = Path(sys.argv[1])
text = conf_path.read_text(encoding="utf-8")
lines = text.splitlines(keepends=True)

loc_re = re.compile(r'^([ \t]*)location[ \t]+(?:\^~[ \t]+)?/apps/?[ \t]*\{')
acl_directives = ["allow 127.0.0.1;", "allow ::1;", "deny all;"]

found_block = False
changed = False
out = []
i = 0
n = len(lines)

while i < n:
    line = lines[i]
    m = loc_re.match(line)
    if m and not found_block:
        found_block = True
        base_indent = m.group(1)
        inner_indent = base_indent + "    "
        block_lines = [line]
        depth = line.count("{") - line.count("}")
        i += 1
        while i < n and depth > 0:
            bl = lines[i]
            block_lines.append(bl)
            depth += bl.count("{") - bl.count("}")
            i += 1

        # Check active (non-commented) lines inside the /apps block
        active_stripped = [
            re.sub(r'#.*$', '', bl).strip()
            for bl in block_lines[1:]
        ]
        missing = [d for d in acl_directives if d not in active_stripped]
        if missing:
            # Insert missing ACL directives right after 'location /apps {'
            inserted = [f"{inner_indent}{d}\n" for d in missing]
            block_lines = [block_lines[0]] + inserted + block_lines[1:]
            changed = True
        out.extend(block_lines)
    else:
        out.append(line)
        i += 1

if not found_block:
    print("ERROR: Could not find 'location /apps {' block in Nginx config.", file=sys.stderr)
    sys.exit(2)

if changed:
    conf_path.write_text("".join(out), encoding="utf-8")
    print("UPDATED")
else:
    print("UNCHANGED")
PY

  if [[ "$py_status" -ne 0 ]]; then
    log_error "Failed to update Nginx /apps block (exit ${py_status}). Restoring backup..."
    cp -a "$backup_copy" "$nginx_conf"
    exit 1
  fi

  # Verify fastcgi_pass was never touched
  local fastcgi_after
  fastcgi_after="$(grep -E '^[[:space:]]*fastcgi_pass[[:space:]]' "$nginx_conf" || true)"
  if [[ "$fastcgi_before" != "$fastcgi_after" ]]; then
    log_error "Safety assertion failed: fastcgi_pass changed unexpectedly! Restoring backup..."
    cp -a "$backup_copy" "$nginx_conf"
    exit 1
  fi

  log_info "Diff against backup (if any):"
  diff -u "$backup_copy" "$nginx_conf" || true

  if ! nginx -t; then
    log_error "nginx -t failed after edit! Restoring backup from ${backup_copy}..."
    cp -a "$backup_copy" "$nginx_conf"
    nginx -t || true
    exit 1
  fi

  systemctl reload nginx
  log_ok "Nginx validated (nginx -t) and reloaded cleanly; fastcgi_pass untouched."
}

phase1_update_supervisor() {
  log_sec "Phase 1B: Cleanup Supervisor [${WORKER_PROGRAM}] In-Place"
  require_cmd supervisorctl
  require_cmd python3

  local worker_conf
  worker_conf="$(find_supervisor_worker_conf)"
  log_info "Target Supervisor config: ${worker_conf}"

  backup_file "$worker_conf"
  local backup_copy="${BACKUP_DIR}${worker_conf}"

  python3 - "$worker_conf" "$WORKER_PROGRAM" <<'PY'
import re
import sys
from pathlib import Path

conf_path = Path(sys.argv[1])
program_name = sys.argv[2]
lines = conf_path.read_text(encoding="utf-8").splitlines(keepends=True)

section_re = re.compile(r'^\s*\[([^\]]+)\]\s*$')
target_header = f"program:{program_name}"

def update_command_line(line: str) -> str:
    m = re.match(r'^(\s*command\s*=\s*)(.*?)(\r?\n?)$', line)
    if not m:
        return line
    prefix, cmd, eol = m.group(1), m.group(2), m.group(3)

    # 1. Remove 'threads-seeding' from --queue=... (handles --queue=a,b or --queue a,b)
    def clean_queue(match):
        flag = match.group(1)
        queues = [q.strip() for q in match.group(2).split(",") if q.strip()]
        queues = [q for q in queues if q != "threads-seeding"]
        if not queues:
            queues = ["broadcast", "default"]
        return f"{flag}{','.join(queues)}"

    cmd = re.sub(r'(--queue(?:=|\s+))([^\s]+)', clean_queue, cmd)

    # 2. Keep --memory=192 (add if missing; preserve if present)
    if not re.search(r'--memory(?:=|\s+)\S+', cmd):
        cmd = f"{cmd} --memory=192"

    # 3. Set --timeout=90 (replace existing or append)
    if re.search(r'--timeout(?:=|\s+)\S+', cmd):
        cmd = re.sub(r'--timeout(?:=|\s+)\S+', '--timeout=90', cmd)
    else:
        cmd = f"{cmd} --timeout=90"

    return f"{prefix}{cmd}{eol or '\n'}"

out = []
in_target = False
found_target = False
seen_stopwaitsecs = False

for line in lines:
    sm = section_re.match(line)
    if sm:
        if in_target and not seen_stopwaitsecs:
            out.append("stopwaitsecs=120\n")
            seen_stopwaitsecs = True
        in_target = (sm.group(1).strip() == target_header)
        if in_target:
            found_target = True
        out.append(line)
        continue

    if in_target:
        if re.match(r'^\s*command\s*=', line):
            out.append(update_command_line(line))
            continue
        if re.match(r'^\s*stopwaitsecs\s*=', line):
            eol = "\n" if line.endswith("\n") else ""
            out.append(f"stopwaitsecs=120{eol or '\n'}")
            seen_stopwaitsecs = True
            continue

    out.append(line)

if in_target and not seen_stopwaitsecs:
    if out and not out[-1].endswith("\n"):
        out[-1] = out[-1] + "\n"
    out.append("stopwaitsecs=120\n")

if not found_target:
    print(f"ERROR: Section [{target_header}] not found in {conf_path}", file=sys.stderr)
    sys.exit(2)

conf_path.write_text("".join(out), encoding="utf-8")
PY

  log_info "Diff against backup (if any):"
  diff -u "$backup_copy" "$worker_conf" || true

  supervisorctl reread
  supervisorctl update
  supervisorctl status
  log_ok "Supervisor [${WORKER_PROGRAM}] updated in-place."
}

phase1_ensure_scheduler_cron() {
  log_sec "Phase 1C: Ensure Laravel Scheduler Cron"
  if scheduler_cron_exists; then
    log_ok "Laravel Scheduler cron already exists — skipping creation (idempotent)."
    return 0
  fi

  if [[ -f "$CRON_FILE" ]]; then
    backup_file "$CRON_FILE"
  fi

  cat > "$CRON_FILE" <<EOF
# Laravel Scheduler for PodsCare Repair OS (${API_DOMAIN})
SHELL=/bin/sh
PATH=/usr/local/sbin:/usr/local/bin:/sbin:/bin:/usr/sbin:/usr/bin

* * * * * ${APP_USER} ${PHP_BIN} ${APP_DIR}/artisan schedule:run >> /dev/null 2>&1
EOF
  chown root:root "$CRON_FILE"
  chmod 644 "$CRON_FILE"
  log_ok "Created ${CRON_FILE} (root:root, 0644)."
}

cmd_phase1() {
  phase1_harden_nginx
  phase1_update_supervisor
  phase1_ensure_scheduler_cron
  log_sec "Phase 1 Complete"
  log_ok "Backups stored in: ${BACKUP_DIR}"
  log_info "Next step: run 'sudo bash ${SCRIPT_NAME} --verify' to confirm health."
}

# ==============================================================================
# SUBCOMMAND: --phase2-redis (Install & enable Redis + php8.3-redis)
# ==============================================================================
cmd_phase2_redis() {
  log_sec "Phase 2A: Install redis-server & php8.3-redis"
  require_cmd apt-get
  require_cmd python3

  local need_install=()
  dpkg -s redis-server >/dev/null 2>&1 || need_install+=("redis-server")
  dpkg -s php8.3-redis >/dev/null 2>&1 || need_install+=("php8.3-redis")

  if [[ "${#need_install[@]}" -gt 0 ]]; then
    log_info "Installing packages: ${need_install[*]}"
    DEBIAN_FRONTEND=noninteractive apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y "${need_install[@]}"
  else
    log_ok "redis-server and php8.3-redis are already installed."
  fi

  log_sec "Phase 2B: Configure ${REDIS_CONF}"
  if [[ ! -f "$REDIS_CONF" ]]; then
    log_error "Redis config not found at ${REDIS_CONF}"
    exit 1
  fi
  backup_file "$REDIS_CONF"
  local redis_backup="${BACKUP_DIR}${REDIS_CONF}"

  python3 - "$REDIS_CONF" <<'PY'
import re
import sys
from pathlib import Path

conf_path = Path(sys.argv[1])
lines = conf_path.read_text(encoding="utf-8").splitlines(keepends=True)

settings = [
    ("bind", "bind 127.0.0.1 ::1"),
    ("maxmemory", "maxmemory 256mb"),
    ("maxmemory-policy", "maxmemory-policy allkeys-lru"),
]

seen = {k: False for k, _ in settings}
out = []

for line in lines:
    replaced = False
    for key, directive in settings:
        # Match active (uncommented) directive line
        if re.match(rf'^\s*{re.escape(key)}\s+', line):
            if not seen[key]:
                out.append(f"{directive}\n")
                seen[key] = True
            # Drop duplicate active directives for the same key
            replaced = True
            break
    if not replaced:
        out.append(line)

missing = [directive for key, directive in settings if not seen[key]]
if missing:
    if out and not out[-1].endswith("\n"):
        out[-1] = out[-1] + "\n"
    out.append("\n# Added by setup-vps-236-hardening-and-redis.sh\n")
    for directive in missing:
        out.append(f"{directive}\n")

conf_path.write_text("".join(out), encoding="utf-8")
PY

  log_info "Redis config diff against backup (if any):"
  diff -u "$redis_backup" "$REDIS_CONF" || true

  log_sec "Phase 2C: Enable/Start redis-server & Reload php8.3-fpm"
  systemctl enable redis-server
  systemctl restart redis-server
  systemctl reload php8.3-fpm
  log_ok "redis-server restarted and php8.3-fpm reloaded."

  log_sec "Phase 2D: Strict Pre-.env Redis Verification Gate"
  local ping_res
  ping_res="$(redis-cli ping 2>/dev/null || true)"
  if [[ "$ping_res" != "PONG" ]]; then
    log_error "Gate FAILED: 'redis-cli ping' returned '${ping_res:-<empty>}' (expected PONG). Aborting BEFORE editing .env."
    exit 1
  fi
  log_ok "Gate check 1/3 passed: redis-cli ping == PONG"

  if ! "$PHP_BIN" -m | grep -qi '^redis$'; then
    log_error "Gate FAILED: '${PHP_BIN} -m' does not include 'redis'. Aborting BEFORE editing .env."
    exit 1
  fi
  log_ok "Gate check 2/3 passed: php8.3 -m includes redis"

  if ! "$PHP_BIN" -r '$r = new Redis(); exit($r->connect("127.0.0.1", 6379, 2.0) && $r->ping() ? 0 : 1);'; then
    log_error "Gate FAILED: PHP phpredis could not connect/ping 127.0.0.1:6379. Aborting BEFORE editing .env."
    exit 1
  fi
  log_ok "Gate check 3/3 passed: PHP phpredis live connection verified."

  log_sec "Phase 2E: Update Laravel .env for Redis"
  if [[ ! -f "$ENV_FILE" ]]; then
    log_error ".env file not found at ${ENV_FILE}"
    exit 1
  fi
  backup_file "$ENV_FILE"

  python3 - "$ENV_FILE" <<'PY'
import os
import re
import sys
from pathlib import Path

env_path = Path(sys.argv[1])
st = os.stat(env_path)
lines = env_path.read_text(encoding="utf-8").splitlines(keepends=True)

updates = [
    ("CACHE_STORE", "redis"),
    ("QUEUE_CONNECTION", "redis"),
    ("SESSION_DRIVER", "redis"),
    ("REDIS_CLIENT", "phpredis"),
]

seen = {k: False for k, _ in updates}
out = []

for line in lines:
    matched = False
    for key, val in updates:
        if re.match(rf'^\s*{re.escape(key)}=', line):
            if not seen[key]:
                out.append(f"{key}={val}\n")
                seen[key] = True
            matched = True
            break
    if not matched:
        out.append(line)

missing = [(k, v) for k, v in updates if not seen[k]]
if missing:
    if out and not out[-1].endswith("\n"):
        out[-1] = out[-1] + "\n"
    for k, v in missing:
        out.append(f"{k}={v}\n")

env_path.write_text("".join(out), encoding="utf-8")
os.chown(env_path, st.st_uid, st.st_gid)
os.chmod(env_path, st.st_mode & 0o7777)
PY
  log_ok "Updated CACHE_STORE=redis, QUEUE_CONNECTION=redis, SESSION_DRIVER=redis, REDIS_CLIENT=phpredis in ${ENV_FILE}."

  log_sec "Phase 2F: Laravel Optimize & Queue Restart"
  sudo -u "$APP_USER" "$PHP_BIN" "${APP_DIR}/artisan" optimize:clear
  sudo -u "$APP_USER" "$PHP_BIN" "${APP_DIR}/artisan" optimize
  sudo -u "$APP_USER" "$PHP_BIN" "${APP_DIR}/artisan" queue:restart
  log_ok "Laravel caches rebuilt and queue workers signaled to restart."

  log_sec "Phase 2 (Redis) Complete"
  log_ok "Backups stored in: ${BACKUP_DIR}"
  log_info "Next step: run 'sudo bash ${SCRIPT_NAME} --verify' to confirm end-to-end health."
}

# ==============================================================================
# SUBCOMMAND: --verify (Post-change health & smoke check)
# ==============================================================================
cmd_verify() {
  local failures=0

  log_sec "1. Nginx Config Test"
  if nginx -t; then
    log_ok "nginx -t passed."
  else
    log_error "nginx -t FAILED."
    failures=$((failures + 1))
  fi

  log_sec "2. Supervisor Status"
  if command -v supervisorctl >/dev/null 2>&1; then
    local sup_out
    sup_out="$(supervisorctl status || true)"
    printf '%s\n' "$sup_out"
    if printf '%s\n' "$sup_out" | grep -Eq "^${WORKER_PROGRAM}.*RUNNING"; then
      log_ok "Supervisor ${WORKER_PROGRAM} is RUNNING."
    else
      log_error "Supervisor ${WORKER_PROGRAM} is NOT RUNNING."
      failures=$((failures + 1))
    fi
    if printf '%s\n' "$sup_out" | grep -Eq "^laravel-worker"; then
      log_warn "Detected extra 'laravel-worker' group alongside '${WORKER_PROGRAM}'."
    fi
  else
    log_error "supervisorctl not found."
    failures=$((failures + 1))
  fi

  log_sec "3. Redis & PHP 8.3 Redis Module"
  local env_queue env_cache env_session env_redis_client redis_expected=0
  env_cache="$(get_env_value CACHE_STORE "$ENV_FILE" || true)"
  env_queue="$(get_env_value QUEUE_CONNECTION "$ENV_FILE" || true)"
  env_session="$(get_env_value SESSION_DRIVER "$ENV_FILE" || true)"
  env_redis_client="$(get_env_value REDIS_CLIENT "$ENV_FILE" || true)"
  log_info ".env drivers: CACHE_STORE=${env_cache:-<unset>} QUEUE_CONNECTION=${env_queue:-<unset>} SESSION_DRIVER=${env_session:-<unset>} REDIS_CLIENT=${env_redis_client:-<unset>}"

  if [[ "$env_cache" == "redis" || "$env_queue" == "redis" || "$env_session" == "redis" ]]; then
    redis_expected=1
  fi

  if "$PHP_BIN" -m | grep -qi '^redis$'; then
    log_ok "php8.3 -m: redis module loaded."
  elif [[ "$redis_expected" -eq 1 ]]; then
    log_error "php8.3 -m: redis module NOT loaded, but .env uses redis!"
    failures=$((failures + 1))
  else
    log_info "php8.3 -m: redis module not installed (Phase 2 not enabled yet)."
  fi

  if command -v redis-cli >/dev/null 2>&1; then
    local ping_out
    ping_out="$(redis-cli ping 2>/dev/null || true)"
    if [[ "$ping_out" == "PONG" ]]; then
      log_ok "redis-cli ping: PONG"
    elif [[ "$redis_expected" -eq 1 ]]; then
      log_error "redis-cli ping failed (got '${ping_out:-<empty>}') while .env uses redis!"
      failures=$((failures + 1))
    else
      log_warn "redis-cli installed but ping returned '${ping_out:-<empty>}'."
    fi
  elif [[ "$redis_expected" -eq 1 ]]; then
    log_error "redis-cli not found while .env uses redis!"
    failures=$((failures + 1))
  else
    log_info "redis-server/redis-cli not installed (Phase 2 not enabled yet)."
  fi

  log_sec "4. HTTPS Health & /apps Access Control Smoke Checks"
  if curl -fsSI "https://${API_DOMAIN}/up" >/dev/null; then
    log_ok "GET https://${API_DOMAIN}/up succeeded (2xx)."
  else
    log_error "GET https://${API_DOMAIN}/up FAILED."
    failures=$((failures + 1))
  fi

  local apps_code
  apps_code="$(curl -s -o /dev/null -w "%{http_code}" "https://${API_DOMAIN}/apps" || echo "000")"
  if [[ "$apps_code" == "403" ]]; then
    log_ok "GET https://${API_DOMAIN}/apps returned HTTP 403 (localhost-only restriction active)."
  else
    log_error "GET https://${API_DOMAIN}/apps returned HTTP ${apps_code} (expected 403)."
    failures=$((failures + 1))
  fi

  log_sec "5. Laravel Scheduler Cron"
  if scheduler_cron_exists; then
    log_ok "Laravel Scheduler cron is present."
  else
    log_error "Laravel Scheduler cron is MISSING."
    failures=$((failures + 1))
  fi

  log_sec "6. Required .env Keys (Secret Values Redacted)"
  local req_key key_status
  for req_key in FRONTEND_URL TELEGRAM_WEBHOOK_SECRET; do
    key_status="$(check_env_key_presence "$req_key" "$ENV_FILE")"
    if [[ "$key_status" == "SET" ]]; then
      log_ok ".env key ${req_key}: SET (redacted)"
    else
      log_error ".env key ${req_key}: ${key_status}"
      failures=$((failures + 1))
    fi
  done

  log_sec "Verification Summary"
  if [[ "$failures" -eq 0 ]]; then
    log_ok "ALL VERIFICATION CHECKS PASSED."
    return 0
  else
    log_error "VERIFICATION COMPLETED WITH ${failures} FAILURE(S)."
    return 1
  fi
}

# ------------------------------------------------------------------------------
# Main Entrypoint
# ------------------------------------------------------------------------------
main() {
  if [[ "$#" -ne 1 ]]; then
    usage
    exit 1
  fi

  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --check)
      require_root
      cmd_check
      ;;
    --phase1)
      require_root
      cmd_phase1
      ;;
    --phase2-redis)
      require_root
      cmd_phase2_redis
      ;;
    --verify)
      require_root
      cmd_verify
      ;;
    *)
      log_error "Unknown option: $1"
      usage
      exit 1
      ;;
  esac
}

main "$@"
