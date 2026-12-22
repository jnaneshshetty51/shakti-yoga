# Running on Cloudflare (Workers + D1 + R2)

The site runs as one Cloudflare Worker (Next.js via OpenNext). Data lives in
D1 (SQLite), uploads in the R2 bucket `shaktiyoga-media`, and the old crontab
jobs run as Worker cron triggers (`worker.ts`). Cloudflare allows up to 64 MiB uncompressed per Worker on Free. The Free CPU allowance is 10 ms per invocation. [Workers limits](https://developers.cloudflare.com/workers/platform/limits/)

## One-time setup

```bash
npx wrangler login
npx wrangler d1 create shaktiyoga          # copy database_id into wrangler.jsonc
npx wrangler r2 bucket create shaktiyoga-media
npx wrangler r2 bucket create shaktiyoga-opennext-cache
npm run db:migrate:remote                   # applies prisma/d1/*.sql
```

Secrets (run each, paste the value when asked; never commit them):

```bash
npx wrangler secret put JWT_SECRET
npx wrangler secret put CRON_SECRET
npx wrangler secret put RAZORPAY_KEY_ID
npx wrangler secret put RAZORPAY_KEY_SECRET
npx wrangler secret put RAZORPAY_WEBHOOK_SECRET
npx wrangler secret put REVENUECAT_WEBHOOK_SECRET
npx wrangler secret put RESEND_API_KEY
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put EXPO_ACCESS_TOKEN
npx wrangler secret put META_APP_SECRET
npx wrangler secret put META_PAGE_ACCESS_TOKEN
npx wrangler secret put META_WEBHOOK_VERIFY_TOKEN
```

Plain settings (EMAIL_FROM, ADMIN_EMAIL, POSTHOG_*, APPLE_*, ANDROID_PACKAGE,
IOS_BUNDLE_ID, META_APP_ID) can go in `wrangler.jsonc` under `"vars"`.
`NEXT_PUBLIC_*` values are baked in at build time: put them in `.env.production`
on the machine that runs `npm run deploy`.

No longer used: DATABASE_URL, MINIO_*, REDIS_URL, GEOIP_DB_PATH, POSTGRES_*.

## Moving the data from the VPS

1. Get the newest `/var/www/shaktiyoga/backups/daily/pg-*.sql.gz`.
2. Convert and import it into the empty, migrated D1:
   ```bash
   python3 scripts/pg-dump-to-d1.py pg-XXXX.sql.gz > d1-import.sql
   npx wrangler d1 execute shaktiyoga --local --file d1-import.sql    # rehearse
   npx wrangler d1 execute shaktiyoga --remote --file d1-import.sql
   ```
   The script stops (writes nothing) if the dump has a table or column the D1
   schema lacks, or two accounts whose emails differ only by case.
3. Copy the MinIO bucket `shakti-yoga-assets` into R2 `shaktiyoga-media`
   (same keys), e.g. `rclone copy minio:shakti-yoga-assets r2:shaktiyoga-media`.

## Deploy

```bash
npm run deploy
```

Then point shaktiyoga.in at the Worker (Workers → shaktiyoga → Settings →
Domains & Routes) and update the Razorpay, RevenueCat and Meta webhook URLs if
the host changed. The mobile app needs no change while the domain stays the same.

## Local development

```bash
cp .dev.vars.example .dev.vars     # fill in JWT_SECRET / CRON_SECRET
npm run db:migrate:local && npm run db:seed
npm run dev                        # next dev with local D1/R2
npm run preview                    # the real Worker build, locally
```

## Schema changes

D1 migrations are plain SQL in `prisma/d1/`. After editing `schema.prisma`:

```bash
cp prisma/schema.prisma /tmp/before.prisma   # before editing, from git
npx prisma migrate diff --from-schema /tmp/before.prisma --to-schema prisma/schema.prisma --script > prisma/d1/000N_name.sql
```

Check the SQL: Prisma writes JSON-array defaults as a bare `DEFAULT []`, which
SQLite stores as an empty string. Change it to `DEFAULT '[]'`.

## Behaviour that differs from Postgres

- **No transactions.** D1 runs each statement on its own; `prisma.$transaction`
  calls still work but aren't atomic. Credit, booking and wallet code uses
  conditional updates (`updateMany` with a guard) and puts the credit back
  when a later step fails. Keep doing that for anything that moves money or
  credits.
- **Case-insensitive matching** comes from `COLLATE NOCASE` on User.email/name/
  referralCode, Lead.email and CorporateLead.contactEmail/companyName, and from
  SQLite's `LIKE` (ASCII only) for `contains` searches.
- **List columns** (tags, audience, daysOfWeek, …) are JSON arrays. Prisma
  can't filter inside them on SQLite: use `contentIdsWithListValue()`
  (src/lib/content-audience.ts), which uses `json_each`.
  `npx tsx scripts/test-d1-filters.ts` checks these behaviours.
