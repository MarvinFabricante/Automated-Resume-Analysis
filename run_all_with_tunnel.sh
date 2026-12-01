#!/usr/bin/env bash
set -e

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$PROJECT_ROOT/backend"
FRONTEND_DIR="$PROJECT_ROOT/frontend"
VENV_DIR="$BACKEND_DIR/.venv"
BIN_DIR="$PROJECT_ROOT/bin"
TUNNEL_LOG="$PROJECT_ROOT/tunnel.log"
BACKEND_LOG="$PROJECT_ROOT/backend.log"
FRONTEND_LOG="$PROJECT_ROOT/frontend.log"

if command -v cloudflared >/dev/null 2>&1; then
    CLOUDFLARED_BIN="$(command -v cloudflared)"
elif [ -x "$BIN_DIR/cloudflared" ]; then
    CLOUDFLARED_BIN="$BIN_DIR/cloudflared"
else
    echo "✗ cloudflared binary not found in PATH or $BIN_DIR/cloudflared"
    exit 1
fi

cleanup() {
    echo ""
    echo "=== Gracefully stopping all services ==="
    if [ -n "${TUNNEL_PID:-}" ] && kill -0 "$TUNNEL_PID" 2>/dev/null; then
        echo "Stopping Cloudflare Tunnel (PID: $TUNNEL_PID)..."
        kill "$TUNNEL_PID" 2>/dev/null || true
    fi
    if [ -n "${FRONTEND_PID:-}" ] && kill -0 "$FRONTEND_PID" 2>/dev/null; then
        echo "Stopping Next.js Frontend (PID: $FRONTEND_PID)..."
        kill "$FRONTEND_PID" 2>/dev/null || true
    fi
    if [ -n "${BACKEND_PID:-}" ] && kill -0 "$BACKEND_PID" 2>/dev/null; then
        echo "Stopping FastAPI Backend (PID: $BACKEND_PID)..."
        kill "$BACKEND_PID" 2>/dev/null || true
    fi
    exit 0
}

trap cleanup SIGINT SIGTERM EXIT

echo "=========================================================="
echo " Starting Automated Resume Analysis with Cloudflare Tunnel"
echo "=========================================================="

echo "=== 1. Checking port conflicts (8000, 5173) ==="
for port in 8000 5173; do
    pids=$(lsof -ti :$port 2>/dev/null || true)
    if [ -n "$pids" ]; then
        echo "Freeing port $port (killing PIDs: $pids)..."
        kill -9 $pids 2>/dev/null || true
    fi
done

echo "=== 2. Starting FastAPI Backend (Port 8000) ==="
PYTHON_EXEC="$VENV_DIR/bin/python"
if [ ! -f "$PYTHON_EXEC" ]; then
    echo "Python virtual environment not found at $VENV_DIR"
    exit 1
fi

cd "$BACKEND_DIR"
"$PYTHON_EXEC" -m uvicorn main:app --host 127.0.0.1 --port 8000 > "$BACKEND_LOG" 2>&1 &
BACKEND_PID=$!
echo "Backend started (PID: $BACKEND_PID, logs: $BACKEND_LOG)"

echo "=== 3. Starting Next.js Frontend (Port 5173) ==="
cd "$FRONTEND_DIR"
npm run dev > "$FRONTEND_LOG" 2>&1 &
FRONTEND_PID=$!
echo "Frontend started (PID: $FRONTEND_PID, logs: $FRONTEND_LOG)"

echo "=== 4. Waiting for Backend to be ready (http://127.0.0.1:8000/docs) ==="
BACKEND_READY=0
for i in $(seq 1 45); do
    if curl -s -f -o /dev/null "http://127.0.0.1:8000/docs" 2>/dev/null; then
        BACKEND_READY=1
        break
    fi
    sleep 1
done

if [ $BACKEND_READY -eq 1 ]; then
    echo "✓ Backend is healthy and listening on http://127.0.0.1:8000"
else
    echo "⚠ Backend health check timed out. Recent backend logs:"
    tail -n 20 "$BACKEND_LOG" || true
fi

echo "=== 5. Waiting for Frontend to be ready (http://127.0.0.1:5173) ==="
FRONTEND_READY=0
for i in $(seq 1 45); do
    if curl -s -o /dev/null "http://127.0.0.1:5173" 2>/dev/null; then
        FRONTEND_READY=1
        break
    fi
    sleep 1
done

if [ $FRONTEND_READY -eq 1 ]; then
    echo "✓ Frontend is healthy and listening on http://127.0.0.1:5173"
else
    echo "⚠ Frontend health check timed out. Recent frontend logs:"
    tail -n 20 "$FRONTEND_LOG" || true
fi

echo "=== 6. Launching Cloudflare Tunnel ==="
> "$TUNNEL_LOG"
"$CLOUDFLARED_BIN" tunnel --url http://127.0.0.1:5173 > "$TUNNEL_LOG" 2>&1 &
TUNNEL_PID=$!

echo "Waiting for Cloudflare Tunnel URL..."
TUNNEL_URL=""
for i in $(seq 1 40); do
    if grep -E "https://[a-zA-Z0-9-]+\.trycloudflare\.com" "$TUNNEL_LOG" >/dev/null 2>&1; then
        TUNNEL_URL=$(grep -o -E "https://[a-zA-Z0-9-]+\.trycloudflare\.com" "$TUNNEL_LOG" | head -n 1)
        break
    fi
    sleep 1
done

echo ""
echo "=========================================================="
if [ -n "$TUNNEL_URL" ]; then
    echo "🎉 LIVE CLOUDFLARE TUNNEL URL:"
    echo "   $TUNNEL_URL"
    echo "   API Docs: $TUNNEL_URL/docs"
else
    echo "⚠ Could not extract quick tunnel URL yet. Check $TUNNEL_LOG:"
    tail -n 15 "$TUNNEL_LOG" || true
fi
echo "=========================================================="
echo "Services are running in background. Press Ctrl+C to stop."
echo ""

# Keep running and wait for background tunnel process
wait $TUNNEL_PID
