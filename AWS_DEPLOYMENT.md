# Deploying zonecash_backend to AWS Elastic Beanstalk (Node.js platform)

This covers a manual, first deployment. No CI/CD pipeline yet — that's a
follow-up once this path is proven.

This deployment setup was built after deploying the sibling project
`agisa-backend` to the same platform and hitting (and fixing) several
non-obvious failures there. Every workaround below exists because of a
specific, reproduced failure — not speculatively.

## Architecture

```
Internet -> EB load balancer (HTTPS) -> EB environment (Node.js 24, AL2023) -> RDS MySQL/MariaDB
                                                  |                                    |
                                           CloudWatch Logs                    agisa-backend (cross-service API calls)
```

This app runs directly on the Node.js 24 / Amazon Linux 2023 platform —
no Docker. `package.json`'s `engines.node` is set to `24.x` to match
(mismatching it just causes a harmless `EBADENGINE` warning, not a
failure). EB extracts the source bundle, installs dependencies, and runs
the command in `Procfile`.

## Why the deploy is configured the way it is

1. **A build step.** EB's Node.js platform only runs `npm install` then
   the `Procfile` command — it never runs `npm run build`.
   `.platform/hooks/predeploy/01_build.sh` does that here.
2. **A real browser for Puppeteer.** `PdfService` launches Chromium on
   every boot (`onModuleInit`) and throws if it can't, which crashes the
   whole app. Amazon Linux 2023 has no browser preinstalled and no
   `chromium` package in its own repos.
   `.platform/hooks/prebuild/01_install_chrome.sh` installs Google Chrome
   (stable) from Google's own rpm. Because that rpm is x86_64-only,
   **this environment must run on x86_64 instances** (`t3.*`) — not
   arm64/Graviton (`t4g.*`).
3. **The build needs devDependencies** — not just `typescript`, but type
   packages like `@types/express` too — and this platform excludes
   devDependencies from `npm install` by default.
   `.ebextensions/01_environment.config` sets `NPM_USE_PRODUCTION=false`
   to ask for devDependencies, but its timing relative to a fresh deploy
   proved unreliable on agisa-backend. So the predeploy hook runs its own
   `npm install --include=dev` unconditionally instead of trusting that
   property.
4. **This image doesn't reliably create `node_modules/.bin` symlinks**,
   even for packages that installed successfully — confirmed on
   agisa-backend, where `npm install @nestjs/cli` reported success but
   `node_modules/.bin/nest` still didn't work. So the build never goes
   through the `nest` CLI or any other bin name — it calls the TypeScript
   compiler's JS entry point directly with `node`
   (`npm run build:no-bin`). The `prisma:generate`/`migrate:deploy`
   scripts do the same for the Prisma CLI, for the same reason.
5. **A source-code bug that only surfaces at runtime.** `tsconfig.json`
   sets `baseUrl: "./"`, which lets TypeScript type-check bare imports
   like `'src/utility/pdf/pdf.service'` — but `tsc` doesn't rewrite that
   string when it emits JS, so Node's `require()` fails with
   `MODULE_NOT_FOUND` once actually run via `node dist/main` (this exact
   bug existed in agisa-backend too — same template, same mistake). Fixed
   here: `src/utility/pdf/pdf.module.ts` now imports `PdfService` via a
   relative path (`./pdf.service`). If you add new files, prefer relative
   imports over the `src/...` style even though it type-checks fine.

## What does NOT need special handling

- **`src/firebase-adminsdk.json`** (Firebase Admin SDK service account
  key) — read via `path.join(process.cwd(), 'src/firebase-adminsdk.json')`
  in `NotificationsService`, and **`src/email/templates/*.hbs`** — read
  the same way in `EmailService`. Both resolve relative to `process.cwd()`
  at runtime, not `dist/`, and since the whole repo (including `src/`) is
  zipped and deployed, both are already in the right place with no
  asset-copy step needed.
  - Note: `src/firebase-adminsdk.json` is a real private key and isn't
    gitignored. Per your call, it ships inside the deployment zip as-is
    rather than being injected via an environment variable. That means
    it will sit in whatever EB/S3 stores your application version — keep
    that zip file itself somewhere access-controlled, and don't paste its
    contents anywhere else.
- **`src/generated/client`** (the generated Prisma client) — already
  committed, so `prisma generate` doesn't need to run during deploy. This
  app queries via `@prisma/adapter-mariadb`, a JS driver adapter, so no
  downloaded Prisma query-engine binary is needed at runtime either — the
  only thing that would need `prisma generate` is a schema change. If you
  edit `prisma/schema.prisma`, run `npm run prisma:generate` locally and
  commit the updated `src/generated/client` before deploying.

