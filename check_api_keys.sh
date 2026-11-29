#!/usr/bin/env bash
# ==============================================================================
# API Key Quota, Consumption & Health Monitor
# System: Automated Resume Analysis (Mariwasa Siam Ceramics)
# ==============================================================================

set -e

# Default settings
DEFAULT_DAILY_QUOTA=1500  # Default Google AI Studio Free Tier limit (1,500 RPD)
DAILY_QUOTA=${DAILY_QUOTA:-$DEFAULT_DAILY_QUOTA}
CHECK_LIVE=true
WATCH_MODE=false
WATCH_INTERVAL=5
ENV_FILE=".env"
SHOW_OTHER_KEYS=true

# Parse arguments
while [[ "$#" -gt 0 ]]; do
    case $1 in
        --quota|-q)
            DAILY_QUOTA="$2"
            shift 2
            ;;
        --no-live)
            CHECK_LIVE=false
            shift
            ;;
        --gemini-only)
            SHOW_OTHER_KEYS=false
            shift
            ;;
        --watch|-w)
            WATCH_MODE=true
            if [[ -n "$2" && "$2" =~ ^[0-9]+$ ]]; then
                WATCH_INTERVAL="$2"
                shift 2
            else
                shift
            fi
            ;;
        --env|-e)
            ENV_FILE="$2"
            shift 2
            ;;
        --help|-h)
            echo "API Key Consumption & Quota Monitor"
            echo "Usage: ./check_api_keys.sh [OPTIONS]"
            echo ""
            echo "Options:"
            echo "  -q, --quota <NUM>    Set daily request quota baseline per key (default: 1500)"
            echo "  -w, --watch [SEC]    Auto-refresh monitor every SEC seconds (default: 5)"
            echo "  --gemini-only        Display only Gemini API keys"
            echo "  --no-live            Skip live endpoint probe calls"
            echo "  -e, --env <PATH>     Path to .env file (default: .env)"
            echo "  -h, --help           Show this help message"
            exit 0
            ;;
        *)
            echo "Unknown option: $1"
            echo "Run ./check_api_keys.sh --help for available options."
            exit 1
            ;;
    esac
done

# Locate .env file
if [[ ! -f "$ENV_FILE" ]]; then
    if [[ -f "backend/.env" ]]; then
        ENV_FILE="backend/.env"
    else
        echo "Error: .env file not found at $ENV_FILE or backend/.env"
        exit 1
    fi
fi

