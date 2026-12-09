# Shakti Yoga Kendra app — store submission pack (v1.1.0)

Everything in this folder is ready to paste/upload. Items marked **YOU** need
your accounts, keys or decisions; nothing else is outstanding in the code.

| What | File |
|---|---|
| App Store name / subtitle / keywords / promo / description | `ios/metadata/*.txt` |
| App Store icon (1024, no alpha) | `ios/assets/app-icon-1024.png` |
| Play title / short / full description | `android/metadata/*.txt` |
| Play icon 512 + feature graphic 1024×500 | `android/assets/` |
| Screenshots | **YOU** — capture from the first build (section 4) |

Live links used everywhere: Privacy `https://shaktiyoga.in/privacy` ·
Terms `https://shaktiyoga.in/terms` · Account deletion
`https://shaktiyoga.in/delete-account` · Support `https://shaktiyoga.in/contact`
· Support email `shaktiyogakendra@gmail.com`.

---

## 1. Keys and settings (YOU — once)

The app talks to the live site (`https://shaktiyoga.in`, set in `eas.json`).
These values are secrets, so they must be added by you:

**Expo dashboard → Project → Environment variables → `production`**
- `EXPO_PUBLIC_REVENUECAT_IOS_KEY` — RevenueCat → Project → API keys (Apple, starts `appl_`)
- `EXPO_PUBLIC_REVENUECAT_ANDROID_KEY` — RevenueCat API key for Google (starts `goog_`)
- `GOOGLE_SERVICES_JSON` — EAS file variable containing Firebase's `google-services.json` for `com.shaktiyoga.app`. Configure the matching FCM v1 credentials in EAS and test push delivery on a signed Android build.
- `EXPO_PUBLIC_SENTRY_DSN` — optional, crash reports

Without the RevenueCat keys the Subscribe screen shows "Plans are unavailable"
and App Review will reject the app (no way to subscribe).