## Prerequisites

- AWS CLI v2, configured (`aws configure`) with a user/role that can create
  Elastic Beanstalk, RDS, IAM, and EC2/ELB resources.
- The EB CLI: `pip install awsebcli --break-system-packages` (or via
  Homebrew: `brew install awsebcli`).
- A VPC with at least two subnets for RDS, and (if you want the EB
  instances in private subnets) a NAT gateway for outbound internet access
  to Cloudinary, Resend, Firebase, Expo, and agisa-backend.
- Your AWS account ID and target region.

```bash
export AWS_REGION=us-east-1        # change to your region
export ACCOUNT_ID=$(aws sts get-caller-identity --query Account --output text)
```

## 1. Smoke-test the build locally

```bash
npm ci
npm run build:no-bin
node dist/main
```

Confirm it logs `Puppeteer browser validation successful.` before you
deploy — if Chromium can't launch on your machine either, fix that first.

## 2. Create the RDS instance

This app connects via `DATABASE_URL` (a `mysql://` connection string,
converted to `mariadb://` internally by `PrismaService`) and the
`@prisma/adapter-mariadb` driver, so either RDS MySQL or RDS for MariaDB
works.

```bash
aws rds create-db-instance \
  --db-instance-identifier zonecash-db \
  --db-instance-class db.t4g.micro \
  --engine mariadb \
  --engine-version 10.11 \
  --master-username zonecash_admin \
  --master-user-password '<CHOOSE_A_STRONG_PASSWORD>' \
  --allocated-storage 20 \
  --db-name zonecash \
  --vpc-security-group-ids <RDS_SECURITY_GROUP_ID> \
  --db-subnet-group-name <YOUR_DB_SUBNET_GROUP> \
  --no-publicly-accessible \
  --backup-retention-period 7
```

Notes:
- `db.t4g.micro` for RDS is fine even though the EB instances must be
  x86_64 — that constraint is about Chrome on the app server, not RDS.
- Keep `--no-publicly-accessible`. Allow inbound 3306 only from the EB
  instances' security group, not `0.0.0.0/0`.
- After the app runs, create a dedicated least-privilege DB user instead
  of using the master user.
- Decide on TLS to RDS (RDS supports it by default) — if required, add
  `?ssl=true` (or the relevant `mariadb`-driver SSL params) to
  `DATABASE_URL` rather than connecting unencrypted over the private VPC.

## 3. Initialize the EB application

```bash
eb init zonecash-backend --region $AWS_REGION
```

When prompted for a platform, pick **Node.js**, then the **Node.js 24**
branch (running on 64-bit Amazon Linux 2023) — matching `engines.node` in
`package.json`. This creates `.elasticbeanstalk/config.yml`.

## 4. Create the environment

```bash
eb create zonecash-backend-prod --instance-type t3.small
```

`t3.small` is a floor, not a target — watch memory after launch (Chrome
is the heaviest part of this app) and size up if the process gets killed.
Don't use `t3.micro`, and don't use any `t4g.*` (arm64) type.

If you plan to run more than one instance, this app doesn't use
WebSockets/`socket.io` (unlike agisa-backend), so load balancer stickiness
isn't required for that reason — but check `NotificationsService`/cron
jobs for any in-memory state that wouldn't behave correctly across
multiple instances before scaling out.

## 5. Set environment variables

`NODE_ENV`, `NPM_USE_PRODUCTION`, `PUPPETEER_SKIP_DOWNLOAD`, and
`PUPPETEER_EXECUTABLE_PATH` are already set via
`.ebextensions/01_environment.config`. Everything else:

```bash
eb setenv \
  DATABASE_URL='mysql://<user>:<password>@<RDS_ENDPOINT>:3306/zonecash' \
  JWT_SECRET='<GENERATE_A_LONG_RANDOM_STRING>' \
  FRONTEND_URL=https://your-frontend-domain.com \
  fromAddress='ZoneCash <contact@zonecashafs.com>' \
  RESEND_API_KEY=<RESEND_API_KEY> \
  CLOUDINARY_CLOUD_NAME=<CLOUDINARY_CLOUD_NAME> \
  CLOUDINARY_API_KEY=<CLOUDINARY_API_KEY> \
  CLOUDINARY_API_SECRET=<CLOUDINARY_API_SECRET> \
  AGISA_API_URL=https://<your-agisa-backend-eb-url> \
  AGISA_API_KEY='<SHARED_SECRET>' \
  ZONE_CASH_REMOTE_FEE=<value-if-you-use-one>
```

Two things worth calling out:

