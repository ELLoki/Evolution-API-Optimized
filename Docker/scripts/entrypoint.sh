#!/bin/sh
set -e

# Run migrations on boot unless explicitly disabled (e.g. multi-replica PaaS deploys)
if [ "$DATABASE_MIGRATE_ON_BOOT" != "false" ]; then
    sh ./Docker/scripts/deploy_database.sh
fi

# exec replaces the shell so Node.js becomes PID 1 and receives SIGTERM directly for graceful shutdown
exec node --network-family-autoselection-attempt-timeout=1000 dist/main.js
