export function normalizeApiBase(raw: string | undefined, fallback = 'http://localhost:8000'): string {
  const value = raw?.trim();
  if (!value) return fallback;
  const withoutTrailingSlash = value.replace(/\/+$/, '');
  if (/^https?:\/\//i.test(withoutTrailingSlash)) return withoutTrailingSlash;
  if (withoutTrailingSlash.startsWith('//')) {
    const protocol = typeof window === 'undefined' ? 'https:' : window.location.protocol;
    return `${protocol}${withoutTrailingSlash}`;
  }
  if (/^(localhost|127\.0\.0\.1)(:\d+)?($|\/)/i.test(withoutTrailingSlash)) return `http://${withoutTrailingSlash}`;
  return `https://${withoutTrailingSlash}`;
}
