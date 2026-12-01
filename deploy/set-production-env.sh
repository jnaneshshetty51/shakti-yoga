#!/bin/bash
#
# Add the production keys the live site is missing — run ON THE SERVER:
#
#   cd /var/www/shaktiyoga && ./deploy/set-production-env.sh
#
# For each missing key it asks for the value (input hidden; press Enter to skip),
# backs up .env / .env.local / .env.production, writes the value to all three
# (they are kept identical on this box), then reloads the app. Existing keys are
# never overwritten. Values are never printed.
set -euo pipefail
cd "$(dirname "$0")/.."

FILES=(.env .env.local .env.production)
STAMP="$(date +%Y%m%d-%H%M%S)"

KEYS=(
  "REVENUECAT_WEBHOOK_SECRET|Authorization value you set in RevenueCat → Integrations → Webhooks (activates in-app purchases on the website)"
  "RESEND_API_KEY|Resend → API Keys (all emails: receipts, reminders, form confirmations)"
  "RAZORPAY_KEY_ID|Razorpay → Settings → API Keys → Key ID (website payments)"
  "RAZORPAY_KEY_SECRET|Razorpay → Settings → API Keys → Key Secret"
  "NEXT_PUBLIC_RAZORPAY_KEY_ID|Same as RAZORPAY_KEY_ID (used by the checkout page)"
  "RAZORPAY_WEBHOOK_SECRET|Razorpay → Webhooks → secret for https://shaktiyoga.in/api/webhooks/razorpay"
  "APPLE_TEAM_ID|Apple Developer → Membership → Team ID (10 characters; opens shaktiyoga.in links in the iOS app)"
  "ANDROID_SHA256_CERT_FINGERPRINTS|Play Console → Setup → App signing → App signing key SHA-256 (Android app links)"
  "CRON_SECRET|Any long random string (protects /api/cron/*). Tip: openssl rand -hex 32"
  "REDIS_URL|redis://127.0.0.1:6379 if Redis runs on this box (shared rate limits)"
  "EXPO_ACCESS_TOKEN|Only if Expo 'Enhanced push security' is on (expo.dev → Access tokens)"
)

has_key() { grep -q "^$1=" .env.local 2>/dev/null; }

added=0
for entry in "${KEYS[@]}"; do
  key="${entry%%|*}"; hint="${entry#*|}"
  if has_key "$key"; then echo "✓ $key already set"; continue; fi
  echo
  echo "$key — $hint"
  read -r -s -p "  value (hidden, Enter to skip): " val; echo
  [ -z "$val" ] && { echo "  skipped"; continue; }
  if [ "$added" -eq 0 ]; then
    for f in "${FILES[@]}"; do [ -f "$f" ] && cp -p "$f" "$f.bak-$STAMP"; done
    echo "  (backed up env files with suffix .bak-$STAMP)"
  fi
  for f in "${FILES[@]}"; do [ -f "$f" ] && printf '%s="%s"\n' "$key" "$val" >> "$f"; done
  added=$((added + 1))
  echo "  saved"
done

# Sender address must be on the domain verified in Resend.
if ! grep -q '^EMAIL_FROM=.*@shaktiyoga\.in' .env.local; then
  echo
  echo "EMAIL_FROM is not a shaktiyoga.in address. Verify shaktiyoga.in in Resend, then set:"
  echo '  EMAIL_FROM="Shakti Yoga Kendra <hello@shaktiyoga.in>"'
fi

# Seeding the production database should stay off.
if grep -q '^ALLOW_PROD_SEED=.*true' .env.local; then
  echo
  echo "⚠ ALLOW_PROD_SEED is true — set it to false so a seed run can't touch live data."
fi

if [ "$added" -gt 0 ]; then
  echo
  echo "Reloading the app with $added new key(s)…"
  pm2 reload shaktiyoga --update-env >/dev/null && echo "✓ reloaded"
fi
echo "Done."
