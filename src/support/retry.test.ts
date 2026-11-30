import { describe, test, expect } from 'bun:test';
import { nextRetryDelayMs } from './retry';

describe('nextRetryDelayMs', () => {
    test('honours Retry-After seconds, case-insensitively', () => {
        expect(nextRetryDelayMs({ 'Retry-After': '5' }, 1)).toBe(5000);
        expect(nextRetryDelayMs({ 'retry-after': '0' }, 1)).toBe(0);
    });

    test('falls back to X-Rate-Limit-Reset', () => {
        expect(nextRetryDelayMs({ 'x-rate-limit-reset': '20' }, 1)).toBe(20_000);
    });

    test('accepts a future HTTP-date', () => {
        const future = new Date(Date.now() + 5_000).toUTCString();
        const delay = nextRetryDelayMs({ 'retry-after': future }, 1);
        expect(delay).toBeGreaterThanOrEqual(3_500);
        expect(delay).toBeLessThanOrEqual(5_000);
    });

    test('uses exponential backoff, capped at 8 s, without a usable hint', () => {
        for (const headers of [
            undefined, {}, { 'x-other': 'value' }, { 'retry-after': '' }, { 'retry-after': '-1' },
            { 'retry-after': '1.5' }, { 'x-rate-limit-reset': ' ' }, { 'x-rate-limit-reset': '-1' },
        ]) {
            expect(nextRetryDelayMs(headers, 1)).toBe(1000);
        }
        expect([2, 3, 10].map((attempt) => nextRetryDelayMs({}, attempt))).toEqual([2000, 4000, 8000]);
    });

    test('gives up when the server hint exceeds maxDelayMs', () => {
        expect(nextRetryDelayMs({ 'retry-after': '30' }, 1, 30_000)).toBe(30_000);
        expect(nextRetryDelayMs({ 'retry-after': '31' }, 1, 30_000)).toBeUndefined();
        expect(nextRetryDelayMs({ 'retry-after': '86400' }, 1)).toBeUndefined();
        expect(nextRetryDelayMs({ 'x-rate-limit-reset': '60' }, 1, 120_000)).toBe(60_000);
    });
});
