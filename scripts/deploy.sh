#!/usr/bin/env bash
# Deploys Snapsort to the personal AWS account (<account-id>, ca-central-1).
# See CLAUDE.md "Deploying". Never prints secrets.
set -euo pipefail

export AWS_PROFILE=personal AWS_REGION=ca-central-1 AWS_DEFAULT_REGION=ca-central-1
ACCOUNT=<account-id>
STACK=Snapsort
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CONF="${SNAPSORT_DEPLOY_ENV:-$HOME/.config/snapsort/deploy.env}"

actual=$(aws sts get-caller-identity --query Account --output text) || {
  echo "AWS session invalid. Run: aws sso login --profile personal" >&2; exit 1; }
[ "$actual" = "$ACCOUNT" ] || { echo "Refusing: account $actual is not $ACCOUNT" >&2; exit 1; }

# Config: created once with random secrets; later edits (AppUrl, MailFrom) stay.
if [ ! -f "$CONF" ]; then
  mkdir -p "$(dirname "$CONF")"; umask 077
  {
    echo "SESSION_SECRET=$(openssl rand -hex 32)"
    echo "ORIGIN_SECRET=$(openssl rand -hex 32)"
    echo "APP_URL=https://example.com"
    echo "MAIL_FROM='snapsort <noreply@example.com>'"
    echo "SES_IDENTITY_ARN=arn:aws:ses:ca-central-1:$ACCOUNT:identity/*"
    echo "FORWARD_TO="
  } > "$CONF"
  chmod 600 "$CONF"
  echo "Created $CONF"
fi
# shellcheck disable=SC1090
set -a; . "$CONF"; set +a
[ -n "${FORWARD_TO:-}" ] || {
  echo "Set FORWARD_TO (your own email address) in $CONF" >&2; exit 1; }

cd "$ROOT/packages/infrastructure"
outputs() { aws cloudformation describe-stacks --stack-name "$STACK" \
  --query "Stacks[0].Outputs[?OutputKey=='$1'].OutputValue" --output text 2>/dev/null || true; }

# The certificate stack is in us-east-1, which needs CDK's bootstrap once too.
aws cloudformation describe-stacks --region us-east-1 --stack-name CDKToolkit >/dev/null 2>&1 ||
  npx cdk bootstrap "aws://$ACCOUNT/us-east-1"

cdk_deploy() {
  # The CloudFront address keeps working beside AppUrl (empty before the first deploy).
  local domain extra="$1"
  domain=$(outputs DistributionDomain)
  if [ -n "$domain" ] && [ "$domain" != "None" ]; then extra="https://$domain"; fi
  npx cdk deploy "$STACK" --require-approval never --outputs-file "$ROOT/packages/infrastructure/dist/outputs.json" \
    --parameters "$STACK:AppUrl=$1" \
    --parameters "$STACK:ExtraOrigin=$extra" \
    --parameters "$STACK:SessionSecret=$SESSION_SECRET" \
    --parameters "$STACK:OriginSecret=$ORIGIN_SECRET" \
    --parameters "$STACK:MailFrom=$MAIL_FROM" \
    --parameters "$STACK:SesIdentityArn=$SES_IDENTITY_ARN" \
    --parameters "$STACK:ForwardTo=$FORWARD_TO"
}

echo "== web build"
(cd "$ROOT" && yarn workspace web build)

echo "== cdk deploy"
cdk_deploy "$APP_URL"

# Account settings and the one active receipt rule set (CloudFormation can't set either).
aws sesv2 put-account-suppression-attributes --suppressed-reasons BOUNCE COMPLAINT
RULES=$(outputs InboundRuleSet)
ACTIVE=$(aws ses describe-active-receipt-rule-set --query Metadata.Name --output text)
if [ -z "$ACTIVE" ] || [ "$ACTIVE" = "None" ]; then
  echo "== activate receipt rule set $RULES"
  aws ses set-active-receipt-rule-set --rule-set-name "$RULES"
elif [ "$ACTIVE" != "$RULES" ]; then
  echo "Another receipt rule set ($ACTIVE) is active; inbound mail is not forwarded." >&2
  exit 1
fi

DOMAIN=$(outputs DistributionDomain)
# Bare CloudFront address: AppUrl must be the distribution itself.
if [ "$APP_URL" = "https://example.com" ]; then
  APP_URL="https://$DOMAIN"
  sed -i '' "s|^APP_URL=.*|APP_URL=$APP_URL|" "$CONF"
  echo "== redeploy with AppUrl=$APP_URL"
  cdk_deploy "$APP_URL"
fi

BUCKET=$(outputs SiteBucketName)
DIST=$(aws cloudfront list-distributions \
  --query "DistributionList.Items[?DomainName=='$DOMAIN'].Id | [0]" --output text)
DIST_DIR="$ROOT/packages/web/dist"

echo "== upload to s3://$BUCKET"
aws s3 sync "$DIST_DIR/assets" "s3://$BUCKET/assets" --delete \
  --cache-control "public,max-age=31536000,immutable"
aws s3 sync "$DIST_DIR" "s3://$BUCKET" --delete --exclude "assets/*" --exclude index.html \
  --cache-control "public,max-age=3600"
aws s3 cp "$DIST_DIR/index.html" "s3://$BUCKET/index.html" \
  --cache-control "no-cache" --content-type "text/html; charset=utf-8"

echo "== invalidate $DIST"
aws cloudfront create-invalidation --distribution-id "$DIST" --paths '/*' --query Invalidation.Id --output text
echo "Live: $APP_URL (also https://$DOMAIN)"
