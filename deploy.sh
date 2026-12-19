#!/usr/bin/env bash
# Build and deploy the upload service to Cloud Run from the command line.
#
#   cp deploy.env.example deploy.env   # once: fill in your project, bucket and origins
#   ./deploy.sh
#
# Settings come from deploy.env, or from the environment, which wins. Cloud Build builds the Dockerfile in this
# folder, so Docker is not needed on this machine. Run the one-time setup in README.md first.
set -euo pipefail
cd "$(dirname "$0")"

if [[ -f deploy.env ]]; then
  # Values already in the environment win over the file
  while IFS='=' read -r name value; do
    [[ -z "$name" || "$name" == \#* ]] && continue
    [[ -z "${!name:-}" ]] && export "$name=$value"
  done < deploy.env
fi

: "${PROJECT:?Set PROJECT in deploy.env}"
: "${REGION:?Set REGION in deploy.env}"
: "${BUCKET:?Set BUCKET in deploy.env}"
SERVICE="${SERVICE:-email-images}"
SERVICE_ACCOUNT="${SERVICE_ACCOUNT:-email-images@${PROJECT}.iam.gserviceaccount.com}"
MAX_INSTANCES="${MAX_INSTANCES:-10}"
# The Secret Manager secret holding the shared secret; see README.md
SECRET_NAME="${SECRET_NAME:-email-images-upload-secret}"

env_vars="^|^BUCKET=${BUCKET}"
[[ -n "${FOLDERS:-}" ]] && env_vars+="|FOLDERS=${FOLDERS}"
[[ -n "${PUBLIC_BASE_URL:-}" ]] && env_vars+="|PUBLIC_BASE_URL=${PUBLIC_BASE_URL}"
[[ -n "${MAX_WIDTH:-}" ]] && env_vars+="|MAX_WIDTH=${MAX_WIDTH}"
[[ -n "${MAX_UPLOAD_MB:-}" ]] && env_vars+="|MAX_UPLOAD_MB=${MAX_UPLOAD_MB}"

echo "Deploying ${SERVICE} to ${PROJECT} (${REGION})"

# --allow-unauthenticated: Apps Script can't sign in to Cloud Run, so the service is reachable and checks the
# shared secret itself. The secret comes from Secret Manager, so it isn't stored in the service's settings.
# --max-instances caps the cost if someone floods it. Resizing a large image takes memory, so each instance
# gets 1 GiB and handles at most 20 uploads at once.
gcloud run deploy "$SERVICE" \
  --source . \
  --project "$PROJECT" \
  --region "$REGION" \
  --service-account "$SERVICE_ACCOUNT" \
  --allow-unauthenticated \
  --set-env-vars "$env_vars" \
  --set-secrets "UPLOAD_SECRET=${SECRET_NAME}:latest" \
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
