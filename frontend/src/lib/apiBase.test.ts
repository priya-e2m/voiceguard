import { describe, expect, it } from 'vitest';
import { normalizeApiBase, PRODUCTION_API_BASE } from './apiBase';

describe('normalizeApiBase', () => {
  it('adds HTTPS to a bare production hostname', () => {
    expect(normalizeApiBase('voiceguard-api.up.railway.app')).toBe('https://voiceguard-api.up.railway.app');
  });

  it('keeps an explicit URL and trims trailing slashes', () => {
    expect(normalizeApiBase('https://api.example.com/')).toBe('https://api.example.com');
  });

  it('adds HTTPS to a bare Railway hostname', () => {
    expect(normalizeApiBase('voiceguard-production-5216b7cb.up.railway.app')).toBe('https://voiceguard-production-5216b7cb.up.railway.app');
  });

  it('uses the production API for a missing value', () => {
    expect(normalizeApiBase(undefined)).toBe(PRODUCTION_API_BASE);
  });
});
