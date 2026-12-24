export const PRODUCTION_API_BASE = 'https://voiceguard-production-5216b7cb.up.railway.app';

export function normalizeApiBase(raw: string | undefined, fallback = PRODUCTION_API_BASE): string {
  const value = raw?.trim();
  if (!value) return fallback;
  const withoutTrailingSlash = value.replace(/\/+$/, '');
  if (/^https?:\/\//i.test(withoutTrailingSlash)) return withoutTrailingSlash;
  if (withoutTrailingSlash.startsWith('//')) {
    return `https:${withoutTrailingSlash}`;
  }
  return `https://${withoutTrailingSlash}`;
}
