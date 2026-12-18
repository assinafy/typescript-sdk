import { expect, test } from 'bun:test';
import type { AxiosInstance } from 'axios';
import { ApiError, ValidationError } from '../errors';
import { recordingHttp } from '../testing/recording-http';
import { RetentionResource } from './retention';

test('retention reads and sets each supported period, including explicit null', async () => {
    const url = '/accounts/a%2Fb/document-retention';
    for (const period of ['P3M', 'P6M', 'P12M', 'P24M', 'P60M', null] as const) {
        const { http, calls } = recordingHttp({ period });
        const retention = new RetentionResource(http, 'a/b');
        expect(await retention.getPeriod()).toEqual({ period });
        expect(await retention.setPeriod(period, 'other')).toEqual({ period });
        expect(calls).toEqual([
            { method: 'GET', url },
            { method: 'PUT', url: '/accounts/other/document-retention', body: { period } },
        ]);
    }
});

test('document state, keep and restore use encoded IDs and no body', async () => {
    const state = { deletes_on: null, kept: true };
    const { http, calls } = recordingHttp(state);
    const retention = new RetentionResource(http, 'a');
    expect(await retention.get('d/1')).toEqual(state);
    expect(await retention.keep('d/1')).toEqual(state);
    expect(await retention.restore('d/1')).toEqual(state);
    expect(calls).toEqual([
        { method: 'GET', url: '/documents/d%2F1/retention' },
        { method: 'PUT', url: '/documents/d%2F1/retention/keep', body: undefined },
        { method: 'PUT', url: '/accounts/a/document-retention/hidden/d%2F1/restore', body: undefined },
    ]);
});

test('hidden documents preserve nullable names, dates and the larger page size', async () => {
    const data = [{ id: 'doc', name: null, hidden_on: '2027-01-08', erases_on: '2027-02-07' }];
    const { http, calls } = recordingHttp(data);
    const retention = new RetentionResource(http, 'a');
    expect(await retention.listHidden({ page: 2, per_page: 100 })).toEqual({ data });
    expect(calls).toEqual([{
        method: 'GET', url: '/accounts/a/document-retention/hidden',
        config: { params: { page: 2, 'per-page': 100 } },
    }]);
});

test('restore propagates 410 once erasure starts', async () => {
    const http = { put: async () => ({ status: 410, data: { status: 410, message: 'Gone' } }) } as unknown as AxiosInstance;
    const result = new RetentionResource(http, 'a').restore('doc');
    await expect(result).rejects.toBeInstanceOf(ApiError);
    await expect(result).rejects.toMatchObject({ statusCode: 410 });
});

test('invalid periods, IDs and pagination objects fail before dispatch', async () => {
    const { http, calls } = recordingHttp();
    const retention = new RetentionResource(http);
    for (const request of [
        () => retention.getPeriod(),
        () => retention.listHidden(null as never, 'a'),
        () => retention.listHidden(),
        () => retention.get(' '),
        () => retention.keep('..'),
        () => retention.restore('', 'a'),
        () => retention.restore('doc', '.'),
        () => retention.setPeriod(null),
        ...[undefined, '', 3, false, 'P1Y', 'P36M', ['P3M']].map(value =>
            () => retention.setPeriod(value as never, 'a')),
    ]) {
        await expect(request()).rejects.toBeInstanceOf(ValidationError);
    }
    expect(calls).toHaveLength(0);
});
