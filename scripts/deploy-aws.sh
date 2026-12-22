#!/bin/bash
# Build the Rural Dataverse site and publish it to its S3 + CloudFront hosting
# (stack CoriDataverseSite-<env>, apps/cori.data.verse/infra). Run from a Mac with AWS
# credentials for account 312512371189. Never run this from CI: no GitHub
# workflow may hold AWS access.
#
#   scripts/deploy-aws.sh development            build against the development backend and publish
#   scripts/deploy-aws.sh sandbox --dry-run      same for the sandbox site, with `aws s3 sync --dryrun`
set -euo pipefail
cd "$(dirname "$0")/.."
export AWS_DEFAULT_REGION=us-east-1 AWS_PAGER=""
ENV_NAME=${1:?usage: scripts/deploy-aws.sh development|sandbox [--dry-run]}
STACK=CoriDataverseSite-$ENV_NAME
# Each environment's content prefix in the cori.data.verse bucket: synced for the build,
# and fetched by the browser for the agent's page context (PageContextReporter.tsx). The
# bucket grants public GetObject on <prefix>/content/* (infra/cori-data-verse-bucket-policy.json).
# Content prefixes follow `npm run render`'s branches: dev/content from non-main branches,
# prod/content from main (for a future production site).
case "$ENV_NAME" in
  sandbox)     CONTENT_PREFIX=dev ;;
  development) CONTENT_PREFIX=dev ;;
  *) echo "unknown environment: $ENV_NAME" >&2; exit 1 ;;
esac
CONTENT=s3://cori.data.verse/$CONTENT_PREFIX/content/
# Path-style: the bucket's dotted name does not match S3's wildcard TLS certificate.
export NEXT_PUBLIC_CONTENT_BASE_URL=https://s3.us-east-1.amazonaws.com/cori.data.verse/$CONTENT_PREFIX/content
DRY=""; [ "${2:-}" = "--dry-run" ] && DRY="--dryrun"

# `npm run dev` shares this folder: its content watcher reruns prebuild (rm -rf public/content)
# when the sync below changes content/, and `next dev` writes into out/ (distDir). Either
# corrupts the build being uploaded (2026-12-14: half the site went missing). Refuse to run.
if pgrep -f "$PWD/node_modules/.bin/(next dev|chokidar)" >/dev/null; then
  echo "npm run dev (next dev or the content watcher) is running in $PWD." >&2
  echo "Stop it first: it rebuilds public/content and writes to out/ during the deploy." >&2
  exit 1
fi

[ "$(aws sts get-caller-identity --query Account --output text)" = 312512371189 ] || { echo "Not signed in to account 312512371189" >&2; exit 1; }
out() { aws cloudformation describe-stacks --stack-name "$STACK" --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text; }
BUCKET=$(out SiteBucketName); DIST=$(out DistributionId)
[ -n "$BUCKET" ] && [ "$BUCKET" != None ] || { echo "Stack $STACK not deployed (npm run infra:deploy:$ENV_NAME)" >&2; exit 1; }

echo "== outputs: $ENV_NAME"
scripts/outputs.sh "$ENV_NAME"

echo "== content: $CONTENT -> content/"
aws s3 sync "$CONTENT" content/ --delete --only-show-errors
echo "== build"
rm -rf out .next
# The console comes from the deep-agents repo's development branch on GitHub
# (package.json): move the lockfile to that branch's latest commit before building.
npm run console:refresh
NEXT_PUBLIC_BASE_PATH="" npm run build
echo "== upload: out/ -> s3://$BUCKET"
# Hashed Next.js assets never change; everything else must revalidate.
aws s3 sync out/_next/static/ "s3://$BUCKET/_next/static/" $DRY --only-show-errors \
  --cache-control "public, max-age=31536000, immutable"
aws s3 sync out/ "s3://$BUCKET/" $DRY --delete --only-show-errors --exclude "_next/static/*" \
  --cache-control "public, max-age=0, must-revalidate"
if [ -z "$DRY" ]; then
  echo "== invalidate CloudFront $DIST"
  aws cloudfront create-invalidation --distribution-id "$DIST" --paths "/*" --query Invalidation.Id --output text
fi
echo "done"
# The site's address (the stack's SiteUrl). With a custom domain, also the CloudFront
# address (CnameTarget), which works before the domain's CNAME points at it.
echo "== site: $(out SiteUrl)"
CNAME=$(out CnameTarget)
if [ -n "$CNAME" ] && [ "$CNAME" != None ]; then echo "   also: https://$CNAME/"; fi
