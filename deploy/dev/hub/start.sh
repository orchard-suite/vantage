#!/bin/sh
# Starts one of the hub's commands in a dev cluster environment (dev.yaml).
# dev hands each pod its pieces as variables: the database (DB_HOST, DB_PORT,
# DB_USER, DB_DATABASE), signed in to as the pod's own workload identity,
# and the file store (FILES_URL, FILES_CONTAINER). This turns them into the
# hub's own settings. The two keys come from the environment's namespace and
# database: the same in every pod of one environment, and kept nowhere. A
# copy of a database that another hub wrote keeps its stored credentials
# sealed, since its key is not this one.
set -eu
key() { printf '%s:%s:%s' "$1" "$POD_NAMESPACE" "$DB_HOST" | sha256sum | cut -c1-64; }
export DATABASE_URL="postgres://${DB_USER}@${DB_HOST}:${DB_PORT}/${DB_DATABASE}?sslmode=require"
export DATABASE_AUTH=azure
export BLOB_DRIVER=azure
export AZURE_BLOB_URL="${FILES_URL%/}/${FILES_CONTAINER}"
export SESSION_SECRET="$(key session)"
export SECRETS_KEY="$(key secrets)"
exec /entrypoint.sh "$@"
