#!/usr/bin/env bash
set -e

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$PROJECT_ROOT/backend"
PYTHON_EXEC="$BACKEND_DIR/.venv/bin/python"

echo "Stopping backend on port 8000..."
pids=$(lsof -ti :8000 2>/dev/null || true)
if [ -n "$pids" ]; then
    kill -9 $pids 2>/dev/null || true
fi
sleep 1

echo "Starting backend with reload..."
cd "$BACKEND_DIR"
"$PYTHON_EXEC" -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload >> "$PROJECT_ROOT/backend.log" 2>&1 &
NEW_PID=$!
echo "Backend started with PID $NEW_PID"

for i in $(seq 1 20); do
    if curl -s -f -o /dev/null "http://127.0.0.1:8000/docs" 2>/dev/null; then
        echo "✓ Backend is healthy on port 8000"
        exit 0
    fi
    sleep 1
done

echo "⚠ Backend failed to respond within 20s"
exit 1
