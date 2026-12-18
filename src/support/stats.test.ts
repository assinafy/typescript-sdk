import { describe, expect, test } from 'bun:test';
import { ValidationError } from '../errors';
import type { IDocumentStatsParams } from '../types';
import { documentStatsParams } from './stats';

describe('documentStatsParams', () => {
    test('serializes only the keys that were given', () => {
        expect(documentStatsParams()).toEqual({});
        expect(documentStatsParams({})).toEqual({});
        expect(documentStatsParams({ granularity: 'monthly' })).toEqual({ granularity: 'monthly' });
        expect(documentStatsParams({ granularity: 'daily', month: '2026-06' })).toEqual({
            granularity: 'daily',
            month: '2026-06',
        });
        expect(documentStatsParams({ month: '2026-12' })).toEqual({ month: '2026-12' });
    });

    test('rejects malformed queries', () => {
        const invalid: unknown[] = [
            null,
            [],
            'monthly',
            { granularity: 'weekly' },
            { granularity: 'daily' },
            { granularity: 'daily', month: '' },
            { month: '' },
            { month: '2026-6' },
            { month: '2026-00' },
            { month: '2026-13' },
            { month: '06-2026' },
            { month: '2026-06-01' },
            { month: 202606 },
            { month: ['2026-06'] },
        ];
        for (const params of invalid) {
            expect(() => documentStatsParams(params as IDocumentStatsParams)).toThrow(ValidationError);
        }
    });
});
