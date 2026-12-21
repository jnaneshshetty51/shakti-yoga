import { cache } from 'react';
import { unstable_cache } from 'next/cache';
import { getDb, prisma } from '@/lib/prisma';

const DEFAULTS = {
    referral_referrer_reward: '500', // ₹ credited to the referrer on a qualifying payment
    referral_referee_discount: '250', // ₹ off the referee's first qualifying payment
    referral_validity_days: '90', // referral lapses (no reward) if unconverted after this many days
    social_instagram_url: 'https://www.instagram.com/shaktiyogaofficial/',
    social_youtube_url: '',
    social_facebook_url: '',
    social_whatsapp_url: 'https://wa.me/917760222478', // matches the site's previous hardcoded link
    social_whatsapp_channel_url: '', // verified Arogyamayam WhatsApp channel invite URL (https://whatsapp.com/channel/...)
    min_supported_mobile_version: '1.0.0', // /api/version — app.json's "version"; bump to force-upgrade older installs
} as const;

export type SettingKey = keyof typeof DEFAULTS;

export async function getSetting(key: SettingKey): Promise<string> {
    const value = await getDb().prepare('SELECT value FROM Setting WHERE key = ?').bind(key).first<string>('value');
    return value ?? DEFAULTS[key];
}

export async function getSettingNumber(key: SettingKey): Promise<number> {
    const raw = Number(await getSetting(key));
    return Number.isFinite(raw) ? raw : Number(DEFAULTS[key]);
}

export async function setSetting(key: SettingKey, value: string): Promise<void> {
    await prisma.setting.upsert({ where: { key }, create: { key, value }, update: { value } });
}

export interface ReferralSettings {
    referrerReward: number;
    refereeDiscount: number;
    validityDays: number;
}

export async function getReferralSettings(): Promise<ReferralSettings> {
    const [referrerReward, refereeDiscount, validityDays] = await Promise.all([
        getSettingNumber('referral_referrer_reward'),
        getSettingNumber('referral_referee_discount'),
        getSettingNumber('referral_validity_days'),
    ]);
    return { referrerReward, refereeDiscount, validityDays };
}

export interface SocialLinks {
    instagram: string;
    youtube: string;
    facebook: string;
    whatsapp: string;
    whatsappChannel: string;
}

const WHATSAPP_CHANNEL_RE = /^https:\/\/(?:www\.)?whatsapp\.com\/channel\/[A-Za-z0-9_-]{8,}/i;

/** Only a genuine whatsapp.com/channel invite may label itself as the Arogyamayam channel. */
export function isVerifiedWhatsAppChannelUrl(url: string | null | undefined): boolean {
    return typeof url === 'string' && WHATSAPP_CHANNEL_RE.test(url.trim());
}

async function loadSocialLinks(): Promise<SocialLinks> {
    const keys = [
        'social_instagram_url',
        'social_youtube_url',
        'social_facebook_url',
        'social_whatsapp_url',
        'social_whatsapp_channel_url',
    ] as const;
    const { results } = await getDb().prepare('SELECT key, value FROM Setting WHERE key IN (?, ?, ?, ?, ?)')
        .bind(...keys).all<{ key: string; value: string }>();
    const values = new Map(results.map(row => [row.key, row.value]));
    const [instagram, youtube, facebook, whatsapp, whatsappChannel] = keys.map(key => values.get(key) ?? DEFAULTS[key]);
    return { instagram, youtube, facebook, whatsapp, whatsappChannel };
}

/**
 * The footer renders on every page, so this read is cached across requests for
 * five minutes (and tagged, so saving admin settings drops it immediately)
 * instead of hitting D1 on every render.
 */
const cachedSocialLinks = unstable_cache(loadSocialLinks, ['social-links'], { revalidate: 300, tags: ['settings'] });

export const getSocialLinks = cache(async (): Promise<SocialLinks> => cachedSocialLinks());
