-- Production-only default settings (no demo users, test credentials, or sample content).
-- Safe to re-run: INSERT OR IGNORE preserves any value already edited in /admin/settings.

INSERT OR IGNORE INTO "Setting" ("key", "value", "updatedAt") VALUES
  ('referral_referrer_reward', '500', CURRENT_TIMESTAMP),
  ('referral_referee_discount', '250', CURRENT_TIMESTAMP),
  ('referral_validity_days', '90', CURRENT_TIMESTAMP),
  ('social_whatsapp_url', 'https://wa.me/917760222478', CURRENT_TIMESTAMP),
  ('min_supported_mobile_version', '1.0.0', CURRENT_TIMESTAMP);