**Server keys** — the site runs on Cloudflare Workers (see `deploy/CLOUDFLARE.md`).
Set each secret from the repo root with `npx wrangler secret put NAME` (it
prompts with hidden input); plain values (`APPLE_TEAM_ID`, `EMAIL_FROM`, …)
go in `wrangler.jsonc` under `"vars"`. The keys:
- `REVENUECAT_WEBHOOK_SECRET` — same value you type into RevenueCat → Integrations → Webhooks → Authorization header. Webhook URL: `https://shaktiyoga.in/api/webhooks/revenuecat`. **Without it, in-app purchases never activate the membership on the website (no sync).**
- `APPLE_TEAM_ID` (10 characters, Apple Developer → Membership) — enables `https://shaktiyoga.in/.well-known/apple-app-site-association` so links open in the app.
- `ANDROID_SHA256_CERT_FINGERPRINTS` — Play Console → Setup → App signing → SHA-256 of the *app signing key* — enables Android App Links.
- `RESEND_API_KEY` + `EMAIL_FROM="Shakti Yoga Kendra <hello@shaktiyoga.in>"` — emails (receipts, reminders, form confirmations).
- `EXPO_ACCESS_TOKEN` — only if you turn on "Enhanced push security" in Expo.
- Website payments and scheduled jobs: `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `CRON_SECRET` (secrets) and `NEXT_PUBLIC_RAZORPAY_KEY_ID` (in `.env.production` before `npm run deploy`).

**RevenueCat products** (App Store Connect + Play Console → RevenueCat
"current" offering). Prices must match the website:

| Product ID | Price IN / INTL |
|---|---|
| `sy_everyday_monthly` | ₹2,000 / $59 |
| `sy_everyday_annual` | ₹11,988 / $249 |
| `sy_family_monthly` | ₹3,499 / $99 |
| `sy_family_annual` | ₹34,990 / $990 |
| `sy_therapy_monthly` | ₹5,000 / $120 |
| `sy_therapy_annual` | ₹50,000 / $1,200 |

`sy_starter_monthly` is retired — keep it for existing subscribers but remove
it from the offering (the app also hides it).

## 2. Build and submit (YOU run, ~30 min of build time)

```bash
cd mobile
npx eas-cli@latest login
npx eas-cli@latest build --platform all --profile production
npx eas-cli@latest submit --platform ios --latest
npx eas-cli@latest submit --platform android --latest
```

A production build stops early with a clear message if the RevenueCat key
for that platform is missing (`mobile/scripts-check-store-env.js`).

EAS creates the signing certificates and enables the HealthKit / push /
associated-domains capabilities on the App ID automatically (say "yes" when
asked). Android goes to the **internal testing** track as a draft (see
`eas.json`) — promote to production in Play Console when happy.

Already verified in this repo: Expo Doctor 21/21, iOS and Android JavaScript
bundles compile, generated native config = Android target/compile SDK 36,
min SDK 26; iOS deployment target 16.4, HealthKit + background audio +
associated domains, privacy manifest present, no placeholder permission text,
camera / microphone / overlay permissions removed.

## 3. App Review access (YOU)

Create one test member on the live site (e.g. `appreview@shaktiyoga.in`)
with an active Everyday membership (Admin → Members → assign plan) and enter
it in App Store Connect → App Review Information and Play Console → App
access. Review notes to paste:

> Shakti Yoga Kendra is an online yoga studio. Sign in with the demo account
> above to see live class schedules, guided meditations (Practice tab), daily
> habits (Progress → Daily habits) and membership details. Live classes run on
> Google Meet at scheduled times; outside class times the Join button shows
> the next session. Apple Health is optional and read-only (step count) for
> the Daily Habits feature. In-app subscriptions use the App Store; memberships
> bought on our website before the app existed are shown but not sold in-app.

## 4. Screenshots (YOU — after the first build)

Install the build (TestFlight / internal testing), sign in with the demo
account and capture: Home, Classes, Practice (guided meditation), a playing
meditation, Daily habits, Membership.
- App Store: iPhone 6.9" — 1320×2868 (or 1290×2796), 3–10 images. iPad not needed (`supportsTablet: false`).
- Play: 2–8 phone screenshots; longest side at most 2× the shortest (crop 1320×2868 to 1320×2640).

## 5. App Store Connect → App Privacy (answers)

Tracking: **No** (no data is used to track users across other companies' apps).

| Data type | Collected | Linked to user | Purpose |
|---|---|---|---|
| Name, Email, Phone (optional) | Yes | Yes | App functionality, account |
| Health (therapy assessment answers, step count) | Yes | Yes | App functionality |
| Fitness (habits: water, mindful minutes) | Yes | Yes | App functionality |
| Purchases (subscription status) | Yes | Yes | App functionality |
| User content (posts, photos, testimonials) | Yes | Yes | App functionality |
| User ID, Device ID (push token) | Yes | Yes | App functionality |
| Crash data, Performance data | Yes | No | App functionality (diagnostics) |
| Product interaction | Yes | Yes | Analytics |

## 6. Play Console → Data safety (answers)

- Collects data: **Yes** · Shares data: **No** (processors only) · Encrypted in transit: **Yes** · Users can request deletion: **Yes** (`https://shaktiyoga.in/delete-account`, and in-app Profile → Delete account).
- Personal info: name, email, phone (optional) — app functionality, account management.
- Health and fitness: health info, fitness info (steps, habits) — app functionality. Optional.
- Financial info: purchase history — app functionality.
- Photos: user-chosen profile / community photos — app functionality. Optional.
- App activity: app interactions, user-generated content — app functionality, analytics.
- App info and performance: crash logs, diagnostics — app functionality.
- Device or other IDs: push token — app functionality.

**Health Connect declaration** (Play Console → App content → Health apps):
permission `READ_STEPS`; use = "Daily step count for the in-app Daily
Habits tracker, streaks and badges"; not shared, not used for ads.
**Foreground service declaration**: `FOREGROUND_SERVICE_MEDIA_PLAYBACK` —
"Plays guided meditation and practice audio while the screen is off".

Other Play forms: Content rating (IARC questionnaire — no violence/sexual
content; expect "Everyone/3+"), Target audience 18+, Ads: **No**,
Government app: No, Financial features: No, News app: No.

## 7. App Store Connect other answers

- Category: Health & Fitness (secondary: Lifestyle) · Age rating: 4+.
- Export compliance: no non-exempt encryption (`ITSAppUsesNonExemptEncryption = false` is set).
- Sign in with Apple: not required (email sign-in only).
- Account deletion: in-app (Profile → Delete account).
