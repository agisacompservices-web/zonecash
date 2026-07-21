#!/bin/bash
# Compiles TypeScript -> dist/ before the app starts, without going
# through the `nest` CLI, and without depending on NPM_USE_PRODUCTION.
#
# This mirrors what we learned deploying agisa-backend (a sibling
# project) to the same EB Node.js/AL2023 platform:
# 1. `NPM_USE_PRODUCTION=false` (set via .ebextensions) is meant to make
#    the main `npm install` step include devDependencies, but its timing
#    relative to a fresh deploy has proven unreliable.
# 2. Even when a package installs successfully by name
#    (`npm install <pkg>`), this image doesn't reliably create a working
#    `node_modules/.bin/<name>` symlink — so anything invoked by bin name
#    (`nest build`, `npx prisma ...`) can fail with "command not found"
#    even though the package is present. Calling each tool's actual JS
#    entry point with `node` sidesteps that entirely.
# 3. The build needs more than just `typescript` — type packages like
#    @types/express are devDependencies too, and a partial install misses
#    them, causing real (not missing-tool) compile errors.
#
# So: force a full dependency install (including devDependencies) every
# time, then compile directly.
#
# Note: this does NOT run `prisma generate`. The generated Prisma client
# (src/generated/client) is committed to the repo, and this app queries
# the DB through @prisma/adapter-mariadb (a JS driver adapter), so no
# downloaded Prisma engine binary is needed at runtime either. Adding a
# `prisma generate` step here would introduce a new network dependency
# (fetching engine binaries from Prisma's CDN) on every deploy for no
# benefit — if you change prisma/schema.prisma, run
# `npm run prisma:generate` locally and commit the updated
# src/generated/client before deploying.
set -euo pipefail

cd /var/app/staging

npm install --include=dev

rm -rf dist
npm run build:no-bin
