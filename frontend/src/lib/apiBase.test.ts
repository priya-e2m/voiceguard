import { describe, expect, it } from 'vitest';
import { normalizeApiBase } from './apiBase';

describe('normalizeApiBase', () => {
  it('adds HTTPS to a bare production hostname', () => {
    expect(normalizeApiBase('voiceguard-api.up.railway.app')).toBe('https://voiceguard-api.up.railway.app');
  });

  it('keeps an explicit URL and trims trailing slashes', () => {
    expect(normalizeApiBase('https://api.example.com/')).toBe('https://api.example.com');
  });

  it('keeps local development URLs on HTTP', () => {
    expect(normalizeApiBase('localhost:8080')).toBe('http://localhost:8080');
  });

  it('uses the local fallback for a missing value', () => {
    expect(normalizeApiBase(undefined)).toBe('http://localhost:8000');
  });
});
