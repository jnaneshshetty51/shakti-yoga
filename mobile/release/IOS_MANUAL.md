# iOS App Store — step-by-step manual

App: **Shakti Yoga Kendra** · Bundle ID `com.shaktiyoga.app` · Version 1.1.0
Expo project: `jnaneshshettydevs-team/shakti-yoga-kendra`. You do **not** need Xcode — EAS builds in the cloud.

Time: ~1 hour of your clicks + ~30 min build + 1–3 days Apple review.

---

## Step 0 — What you need
- [ ] Apple Developer Program membership (₹8,700 / $99 per year) — developer.apple.com/programs
- [ ] Expo account with access to `jnaneshshettydevs-team` — expo.dev
- [ ] RevenueCat account — app.revenuecat.com
- [ ] An iPhone with TestFlight installed (for screenshots and testing)

## Step 1 — Create the app in App Store Connect
1. appstoreconnect.apple.com → **Apps → + → New App**
2. Platform **iOS** · Name `Shakti Yoga Kendra` · Language English (India or U.S.)
3. Bundle ID: choose `com.shaktiyoga.app` (if it isn't listed, run Step 4 first — EAS registers it — then come back)
4. SKU: `shaktiyoga-ios` · User access: Full
5. Note the **Apple ID** number shown under App Information (needed by RevenueCat).

## Step 2 — Subscriptions (App Store Connect → your app → Subscriptions)
1. Create a subscription group: `Shakti Membership`
2. Add these products (Product ID must match exactly):

| Product ID | Duration | India | USA |
|---|---|---|---|
| `sy_everyday_monthly` | 1 month | ₹2,000 | $59 |
| `sy_everyday_annual` | 1 year | ₹11,988 | $249 |
| `sy_family_monthly` | 1 month | ₹3,499 | $99 |
| `sy_family_annual` | 1 year | ₹34,990 | $990 |
| `sy_therapy_monthly` | 1 month | ₹5,000 | $120 |
| `sy_therapy_annual` | 1 year | ₹50,000 | $1,200 |

3. Each needs a display name, description, and a review screenshot (use the Subscribe screen from TestFlight later).
4. **Agreements, Tax and Banking** (App Store Connect home): accept the Paid Apps agreement and add bank + tax details — subscriptions won't work without it.

## Step 3 — RevenueCat
1. RevenueCat → Project → **Apps → + App Store app** → Bundle ID `com.shaktiyoga.app`
2. Upload the **In-App Purchase Key** (App Store Connect → Users and Access → Integrations → In-App Purchase → generate, download .p8) and the App Store Connect API key.
3. **Products** → import the six products above. **Entitlements** → attach them. **Offerings** → `current` offering with all six packages.
4. **API keys** → copy the Apple key (starts `appl_`).
5. **Integrations → Webhooks** → URL `https://shaktiyoga.in/api/webhooks/revenuecat`, Authorization = a long random string you make up. Keep it for Step 5.

## Step 4 — Add the key to Expo and build
1. expo.dev → `shakti-yoga` project → **Environment variables** → environment **production** → add
   `EXPO_PUBLIC_REVENUECAT_IOS_KEY` = the `appl_` key (visibility: Sensitive).
2. In Terminal:
   ```bash
   cd shakti-yoga/mobile
   npx eas-cli@latest login
   npx eas-cli@latest build --platform ios --profile production
   ```
3. When asked, sign in with your Apple ID and answer **Yes** to: generate distribution certificate, generate provisioning profile, enable capabilities (HealthKit, Push, Associated Domains).
4. Wait for "Build finished" (~20–30 min). The build stops early with a clear message if the RevenueCat key is missing.

## Step 5 — Server keys (website ↔ app sync)
```bash
ssh -t -i ~/.ssh/sanjana_deploy root@187.127.167.26 "cd /var/www/shaktiyoga && ./deploy/set-production-env.sh"
```
Paste when asked:
- `REVENUECAT_WEBHOOK_SECRET` — the Authorization string from Step 3.5 (without it, app purchases never unlock the membership on the website)
- `APPLE_TEAM_ID` — developer.apple.com → Membership → Team ID (10 characters; makes shaktiyoga.in links open the app)
- `RESEND_API_KEY` — if not done yet
Press Enter to skip the rest.

## Step 6 — Upload and TestFlight
```bash
npx eas-cli@latest submit --platform ios --latest
```
1. Sign in with your Apple ID when asked; it uploads to App Store Connect.
2. After ~15 min the build appears under **TestFlight**. Answer the export-compliance question **No** if asked (already set in the app).
3. Add yourself as an internal tester → install from the TestFlight app on your iPhone.
4. Test: sign in, classes, Practice audio (lock the screen — audio should keep playing), Daily habits + Apple Health, Subscribe (sandbox purchase), then check the member page on shaktiyoga.in shows the plan.

## Step 7 — Screenshots
On a 6.9" iPhone (16/17 Pro Max) or Simulator, capture **3–10** screenshots at 1320×2868 (or 1290×2796):
Home · Classes · Practice (guided meditation) · Playing meditation · Daily habits · Membership.
iPad screenshots are not needed.

## Step 8 — Fill the App Store listing (your app → iOS App → 1.1.0)
Copy from `release/ios/metadata/`:

| Field | File |
|---|---|
| Subtitle | `subtitle.txt` |
| Promotional text | `promotional-text.txt` |
| Description | `description.txt` |
| Keywords | `keywords.txt` |

- Support URL `https://shaktiyoga.in/contact` · Marketing URL `https://shaktiyoga.in`
- Privacy Policy URL (App Information) `https://shaktiyoga.in/privacy`
- App icon: already in the build (`release/ios/assets/app-icon-1024.png` is the same file)
- Category: **Health & Fitness**, secondary **Lifestyle** · Age rating questionnaire → all "None" → **4+**
- Copyright: `2026 Shakti Yoga Kendra`
- **Build**: click + and pick the build from Step 6
- **In-App Purchases and Subscriptions**: add all six products to this version

## Step 9 — App Privacy (App Information → App Privacy)
Tracking: **No**. Data collected, all **linked to the user**, purpose **App functionality** unless noted:
- Contact info: Name, Email, Phone (optional)
- Health & Fitness: Health, Fitness
- Purchases: Purchase history
- User content: Photos, Other user content
- Identifiers: User ID, Device ID
- Diagnostics: Crash data, Performance data — **not linked**
- Usage data: Product interaction — purpose **Analytics**

## Step 10 — App Review information
1. On shaktiyoga.in create a member `appreview@shaktiyoga.in` with a password, then Admin → Members → give it an active **Everyday** plan.
2. In App Review Information: enter that email + password, your phone and email, and paste in Notes:

> Shakti Yoga Kendra is an online yoga studio. Sign in with the demo account above to see live class schedules, guided meditations (Practice tab), daily habits (Progress → Daily habits) and membership details. Live classes run on Google Meet at scheduled times; outside class times the Join button shows the next session. Apple Health is optional and read-only (step count) for the Daily Habits feature. In-app subscriptions use the App Store; memberships bought on our website before the app existed are shown but not sold in-app.

## Step 11 — Submit
1. Release option: **Manually release this version** (safest for a first launch).
2. **Add for Review → Submit for Review.**
3. Typical review: 24–72 hours. If rejected, the message in Resolution Center says why — send it to me and I'll fix it.
4. When approved, press **Release This Version**.

---

### Common rejection causes (already handled in the app)
- Web purchase links in the app (3.1.1) — removed
- Missing subscription terms / Terms & Privacy links on paywall (3.1.2) — present
- No account deletion (5.1.1) — Profile → Delete account
- Placeholder permission text — none
- **Plans unavailable on the Subscribe screen** — happens only if Step 3/4 is skipped or the Paid Apps agreement isn't active

### Next version
Change `version` in `mobile/app.json` (e.g. 1.1.1), rerun Steps 4 → 6, create a new version in App Store Connect, fill "What's New", submit.
