#!/usr/bin/env bash
# Build and deploy the upload service to Cloud Run from the command line.
#
#   cp .env.example .env   # once: fill in your project, bucket and secret
#   ./deploy.sh
#
# Settings come from .env, or from the environment, which wins. Cloud Build builds the Dockerfile in this
# folder, so Docker is not needed on this machine. Run the one-time setup in README.md first.
set -euo pipefail
cd "$(dirname "$0")"

if [[ -f .env ]]; then
  # Values already in the environment win over the file
  # "|| -n" keeps a last line that has no newline
  while IFS='=' read -r name value || [[ -n "$name" ]]; do
    [[ -z "$name" || "$name" == \#* ]] && continue
    # Drop one pair of quotes, as npm start's node --env-file does, so both read the same value
    [[ "$value" =~ ^\"(.*)\"$ || "$value" =~ ^\'(.*)\'$ ]] && value="${BASH_REMATCH[1]}"
    [[ -z "${!name:-}" ]] && export "$name=$value"
  done < .env
fi

: "${PROJECT:?Set PROJECT in .env}"
: "${REGION:?Set REGION in .env}"
: "${BUCKET:?Set BUCKET in .env}"
: "${UPLOAD_SECRET:?Set UPLOAD_SECRET in .env}"
SERVICE="${SERVICE:-email-images}"
SERVICE_ACCOUNT="${SERVICE_ACCOUNT:-email-images@${PROJECT}.iam.gserviceaccount.com}"
MAX_INSTANCES="${MAX_INSTANCES:-10}"

env_vars="^|^BUCKET=${BUCKET}|UPLOAD_SECRET=${UPLOAD_SECRET}"
[[ -n "${FOLDERS:-}" ]] && env_vars+="|FOLDERS=${FOLDERS}"
[[ -n "${PUBLIC_BASE_URL:-}" ]] && env_vars+="|PUBLIC_BASE_URL=${PUBLIC_BASE_URL}"
[[ -n "${MAX_WIDTH:-}" ]] && env_vars+="|MAX_WIDTH=${MAX_WIDTH}"
[[ -n "${MAX_UPLOAD_MB:-}" ]] && env_vars+="|MAX_UPLOAD_MB=${MAX_UPLOAD_MB}"

echo "Deploying ${SERVICE} to ${PROJECT} (${REGION})"

# --allow-unauthenticated: Apps Script can't sign in to Cloud Run, so the service is reachable and checks the
# shared secret itself.
# --max-instances caps the cost if someone floods it. Resizing a large image takes memory, so each instance
# gets 1 GiB and handles at most 20 uploads at once.
gcloud run deploy "$SERVICE" \
  --source . \
  --project "$PROJECT" \
  --region "$REGION" \
  --service-account "$SERVICE_ACCOUNT" \
  --allow-unauthenticated \
  --set-env-vars "$env_vars" \
  --memory 1Gi \
  --concurrency 20 \
  --cpu 1 \
  --max-instances "$MAX_INSTANCES" \
  --quiet

url="$(gcloud run services describe "$SERVICE" --project "$PROJECT" --region "$REGION" --format 'value(status.url)')"
echo
echo "Upload: ${url}/upload"
echo "Touch:  ${url}/touch"
curl -fsS "${url}/healthz" >/dev/null && echo "Health check passed"
