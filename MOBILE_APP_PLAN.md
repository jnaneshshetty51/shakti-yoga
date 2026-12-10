# Mobile App — Plan

Companion to `WEBSITE_ARCHITECTURE_PLAN.md` and the PRD/Vision/Programs docx suite. This
covers the **Expo mobile app** at `mobile/` — the student's daily operating space
(discover a class → check in → join on Google Meet → track progress), as distinct from
the website's `Discover → Trust → Understand → Decide → Join` job.

For the full screen-by-screen breakdown (every screen, button, state, transition, and
backend call, cross-checked against the actual schema/API), see
`MOBILE_APP_SCREENS_SPEC.md`. That doc's §1 "Known backend gaps" — most importantly **no
real group-class session-credit ledger** (attendance is recorded at join-click with no
teacher-confirmation step and no 20/cycle balance for the full Everyday plan) — is the
single highest-priority open decision blocking the "sessions remaining" promise at the
center of the product.

**Backstory:** `CONTENT_PLATFORM_PLAN.md` describes mobile work ("Phases 1–5") in detail,
but that code was never found — not in this repo's git history, not on this machine, not
in any of the account's 60 GitHub repos (checked). It either lived only on another
machine and was never pushed, or was written up without ever being committed. Either way,
`mobile/` was built from scratch on 2026-09-10 against the backend APIs that already
exist (which were themselves clearly built with a mobile client in mind — bearer-token
auth, a `/api/push/register` endpoint, RevenueCat webhook handling — so the backend side
of that lost work is very much still here).

---

## STATUS — 2026-12-10 (store-launch audit)

Feature-complete for a v1 launch and verified locally: `npx tsc --noEmit` clean,
`npx expo-doctor` 20/21 (the one failure is CocoaPods missing on *this* machine — EAS
builders have it), generated native config checked against `mobile/android/app/src/main/AndroidManifest.xml`
and `mobile/ios/ShaktiYogaKendra/Info.plist`. Every client call in `mobile/` maps to a
real route in `src/app/api/**` (cross-checked, no orphans). Store-facing gaps are listed
in `mobile/release/STORE_SUBMISSION.md`.

