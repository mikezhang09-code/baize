#!/bin/bash
# One-time Google Cloud setup for the Baize table server on Cloud Run.
# Run it in Cloud Shell (https://shell.cloud.google.com), signed in as the project's owner:
#
#   bash setup-gcloud.sh YOUR_PROJECT_ID [region]
#
# The project must already exist and have a billing account linked (Cloud Run asks for
# one even inside the free tier). The region defaults to us-central1 (Iowa): Cloud Run's
# free hours apply in any lower-price (Tier 1) region, and a US region also gets the free
# 1 GB a month of data out within North America. Safe to run again: it skips what already exists.
#
# What it makes, with no more access than the deploy needs:
#  - Artifact Registry repository "baize" for the server's images, keeping the 3 newest.
#  - Service account baize-run: the identity the game server runs as. No roles at all.
#  - Service account baize-deploy: what GitHub Actions deploys as. It may push images to
#    the "baize" repository, update Cloud Run services and run them as baize-run. Nothing else.
#  - A workload identity pool "github" that lets only mikezhang09-code/baize's Actions
#    act as baize-deploy, with short-lived tokens. No key file is created.
#  - Cloud Run service "baize", started with Google's sample page, public, at most one
#    instance. The first Actions run replaces the sample page with the game.
# At the end it prints the three repository variables to save in GitHub.
set -euo pipefail

PROJECT_ID="${1:?usage: bash setup-gcloud.sh PROJECT_ID [region]}"
REGION="${2:-us-central1}"
REPO="mikezhang09-code/baize"
SERVICE="baize"
POOL="github"
PROVIDER="baize-repo"
RUN_SA="baize-run@${PROJECT_ID}.iam.gserviceaccount.com"
DEPLOY_SA="baize-deploy@${PROJECT_ID}.iam.gserviceaccount.com"

gcloud config set project "$PROJECT_ID" >/dev/null
PROJECT_NUMBER="$(gcloud projects describe "$PROJECT_ID" --format='value(projectNumber)')"
echo "Project $PROJECT_ID ($PROJECT_NUMBER), region $REGION"

echo "1/6 Turning on Cloud Run, Artifact Registry and workload identity…"
gcloud services enable run.googleapis.com artifactregistry.googleapis.com iam.googleapis.com \
  iamcredentials.googleapis.com sts.googleapis.com

echo "2/6 Image repository…"
if ! gcloud artifacts repositories describe baize --location "$REGION" >/dev/null 2>&1; then
  gcloud artifacts repositories create baize --repository-format docker --location "$REGION" \
    --description "Baize table server images"
fi
policy="$(mktemp)"
cat > "$policy" <<'JSON'
[
  {"name": "delete-old", "action": {"type": "Delete"}, "condition": {"olderThan": "1d"}},
  {"name": "keep-newest-3", "action": {"type": "Keep"}, "mostRecentVersions": {"keepCount": 3}}
]
JSON
gcloud artifacts repositories set-cleanup-policies baize --location "$REGION" --policy "$policy" --no-dry-run >/dev/null
rm -f "$policy"

echo "3/6 Service accounts…"
gcloud iam service-accounts describe "$RUN_SA" >/dev/null 2>&1 ||
  gcloud iam service-accounts create baize-run --display-name "Baize table server (runs the game)"
gcloud iam service-accounts describe "$DEPLOY_SA" >/dev/null 2>&1 ||
  gcloud iam service-accounts create baize-deploy --display-name "Baize deploys from GitHub Actions"

echo "4/6 What baize-deploy may do…"
gcloud artifacts repositories add-iam-policy-binding baize --location "$REGION" \
  --member "serviceAccount:$DEPLOY_SA" --role roles/artifactregistry.writer >/dev/null
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member "serviceAccount:$DEPLOY_SA" --role roles/run.developer --condition=None >/dev/null
gcloud iam service-accounts add-iam-policy-binding "$RUN_SA" \
  --member "serviceAccount:$DEPLOY_SA" --role roles/iam.serviceAccountUser >/dev/null

echo "5/6 Letting only $REPO's Actions act as baize-deploy…"
gcloud iam workload-identity-pools describe "$POOL" --location global >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools create "$POOL" --location global --display-name "GitHub Actions"
gcloud iam workload-identity-pools providers describe "$PROVIDER" --location global --workload-identity-pool "$POOL" >/dev/null 2>&1 ||
  gcloud iam workload-identity-pools providers create-oidc "$PROVIDER" --location global --workload-identity-pool "$POOL" \
    --display-name "baize repository" \
    --issuer-uri "https://token.actions.githubusercontent.com" \
    --attribute-mapping "google.subject=assertion.sub,attribute.repository=assertion.repository" \
    --attribute-condition "assertion.repository == '${REPO}'"
gcloud iam service-accounts add-iam-policy-binding "$DEPLOY_SA" --role roles/iam.workloadIdentityUser \
  --member "principalSet://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/attribute.repository/${REPO}" >/dev/null

echo "6/6 Cloud Run service \"$SERVICE\"…"
if ! gcloud run services describe "$SERVICE" --region "$REGION" >/dev/null 2>&1; then
  gcloud run deploy "$SERVICE" --image us-docker.pkg.dev/cloudrun/container/hello --region "$REGION" \
    --service-account "$RUN_SA" --cpu 1 --memory 512Mi --cpu-throttling \
    --min-instances 0 --max-instances 1 --timeout 3600 --allow-unauthenticated --quiet
fi
URL="$(gcloud run services describe "$SERVICE" --region "$REGION" --format='value(status.url)')"

cat <<EOF

Done. The service answers at $URL (Google's sample page until the first deploy).

Save these as repository variables in GitHub: mikezhang09-code/baize > Settings >
Secrets and variables > Actions > Variables tab > New repository variable.
None of them is secret.

GCP_PROJECT_ID   = $PROJECT_ID
GCP_WIF_PROVIDER = projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/${POOL}/providers/${PROVIDER}
GCP_DEPLOY_SA    = $DEPLOY_SA
EOF
if [ "$REGION" != "us-central1" ]; then echo "GCP_REGION       = $REGION"; fi
