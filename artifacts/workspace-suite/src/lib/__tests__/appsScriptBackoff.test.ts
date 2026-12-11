import { describe, expect, it } from 'vitest';
import { appsScriptRetryDelayMs, isAppsScriptRateLimit } from '@/lib/appsScriptClient';

describe('Apps Script 429 backoff', () => {
  it('waits longer on each attempt and stays capped', () => {
    const first = appsScriptRetryDelayMs(0, 0);
    const second = appsScriptRetryDelayMs(1, 0);
    const late = appsScriptRetryDelayMs(8, 1);
    expect(second).toBeGreaterThan(first);
    expect(late).toBeLessThanOrEqual(8000);
  });

  it('recognises a Sheets rate-limit response', () => {
    expect(isAppsScriptRateLimit(429, '')).toBe(true);
    expect(isAppsScriptRateLimit(500, 'RESOURCE_EXHAUSTED')).toBe(true);
    expect(isAppsScriptRateLimit(404, 'missing')).toBe(false);
  });
});