| Area | Status | Notes |
|---|---|---|
| Auth (login/signup/session restore) | ✅ built | `/api/auth/mobile/*` + `/api/auth/me`, token in SecureStore. Email+password only — no third-party login, so Sign in with Apple (4.8) is not triggered. |
| Main nav (Home · Classes · Practice · Progress · More) | ✅ built | Matches the proposal's section 5. |
| Everyday Yoga home (next class, join) | ✅ built | `/api/classes`, `/api/classes/[id]/join`. |
| Yoga Therapy home (next session, join) | ✅ built | `/api/bookings`, `/api/bookings/[id]`, plus `/api/therapy/measurements` charts (`TherapyProgress`). |
| Classes timetable (today/upcoming) | ✅ built | Same `/api/classes` payload as Home. |
| Practice list | ✅ built | `/api/practices` + detail, in-app player (`PlayerContext`, offline copies) and like/save/comment via `/api/content/[id]/[action]`. |
| Progress (sessions, weekly bars, streak) | ✅ built | `/api/progress`. |
| Membership | ✅ built | `/api/billing`. Store-managed plans open Apple/Play subscription pages, never web checkout. |
| Refer & Earn | ✅ built | `/api/referral` — code, link, share, stats. |
| Family (join by code + owner view) | ✅ built | `/api/family`, `/api/family/join`. |
| Profile + logout | ✅ built | In-app account deletion on `DELETE /api/profile` → `deleteAccount()` (`src/lib/account.ts`) anonymises the row and revokes every session. Required by App Store 5.1.1(v) and Play. |
| Support | ✅ built | Real thread on `/api/support` + `/api/support/[id]/messages`; WhatsApp kept as a shortcut. |
| Yoga Therapy assessment/intake | ✅ built | Native 5-step form in `app/therapy-intake.tsx` on `/api/therapy/intake` — no webview, no duplicated backend. |
| Push notifications | ✅ built | `src/lib/push.ts` registers the Expo token on sign-in, creates the Android channels (`default`/`classes`/`sessions`/`billing`), and drops the token on sign-out. Server sends fire for class reminders, cancellation, reschedule, content publish, therapy reassignment and fee reminders. Needs the Firebase `google-services.json` + FCM v1 credentials on EAS. |
| In-app purchases (RevenueCat) | ✅ built | `react-native-purchases` on a custom EAS dev client (Expo Go can't run it). `app/subscribe.tsx` is a real paywall with restore, the 3.1.2 renewal disclosure, and a wait for the `/api/webhooks/revenuecat` activation. Blocked only on the store API keys + configured products. |
| Offline content, digital membership card/QR, certificates | ✅ built | `src/lib/offlineStorage.ts` + downloads in `app/saved.tsx`; `app/membership-card.tsx` (QR) and `app/certificates.tsx` on `/api/certificates`. |
| Events/Retreats, Founder messages | ✅ built | `app/events.tsx` (+ detail, enquiry form) on `/api/retreats`, and `app/founder-messages.tsx` on `/api/content/feed?type=FOUNDER_MESSAGE`. Community, challenges, testimonials, updates and calendar are in too. Corporate programmes remain a **web-only** surface. |
| Same-day therapy rescheduling, substitute-therapist notice | ⚠️ partial | Members reschedule through `PATCH /api/bookings/[id]`, which still enforces ≥24h notice (`src/components/TherapyScheduleView.tsx`), so a true same-day move is admin-side only. Staff *can* reassign a therapist and the member gets a push (`src/app/api/admin/bookings/route.ts`). |

---

## Copy & live-API audit — 2026-12-10

Read every user-facing string in `mobile/` and cross-checked each screen against the route
it claims to use. `node scripts/test-mobile-live-apis.mjs` → **PASS 8 / WARN 8 / FAIL 0**
against `https://shaktiyoga.in`; no endpoint is missing, no call is orphaned, and nothing
renders seeded or fabricated data.

**Fixed (would have failed review or misled a member)**
- Every server media path is root-relative (`/api/media/<key>`, private R2). React Native
  does not resolve relative URIs, so avatars, post images, testimonials and the profile
  photo rendered blank. Now all of them go through `mediaUri()` — `app/community.tsx`,
  `app/community/[id].tsx`, `app/testimonials.tsx`, `app/profile.tsx`,
  `app/membership-card.tsx`, `src/components/MemberProfileModal.tsx`.
- `/api/therapy/slots` returns the studio's standing hours (`source: "default"`) until a
  teacher publishes real availability. Both clients discarded `source` and showed those
  times as confirmed openings; they now disclose it (`app/book-consult.tsx`,
  `src/components/TherapyScheduleView.tsx`, and `src/app/dashboard/therapy/book/page.tsx`).
- The seeded FAQ promised Stripe/PayPal payment, which the app cannot offer under store
  rules. `src/lib/faq-defaults.ts` now describes Razorpay on the web and Apple/Play billing
  in the app.
- Developer strings reached members: `api.ts` maps the generic route tokens
  (`Unauthorized`, `Internal server error`, …) to sentences, and RevenueCat's raw
  `PurchasesError.message` is replaced by a code→copy table in `src/lib/purchases.ts`.
- Enum labels had drifted into three local copies; `mobile/src/lib/labels.ts` is the single
  source (`PLAN_LABEL.TRIAL` was "Complimentary Pass" in one screen, "Free Trial" in another).
- `/api/retreats/[id]` now returns the same `converted` figure `/api/retreats` does, and both
  events screens use it; prices group per currency (₹1,00,000 / $100,000) instead of the
  phone's locale.

**Also in this pass**: screen titles normalised to title case; "Could not …" alerts → the
app's "Couldn't …" voice; the certificate preview QR encodes the real
`/certificates/verify/<code>` URL (a bare code scanned to nothing); the "Membership Card"
share actually shares; `ContentRail.tsx` and the unused `deletion` legal entry deleted
(Home never rendered the rail, and deletion is in-app); community post/comment buttons now
announce the right action to VoiceOver; `eas.json` development profile points at production.

**Open — needs a decision, not code**
1. Eight live endpoints return empty arrays (audio/meditation, founder messages, practices,
   updates, challenges, retreats, stories). Core tabs will look bare to App Review. Publish
   in Admin before submitting.
2. `mobile/release/STORE_SUBMISSION.md` lists `shaktiyogakendra@gmail.com` /
   `hello@shaktiyoga.in` as the support address while the app shows `contactus@shaktiyoga.in`.
   Pick one; a reviewer who emails the store address and gets no reply is a rejection risk.
3. `FeedCardCompact` in `src/components/FeedCard.tsx` has no caller since the rail was
   deleted. Keep it if the Home rails are still planned, otherwise delete it.

---

## What's left before the stores open

Everything below is an account / key / asset step, not code. Exact values and where to
paste them are in `mobile/release/STORE_SUBMISSION.md`.

1. **Secrets** — RevenueCat platform keys, Firebase `google-services.json` + FCM v1
   credentials on EAS; `REVENUECAT_WEBHOOK_SECRET`, `APPLE_TEAM_ID`,
   `ANDROID_SHA256_CERT_FINGERPRINTS` and the Resend/Razorpay/cron set on Cloudflare.
   Without the RevenueCat keys the paywall renders "Plans are unavailable" and App Review
   rejects the build.
2. **Store products** — the six `sy_*` subscriptions must exist in App Store Connect and
   Play Console and be in RevenueCat's current offering at website-matched prices.
3. **Screenshots** — capture from the first signed build (6.9" iPhone for Apple, phone set
   for Play). Everything else in the submission pack is present and committed.
4. **Console forms** — App Store Connect privacy answers, and Play's Data safety / Health
   apps / foreground-service declarations; both are written out value-by-value already.
5. **Play 16 KB page size** — verify on the first production AAB. RN 0.86 is compliant, but
   the RevenueCat and Sentry native libraries should be checked in the build report.

### Deferred on purpose
- Corporate programmes stay web-only; there is no mobile surface.
- A member cannot move a therapy session from inside 24h; staff reassignment plus push
  covers the case that actually happens.
- `mobile/` has no ESLint config of its own, so `npx expo lint` falls back to the root
  config — which deliberately `globalIgnores` `mobile/**` — and exits with an error.
  `tsc --noEmit` is the gate in the meantime; adding `eslint` + `eslint-config-expo` as
  mobile devDependencies plus a `mobile/eslint.config.mjs` fixes it.

---

## Explicitly deferred / open questions

1. **Therapy credit accounting** — still an open decision. Group classes now debit through
   a real `SessionCredit` ledger on teacher-confirmed attendance (`src/lib/sessionCredits.ts`,
   reasons `CYCLE_GRANT` / `CLASS_ATTENDED` / `CLASS_REVERSED` / `ADMIN_ADJUST`), but yoga
   therapy is untouched by it: `POST /api/bookings` still debits at booking time, not on
   verified attendance. Adding a therapy reason is a billing decision, not a mobile task.
2. **Stories/testimonials on mobile** — `app/testimonials.tsx` and `app/activity.tsx` are
   built against `/api/content/feed` and `/api/stories/submit`. Closed.
3. **`react-native-reanimated`/`gesture-handler` versions** — no longer a guess: the tree is
   installed and `npx expo-doctor` passes every dependency check (only the local CocoaPods
   version check fails, which is a machine gap — EAS builders supply it).