# Main monitoring execution
run_monitor() {
    clear 2>/dev/null || true
    echo -e "\033[1m\033[38;5;51m========================================================================================\033[0m"
    echo -e "\033[1m\033[38;5;51m                     API KEY CONSUMPTION & HEALTH MONITOR                               \033[0m"
    echo -e "\033[1m\033[38;5;51m========================================================================================\033[0m"
    echo -e "\033[2mTimestamp: $(date '+%Y-%m-%d %H:%M:%S')  |  Source: $ENV_FILE  |  Daily Baseline: ${DAILY_QUOTA} reqs/key\033[0m"
    echo ""

    # Execute Python analysis script
    python3 - "$ENV_FILE" "$DAILY_QUOTA" "$CHECK_LIVE" "$SHOW_OTHER_KEYS" << 'EOF'
import sys
import os
import re
import json
import subprocess
import requests

env_path = sys.argv[1]
daily_quota = int(sys.argv[2])
check_live = sys.argv[3].lower() == "true"
show_other = sys.argv[4].lower() == "true"

# Terminal formatting
BOLD = "\033[1m"
DIM = "\033[2m"
GREEN = "\033[38;5;48m"
YELLOW = "\033[38;5;220m"
RED = "\033[38;5;196m"
CYAN = "\033[38;5;51m"
BLUE = "\033[38;5;75m"
MAGENTA = "\033[38;5;207m"
GRAY = "\033[38;5;244m"
RESET = "\033[0m"

env_vars = {}
if os.path.exists(env_path):
    with open(env_path, "r", encoding="utf-8", errors="ignore") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#"):
                continue
            if "=" in line:
                k, v = line.split("=", 1)
                env_vars[k.strip()] = v.strip().strip('"').strip("'")

# 1. Parse Gemini Keys
keys = []
gemini_keys_raw = env_vars.get("GEMINI_API_KEYS", "")
if gemini_keys_raw:
    parts = [p.strip() for p in re.split(r"[,;\n]+", gemini_keys_raw) if p.strip()]
    keys.extend(parts)

for k, v in env_vars.items():
    if re.match(r"^GEMINI_API_KEY(_\d+)?$", k) and v and v not in keys:
        keys.append(v)

seen = set()
ordered_keys = []
for k in keys:
    if k not in seen:
        seen.add(k)
        ordered_keys.append(k)

total_keys = len(ordered_keys)

# 2. Try to fetch backend live stats from docker container if running
backend_stats = {}
try:
    cmd = [
        "docker", "exec", "resume_analysis_backend", "python", "-c",
        "from app.utils.gemini_client import get_gemini_client; "
        "import json; print(json.dumps(get_gemini_client().get_status()))"
    ]
    proc = subprocess.run(cmd, stdout=subprocess.PIPE, stderr=subprocess.PIPE, timeout=4, text=True)
    if proc.returncode == 0:
        backend_stats = json.loads(proc.stdout.strip())
except Exception:
    backend_stats = {}

keys_summary_map = {}
if backend_stats and "keys" in backend_stats:
    for idx, kinfo in enumerate(backend_stats.get("keys", [])):
        keys_summary_map[idx] = kinfo

print(f"{BOLD}1. GEMINI AI ROTATION POOL{RESET}")
print(f"   Pool Size:           {total_keys} keys configured")
pool_health = backend_stats.get("health", "ready").upper()
health_color = GREEN if pool_health in ("HEALTHY", "READY") else (YELLOW if "FAILOVER" in pool_health or "COOLDOWN" in pool_health else RED)
print(f"   Pool Status:         {health_color}{pool_health}{RESET}")
if backend_stats.get("active_key_label"):
    print(f"   Active Primary Key:  {backend_stats.get('active_key_label')}")
print("")

# Header Table
print(f"{BOLD} {'#':<2}  {'KEY (MASKED)':<17} {'STATUS':<12}  {'CONSUMPTION BAR':<16}  {'USAGE (USED/LIMIT)':<18} {'USAGE %':<9} {'RATE LIMITS'}{RESET}")
print(f"{GRAY}{'-'*92}{RESET}")

total_requests_all = 0
total_limit_all = total_keys * daily_quota
exhausted_count = 0
invalid_count = 0
active_count = 0

for idx, key in enumerate(ordered_keys):
    masked = key[:7] + "..." + key[-5:] if len(key) > 14 else key
    k_stat = keys_summary_map.get(idx, {})
    
    app_requests = k_stat.get("total_requests", 0)
    rate_limits = k_stat.get("rate_limit_count", 0)
    cooldown_rem = k_stat.get("cooldown_remaining_seconds", 0.0)
    app_status = k_stat.get("status", "available").lower()
    
    total_requests_all += app_requests
    
    # Live probe check if enabled
    live_status_code = None
    live_err_msg = ""
    if check_live:
        probe_url = f"https://generativelanguage.googleapis.com/v1beta/models/gemini-3.8-flash:countTokens?key={key}"
        try:
            r = requests.post(probe_url, json={"contents": [{"parts": [{"text": "ping"}]}]}, timeout=4)
            live_status_code = r.status_code
            if live_status_code != 200:
                try:
                    err_json = r.json()
                    live_err_msg = err_json.get("error", {}).get("status", "") or err_json.get("error", {}).get("message", "")[:25]
                except Exception:
                    live_err_msg = r.text[:25]
        except Exception as e:
            live_err_msg = "TIMEOUT/NET_ERR"

    # Determine status & consumption percentage
    # If 429 received from Google, quota is 100% exhausted right now
    if live_status_code == 429 or app_status == "cooldown" or cooldown_rem > 0:
        raw_status = "EXHAUSTED"
        status_color = RED
        pct = 100.0
        used_display = f"{daily_quota} / {daily_quota} reqs"
        exhausted_count += 1
    elif live_status_code in (400, 403):
        raw_status = "INVALID"
        status_color = MAGENTA
        pct = 100.0
        used_display = f"Rejected ({live_status_code})"
        invalid_count += 1
    elif live_status_code == 200 or app_status == "available":
        raw_status = "ACTIVE"
        status_color = GREEN
        pct = (app_requests / daily_quota) * 100.0
        pct = min(100.0, max(0.0, pct))
        used_display = f"{app_requests} / {daily_quota} reqs"
        active_count += 1
    else:
        raw_status = live_err_msg or "UNKNOWN"
        status_color = YELLOW
        pct = (app_requests / daily_quota) * 100.0
        pct = min(100.0, max(0.0, pct))
        used_display = f"{app_requests} / {daily_quota} reqs"

    status_formatted = f"{status_color}● {raw_status:<10}{RESET}"

    # Build ASCII progress bar (16 chars wide)
    bar_width = 16
    filled = int(round((pct / 100.0) * bar_width))
    empty = bar_width - filled
    
    if pct >= 90.0:
        bar_color = RED
    elif pct >= 70.0:
        bar_color = YELLOW
    else:
        bar_color = GREEN
        
    bar_str = f"{bar_color}{'█'*filled}{GRAY}{'░'*empty}{RESET}"
    pct_formatted = f"{bar_color}{pct:>5.1f}%{RESET}"
    
    extra_info = f"{rate_limits} hits"
    if cooldown_rem > 0:
        extra_info += f" ({cooldown_rem:.0f}s cd)"

    print(f" {idx+1:<2}  {masked:<17} {status_formatted}  {bar_str}  {used_display:<18} {pct_formatted}    {extra_info}")

print(f"{GRAY}{'-'*92}{RESET}")

# Total Pool Aggregation
total_pct = (total_requests_all / total_limit_all) * 100.0 if total_limit_all > 0 else 0.0
total_filled = int(round((total_pct / 100.0) * 24))
total_empty = 24 - total_filled
total_bar_color = RED if total_pct >= 90.0 else (YELLOW if total_pct >= 70.0 else GREEN)
total_bar_str = f"{total_bar_color}{'█'*total_filled}{GRAY}{'░'*total_empty}{RESET}"

print(f"{BOLD}TOTAL POOL CONSUMPTION:{RESET}")
print(f"  Progress:     {total_bar_str}  {total_bar_color}{total_pct:5.2f}%{RESET} ({total_requests_all:,} / {total_limit_all:,} total pool requests)")
print(f"  Key Summary:  {GREEN}{active_count} Active{RESET}  |  {RED}{exhausted_count} Exhausted/Cooldown{RESET}  |  {MAGENTA}{invalid_count} Invalid{RESET}")

if backend_stats and "totals" in backend_stats:
    totals = backend_stats["totals"]
    print(f"  App Totals:   {totals.get('successes', 0):,} successes, {totals.get('failures', 0):,} failures, {totals.get('rotations', 0):,} key rotations")

# 3. Auxiliary API Services Section
if show_other:
    print(f"\n{BOLD}2. OTHER CONFIGURED API SERVICES{RESET}")
    print(f"{GRAY}{'-'*92}{RESET}")
    
    # SMS Gateway (IPROG SMS)
    sms_token = env_vars.get("IPROG_SMS_API_TOKEN", "")
    if sms_token:
        masked_sms = sms_token[:6] + "..." + sms_token[-4:]
        sms_url = "https://www.iprogsms.com/api/v1/account/sms_credits"
        sms_status = f"{YELLOW}NOT TESTED{RESET}"
        sms_balance = "N/A"
        if check_live:
            try:
                s_resp = requests.get(sms_url, params={"api_token": sms_token}, timeout=4)
                if s_resp.status_code == 200:
                    s_data = s_resp.json()
                    sms_balance = str(s_data.get("data", {}).get("load_balance", "0.0"))
                    sms_status = f"{GREEN}● ACTIVE{RESET}"
                else:
                    sms_status = f"{RED}● ERROR ({s_resp.status_code}){RESET}"
            except Exception:
                sms_status = f"{YELLOW}TIMEOUT{RESET}"
        print(f"  • {BOLD}IPROG SMS API:{RESET}        {masked_sms:<16} Status: {sms_status}   Balance: {BOLD}{sms_balance} credits{RESET}")
    
    # Supabase Storage
    sb_url = env_vars.get("SUPABASE_URL", "")
    sb_anon = env_vars.get("SUPABASE_ANON_KEY", "")
    if sb_url and sb_anon:
        masked_sb = sb_anon[:8] + "..." + sb_anon[-5:]
        sb_status = f"{YELLOW}CONFIGURED{RESET}"
        if check_live:
            try:
                sb_resp = requests.get(f"{sb_url.rstrip('/')}/storage/v1/bucket", headers={"apikey": sb_anon, "Authorization": f"Bearer {sb_anon}"}, timeout=4)
                if sb_resp.status_code == 200:
                    sb_status = f"{GREEN}● CONNECTED{RESET}"
                else:
                    sb_status = f"{YELLOW}HTTP {sb_resp.status_code}{RESET}"
            except Exception:
                sb_status = f"{YELLOW}TIMEOUT{RESET}"
        print(f"  • {BOLD}Supabase Storage:{RESET}     {masked_sb:<16} Status: {sb_status}   Host: {sb_url}")
    
    # Google Calendar OAuth
    gclient_id = env_vars.get("GOOGLE_CLIENT_ID", "")
    if gclient_id:
        masked_gid = gclient_id[:12] + "..." + gclient_id[-10:]
        print(f"  • {BOLD}Google OAuth Client:{RESET}  {masked_gid:<16} Status: {GREEN}● CONFIGURED{RESET}")

print(f"\n{DIM}Note: Gemini Free Tier quota resets daily at 00:00 Pacific Time (16:00 Manila Time).{RESET}")
EOF
}

# Run once or in loop
if [ "$WATCH_MODE" = true ]; then
    trap 'echo -e "\n\033[1mExiting monitor...\033[0m"; exit 0' INT TERM
    while true; do
        run_monitor
        echo ""
        echo -e "\033[2mAuto-refreshing every ${WATCH_INTERVAL}s. Press Ctrl+C to exit.\033[0m"
        sleep "$WATCH_INTERVAL"
    done
else
    run_monitor
fi