- **`fromAddress` is lowercase-first, unlike every other variable here.**
  `EmailService` reads it as `configService.get<string>('fromAddress')`
  exactly — set it with that exact casing or transactional email sending
  will throw on boot... actually on first use (it's read once in the
  constructor, so a missing value throws immediately when `EmailService`
  is instantiated).
- **`AGISA_API_KEY` is a shared secret with agisa-backend, not just a
  local config value.** zonecash's `ApiKeyGuard` checks incoming
  `X-API-KEY` headers against this value, on the
  `/integrations/agisa/*` routes that agisa-backend calls. On the
  agisa-backend side, the matching values are `LEGACY_FINTECH_API_URL`
  (= this app's deployed base URL) and `LEGACY_FINTECH_API_KEY` (= this
  same secret value). If these don't match exactly across both
  environments, every cross-service call fails with 403, silently from
  either app's own logs alone.

Don't set `PORT` — EB assigns 8080 automatically, and `main.ts` already
falls back to `process.env.PORT || 3000`.

## 6. Configure the health check

In the EB console, Configuration > Load balancer > set the health check
path to `/health`. This app didn't have a health endpoint before this
deploy setup — `src/health/` was added, checking Prisma connectivity via
`SELECT 1`.

## 7. Deploy

```bash
eb deploy
```

Watch for the two hooks in the deploy output / `eb-engine.log`:
`RunAppDeployPreBuildHooks` (installs Chrome) and
`RunAppDeployPreDeployHooks` (runs `npm run build:no-bin`). If either is
missing or errors, the app won't start.

## 8. Run database migrations

```bash
eb ssh
# inside the instance:
cd /var/app/current
npm run migrate:deploy
```

Run this once after the first deploy, and again after every deploy that
includes a new Prisma migration, before real traffic depends on the new
schema.

## 9. Verify

```bash
eb status
eb health
curl https://<YOUR_EB_ENVIRONMENT_URL_OR_DOMAIN>/health
```

Expect `{"status":"ok","database":"up",...}`. Then check `eb logs`, in
`/var/log/web.stdout.log`, for `Puppeteer browser validation
successful.` and `[NotificationsService] Firebase Admin SDK initialized`
— if either is missing, PDF generation or push notifications will fail
respectively (the app will still boot; `NotificationsService` catches its
own Firebase init error).

## Deploying an update later

```bash
eb deploy
```

Run any pending migrations (step 8) before or as part of this, not after.

## Environment variables reference

| Variable | Notes |
|---|---|
| `NODE_ENV` | set via `.ebextensions` — `production` |
| `NPM_USE_PRODUCTION` | set via `.ebextensions` — the build no longer strictly depends on this, but keep it |
| `PUPPETEER_SKIP_DOWNLOAD` | set via `.ebextensions` — `true` |
| `PUPPETEER_EXECUTABLE_PATH` | set via `.ebextensions` — `/usr/bin/google-chrome-stable` |
| `PORT` | leave unset — EB assigns 8080 |
| `DATABASE_URL` | `mysql://user:pass@host:3306/dbname` — converted to `mariadb://` internally |
| `JWT_SECRET` | rotate periodically |
| `FRONTEND_URL` | your real frontend domain |
| `fromAddress` | note the casing — exact string read by `EmailService` |
| `RESEND_API_KEY` | |
| `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET` | |
| `AGISA_API_URL` | agisa-backend's deployed base URL |
| `AGISA_API_KEY` | shared secret — must equal agisa-backend's `LEGACY_FINTECH_API_KEY` |
| `ZONE_CASH_REMOTE_FEE` | optional, has a fallback in `agisa.service.ts` if unset |

## Known gaps to close before this is production-ready

1. **TLS to RDS** — decide and configure via `DATABASE_URL` (see step 2).
2. **No CI/CD** — every deploy above is manual via `eb deploy`.
3. **No autoscaling policy configured by default** — set min/max instance
   counts and a scaling trigger in Configuration > Capacity if traffic
   varies.
4. **Chrome memory** — watch instance memory in CloudWatch and raise the
   instance size if the process gets OOM-killed.
5. **x86_64 lock-in** — Google Chrome has no arm64 build.
6. **`src/firebase-adminsdk.json` ships inside the deployment zip** — a
   real private key, not gitignored. Fine per your call, but be
   deliberate about who has access to that zip file and to the EB
   console's stored application versions.
7. **Least-privilege DB user** — step 2 uses the RDS master user as a
   placeholder.
8. **Cross-service secret drift** — `AGISA_API_KEY` here and
   `LEGACY_FINTECH_API_KEY` on agisa-backend must be kept in sync by
   hand; there's no shared secret store between the two environments.
9. **`.platform/hooks/prebuild/01_install_chrome.sh` isn't pinned** — it
   always installs whatever Google currently calls "stable."
