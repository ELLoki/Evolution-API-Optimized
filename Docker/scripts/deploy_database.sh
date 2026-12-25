#!/bin/sh
set -e

if [ "$DOCKER_ENV" != "true" ] && [ -f "./Docker/scripts/env_functions.sh" ]; then
    . ./Docker/scripts/env_functions.sh
    export_env_vars
fi

DATABASE_PROVIDER="${DATABASE_PROVIDER:-postgresql}"

if [ "$DATABASE_MIGRATE_ON_BOOT" = "false" ]; then
    echo "Skipping database migrations (DATABASE_MIGRATE_ON_BOOT=false)"
    exit 0
fi

if [ "$DATABASE_PROVIDER" = "postgresql" ] || [ "$DATABASE_PROVIDER" = "mysql" ] || [ "$DATABASE_PROVIDER" = "psql_bouncer" ]; then
    echo "Deploying migrations for $DATABASE_PROVIDER"
    npm run db:deploy
    echo "Migration succeeded"
else
    echo "Error: Database provider $DATABASE_PROVIDER invalid."
    exit 1
fi
