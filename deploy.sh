#!/bin/bash
# Deploy helper for the Cloudflare Workers.
#   ./deploy.sh static   -> uploads deploy/index.txt as a text module into the static worker (ASSETS)
#   ./deploy.sh api      -> uploads deploy/worker-api.mjs as the API worker (bindings kept via metadata)
#
# 필요한 환경변수 (저장소에는 값을 넣지 않습니다):
#   CLOUDFLARE_API_TOKEN      Cloudflare API 토큰 (Workers Scripts: Edit)
#   CLOUDFLARE_ACCOUNT_ID     Cloudflare 계정 ID
#   CLOUDFLARE_KV_NAMESPACE_ID  KV 네임스페이스 ID (API 워커 바인딩에 사용)
set -euo pipefail

: "${CLOUDFLARE_API_TOKEN:?CLOUDFLARE_API_TOKEN is required}"
: "${CLOUDFLARE_ACCOUNT_ID:?CLOUDFLARE_ACCOUNT_ID is required}"

HERE="$(cd "$(dirname "$0")" && pwd)"

STATIC_WORKER="${STATIC_WORKER:-cebu-dday-static}"
API_WORKER="${API_WORKER:-cebu-dday}"
COMPAT_DATE="${COMPAT_DATE:-2026-12-14}"

API="https://api.cloudflare.com/client/v4/accounts/$CLOUDFLARE_ACCOUNT_ID/workers"

case "${1:-}" in
  static)
    cd "$HERE/deploy"
    [ -f index.txt ] || { echo "deploy/index.txt 가 없습니다. 먼저 python3 build.py 를 실행하세요." >&2; exit 2; }
    curl -sS -m 120 -X PUT "$API/scripts/$STATIC_WORKER" \
      -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
      -F "metadata={\"main_module\":\"static-worker.mjs\",\"compatibility_date\":\"$COMPAT_DATE\"};type=application/json" \
      -F 'static-worker.mjs=@static-worker.mjs;type=application/javascript+module' \
      -F 'index.txt=@index.txt;type=text/plain' | head -c 900
    ;;
  api)
    : "${CLOUDFLARE_KV_NAMESPACE_ID:?CLOUDFLARE_KV_NAMESPACE_ID is required}"
    cd "$HERE/deploy"
    META="{\"main_module\":\"worker-api.mjs\",\"compatibility_date\":\"$COMPAT_DATE\",\"bindings\":[{\"type\":\"kv_namespace\",\"name\":\"KV\",\"namespace_id\":\"$CLOUDFLARE_KV_NAMESPACE_ID\"},{\"type\":\"service\",\"name\":\"ASSETS\",\"service\":\"$STATIC_WORKER\",\"environment\":\"production\"}]}"
    curl -sS -m 120 -X PUT "$API/scripts/$API_WORKER" \
      -H "Authorization: Bearer $CLOUDFLARE_API_TOKEN" \
      -F "metadata=$META;type=application/json" \
      -F 'worker-api.mjs=@worker-api.mjs;type=application/javascript+module' | head -c 900
    ;;
  *)
    echo "usage: $0 static|api" >&2; exit 2;;
esac
echo
