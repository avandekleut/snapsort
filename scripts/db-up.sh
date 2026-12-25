#!/bin/bash
# Starts the local services (DynamoDB Local, MinIO, Mailpit) and creates the
# table and bucket. Safe to run again; keeps local data.
set -euo pipefail
cd "$(dirname "$0")/.."

if ! docker info >/dev/null 2>&1; then
  echo 'Start Docker first' >&2
  exit 1
fi

env_file=packages/backend/.env
touch "$env_file"
# Adds the settings the example has gained, and changes none that are there.
while IFS= read -r line; do
  if [[ "$line" =~ ^([A-Z_0-9]+)= ]] && ! grep -q "^${BASH_REMATCH[1]}=" "$env_file"; then
    echo "$line" >>"$env_file"
    echo "Added ${BASH_REMATCH[1]} to $env_file"
  fi
done <"$env_file.example"

docker compose up --detach --wait
yarn workspace backend setup:local
echo 'Ready: yarn dev, then http://localhost:5183 (mail at http://localhost:8046)'
