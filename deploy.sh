#!/usr/bin/env bash
# Update an existing RAL Attendance deployment on the Lightsail instance.
set -Eeuo pipefail

PROJECT_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)"
BACKEND_DIR="$PROJECT_DIR/backend"
FRONTEND_DIST="$PROJECT_DIR/frontend/dist"
WEB_ROOT="${WEB_ROOT:-/var/www/ral-attendance}"
API_PROCESS="${API_PROCESS:-ral-attendance}"
SCHEDULER_PROCESS="${SCHEDULER_PROCESS:-ral-attendance-scheduler}"
READY_URL="${READY_URL:-http://127.0.0.1:4000/ready}"
BUILD_ONLY=false

usage() {
  cat <<'EOF'
Usage: bash deploy.sh [--no-restart]

Install dependencies and build the frontend, then restart the existing PM2
API and scheduler and publish the frontend. Pull changes before running it.

  --no-restart  Install and build only; do not restart or publish.

Overrides: WEB_ROOT, API_PROCESS, SCHEDULER_PROCESS, READY_URL.
This script does not pull Git changes, run database migrations, or seed data.
EOF
}

for arg in "$@"; do
  case "$arg" in
    --no-restart) BUILD_ONLY=true ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown option: $arg" >&2; usage >&2; exit 2 ;;
  esac
done

require_command() {
  command -v "$1" >/dev/null 2>&1 || { echo "Required command not found: $1" >&2; exit 1; }
}

require_command node
require_command npm
[[ -f "$PROJECT_DIR/package-lock.json" && -f "$BACKEND_DIR/package.json" && -f "$PROJECT_DIR/frontend/package.json" ]] || {
  echo "Workspace files not found under $PROJECT_DIR" >&2; exit 1;
}

if [[ "$BUILD_ONLY" == false ]]; then
  require_command pm2
  require_command sudo
  require_command curl
  [[ -f "$BACKEND_DIR/.env" ]] || { echo "Missing backend/.env" >&2; exit 1; }
  for process in "$API_PROCESS" "$SCHEDULER_PROCESS"; do
    pm2 describe "$process" >/dev/null 2>&1 || {
      echo "PM2 process not found: $process. Set it up before deploying." >&2; exit 1;
    }
  done
fi

cd "$PROJECT_DIR"
echo "Installing workspace dependencies..."
npm ci
echo "Building frontend..."
npm run build
[[ -f "$FRONTEND_DIST/index.html" ]] || { echo "Frontend build is missing index.html" >&2; exit 1; }

if [[ "$BUILD_ONLY" == true ]]; then
  echo "Build complete; publication and restarts skipped."
  exit 0
fi

echo "Restarting API: $API_PROCESS"
pm2 restart "$API_PROCESS"
echo "Waiting for API readiness..."
ready=false
for attempt in {1..15}; do
  if curl --fail --silent --show-error --max-time 2 "$READY_URL" >/dev/null 2>&1; then
    ready=true
    break
  fi
  sleep 2
done
if [[ "$ready" != true ]]; then
  echo "API did not become ready. Frontend was not published. Check: pm2 logs $API_PROCESS --lines 50" >&2
  exit 1
fi

echo "Restarting scheduler: $SCHEDULER_PROCESS"
pm2 restart "$SCHEDULER_PROCESS"

echo "Publishing frontend to $WEB_ROOT..."
sudo install -d -m 755 "$WEB_ROOT"
# Keep older hashed assets so browsers with an earlier page can still load them.
sudo cp -a "$FRONTEND_DIST/." "$WEB_ROOT/"
pm2 save
echo "Deployment complete. Verify the app and scheduler logs."
