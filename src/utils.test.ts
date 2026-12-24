import { describe, test, expect } from 'bun:test';
import {
    assertBooleanMap,
    assertCreditCeiling,
    assertEmail,
    assertExpirationDate,
    assertRecord,
    assertDateTime,
    assertNonEmptyString,
    cleanListParams,
    cleanParams,
    createSafeLogger,
    expandParam,
    handleAssinafyResponse,
    idempotencyConfig,
    isPhoneNumber,
    isEmail,
    MAX_LIST_PAGE_SIZE,
    assertTimestamp,
    requireIdList,
    toSdkError,
} from './utils';
import { ApiError, AssinafyError, NetworkError, ValidationError } from './errors';
import type { AxiosError } from 'axios';

describe('assertRecord', () => {
    test('rejects malformed JavaScript object inputs with ValidationError', () => {
        for (const value of [null, undefined, 'payload', 1, [], () => undefined]) {
            expect(() => assertRecord(value, 'payload')).toThrow(ValidationError);
        }
        expect(() => assertRecord({}, 'payload')).not.toThrow();
    });
});

describe('assertNonEmptyString', () => {
    test('accepts visible text and rejects non-string or blank runtime values', () => {
        expect(() => assertNonEmptyString('value', 'field')).not.toThrow();
        for (const value of ['', '   ', null, 1]) {
            expect(() => assertNonEmptyString(value, 'field')).toThrow(ValidationError);
        }
    });
});

describe('assertDateTime', () => {
    test('accepts RFC 3339 date-times and rejects malformed or impossible values', () => {
        for (const value of [
            '2028-02-29T23:59:59Z',
            '2027-12-31T20:59:00-03:00',
            '2027-12-31T23:59:60Z',
        ]) {
            expect(() => assertDateTime(value, 'expires_at')).not.toThrow();
        }
        for (const value of [
            'not-a-date',
            '2027-12-31',
            '2027-02-29T00:00:00Z',
            '2027-13-01T00:00:00Z',
            '2027-01-01T24:00:00Z',
            null,
        ]) {
            expect(() => assertDateTime(value, 'expires_at')).toThrow(ValidationError);
        }
    });
});

describe('assertExpirationDate', () => {
    test('accepts the API deadline forms and rejects malformed or impossible values', () => {
        for (const value of [
            '2028-02-29',
            '2027-12-31T23:59:59',
            '2027-12-31T23:59:59Z',
            '2027-12-31T20:59:00-03:00',
            '2027-12-31T20:59:00.5-0300',
            '2027-12-31T23:59',
            '2027-12-31T23:59Z',
            '2027-12-31T24:00:00Z',
        ]) {
            expect(() => assertExpirationDate(value, 'expires_at')).not.toThrow();
        }
        for (const value of [
            'not-a-date',
            '2027-02-29',
            '2027-13-01T00:00:00',
            '2027-01-01T24:00:01',
            '2027-01-01T24:30:00',
            '2027-01-01T10',
            '2027-01-01T10:00+99:00',
            null,
        ]) {
            expect(() => assertExpirationDate(value, 'expires_at')).toThrow(ValidationError);
        }
    });
});

describe('handleAssinafyResponse', () => {
    test('returns data on 2xx envelope', () => {
        const result = handleAssinafyResponse({ status: 200, data: { id: '123' } });
        expect(result).toEqual({ id: '123' });
    });

    test('normalizes a no-data acknowledgement envelope to undefined', () => {
        expect(handleAssinafyResponse({ status: 200, message: 'OK' })).toBeUndefined();
    });

    test('throws ApiError on non-2xx envelope', () => {
        expect(() =>
            handleAssinafyResponse({ status: 400, message: 'Bad', data: {} }),
        ).toThrow(ApiError);
    });

    test('throws for an error envelope even when data is omitted', () => {
        expect(() => handleAssinafyResponse({ status: 401, message: 'Unauthorized' })).toThrow(
            ApiError,
        );
    });

    test('passes through when no envelope is present', () => {
        const result = handleAssinafyResponse({ foo: 'bar' });
        expect(result).toEqual({ foo: 'bar' });
    });
});

describe('toSdkError', () => {
    test('passes AssinafyError through unchanged', () => {
        const original = new ValidationError('bad', { field: 'x' });
        expect(toSdkError(original, 'ignored')).toBe(original);
    });

    test('wraps plain errors in AssinafyError', () => {
        const result = toSdkError(new Error('boom'), 'failed');
        expect(result).toBeInstanceOf(AssinafyError);
        expect(result.message).toContain('failed');
        expect(result.message).toContain('boom');
    });

    test('returns NetworkError for axios errors without a response', () => {
        const fake = {
            isAxiosError: true,
            message: 'connect ECONNREFUSED',
            toJSON: () => ({}),
        } as unknown as AxiosError;
        const result = toSdkError(fake, 'upload');
        expect(result).toBeInstanceOf(NetworkError);
    });

    test('retains a sanitized network cause without Axios config or auth headers', () => {
        const raw = {
            isAxiosError: true,
            name: 'AxiosError',
            message: 'connect ECONNREFUSED',
            code: 'ECONNREFUSED',
            config: {
                headers: {
                    Authorization: 'Bearer must-not-leak',
                    'X-Api-Key': 'must-not-leak',
                },
                data: { email: 'private@example.com' },
            },
            request: { socket: 'raw-request-object' },
            toJSON: () => ({}),
        } as unknown as AxiosError;

        const result = toSdkError(raw, 'upload');
        const cause = result.cause as Error & { code?: string; config?: unknown; request?: unknown };

        expect(result).toBeInstanceOf(NetworkError);
        expect(cause).not.toBe(raw);
        expect(cause).toBeInstanceOf(Error);
        expect(cause.name).toBe('AxiosError');
        expect(cause.message).toBe('connect ECONNREFUSED');
        expect(cause.code).toBe('ECONNREFUSED');
        expect(cause.config).toBeUndefined();
        expect(cause.request).toBeUndefined();
        expect(JSON.stringify(cause)).not.toContain('must-not-leak');
        expect(JSON.stringify(cause)).not.toContain('private@example.com');
    });

    test('redacts secrets embedded in an Axios network-error message', () => {
        const raw = {
            isAxiosError: true,
            name: 'AxiosError',
            message: 'X-Api-Key: should-not-appear',
            toJSON: () => ({}),
        } as unknown as AxiosError;

        const result = toSdkError(raw, 'request');
        expect(result.message).toBe('request: X-Api-Key: [REDACTED]');
        expect((result.cause as Error).message).toBe('X-Api-Key: [REDACTED]');
    });

    test('redacts signer codes and credentials from network-error URLs and bodies', () => {
        const raw = {
            isAxiosError: true,
            name: 'AxiosError',
            message:
                'GET https://api.example/sign?signer-access-code=access-secret&verification-code=654321 body={"password":"password-secret"} signer%2Daccess%2Dcode=encoded-secret',
            toJSON: () => ({}),
        } as unknown as AxiosError;

        const result = toSdkError(raw, 'request');
        const rendered = `${result.message} ${(result.cause as Error).message}`;

        expect(rendered).not.toContain('access-secret');
        expect(rendered).not.toContain('654321');
        expect(rendered).not.toContain('password-secret');
        expect(rendered).not.toContain('encoded-secret');
        expect(rendered.match(/\[REDACTED\]/gu)?.length).toBe(8);
    });

    test('preserves the original value as `cause` when a non-Error is thrown', () => {
        // Regression: this path previously passed `{ cause }` into the *context*
        // parameter, so `error.cause` was silently dropped for non-Error throws.
        const result = toSdkError('boom-string', 'Failed to do thing');
        expect(result.cause).toBe('boom-string');
        expect(result.context).toEqual({});
        expect(result.message).toBe('Failed to do thing');
    });
});

describe('createSafeLogger', () => {
    test('provides callable no-op methods when no logger is configured', () => {
        const logger = createSafeLogger();

        expect(() => {
            logger.debug('debug');
            logger.info('info');
            logger.warn('warn');
            logger.error('error');
        }).not.toThrow();
    });

    test('swallows synchronous logger exceptions', () => {
        const throwing = () => {
            throw new Error('logger unavailable');
        };
        const logger = createSafeLogger({
            debug: throwing,
            info: throwing,
            warn: throwing,
            error: throwing,
        });

        expect(() => logger.info('Request completed', { status: 'ready' })).not.toThrow();
    });

    test('observes rejected promises from runtime async logger callbacks', async () => {
        const reject = async () => {
            throw new Error('async logger unavailable');
        };
        const logger = createSafeLogger({
            debug: reject,
            info: reject,
            warn: reject,
            error: reject,
        });

        expect(() => logger.warn('Rate limited', { attempt: 1 })).not.toThrow();
        // Give the wrapper's rejection handler a microtask turn. An unobserved
        // rejection makes Bun fail this test process.
        await Promise.resolve();
    });

    test('forwards only allowlisted non-PII operational context', () => {
        const calls: Array<{ message: string; context?: Record<string, unknown> }> = [];
        const logger = createSafeLogger({
            debug: () => undefined,
            info: (message, context) => calls.push(context ? { message, context } : { message }),
            warn: () => undefined,
            error: () => undefined,
        });

        logger.info('Creating signer', {
            email: 'private@example.com',
            fullName: 'Private Person',
            path: '/private/person/contract.pdf',
            url: 'https://example.test/sign?email=private@example.com',
            documentId: 'sensitive-document-id',
            signerCount: 2,
            status: 'metadata_ready',
        });

        expect(calls).toEqual([
            { message: 'Creating signer', context: { signerCount: 2 } },
        ]);
        expect(JSON.stringify(calls)).not.toContain('private@example.com');
        expect(JSON.stringify(calls)).not.toContain('sensitive-document-id');
    });
});

describe('cleanParams', () => {
    test('drops undefined and null values', () => {
        expect(cleanParams({ a: 1, b: undefined, c: null, d: 'x' })).toEqual({ a: 1, d: 'x' });
    });
});

describe('cleanListParams', () => {
    test('rejects nested filters before query serialization', () => {
        for (const search of [['term'], { value: 'term' }]) {
            expect(() => cleanListParams({ search })).toThrow(ValidationError);
        }
        expect(cleanListParams({ active: false, page: 1 })).toEqual({ active: false, page: 1 });
    });

    // The API honours only `per-page`; `per_page` is silently ignored and the
    // response falls back to 20 items. `?per-page=2` returns 2 items,
    // ?per_page=2 -> 20. Normalising keeps the documented snake_case spelling
    // working instead of failing callers quietly.
    test('rewrites per_page to the per-page spelling the API reads', () => {
        expect(cleanListParams({ per_page: 25 })).toEqual({ 'per-page': 25 });
    });

    test('leaves an explicit per-page untouched', () => {
        expect(cleanListParams({ 'per-page': 25 })).toEqual({ 'per-page': 25 });
    });

    test('lets an explicit per-page win over per_page', () => {
        expect(cleanListParams({ per_page: 99, 'per-page': 5 })).toEqual({ 'per-page': 5 });
    });

    test('never leaks the dead per_page key to the API', () => {
        const out = cleanListParams({ per_page: 10, page: 2, search: 'x' });
        expect(out['per_page']).toBeUndefined();
        expect(out).toEqual({ 'per-page': 10, page: 2, search: 'x' });
    });

    test('still strips undefined and null like cleanParams', () => {
        expect(cleanListParams({ per_page: undefined, page: 1, sort: null })).toEqual({ page: 1 });
    });

    test('passes through params that have no per_page at all', () => {
        expect(cleanListParams({ page: 3, sort: '-created_at' })).toEqual({ page: 3, sort: '-created_at' });
    });
});

describe('toSdkError binary error bodies', () => {
    // Artifact downloads use responseType:'arraybuffer', so axios hands back a
    // Buffer even for JSON error bodies. Undecoded, the real server message was
    // dropped and every failure surfaced as the generic "API request failed".
    function axiosErr(status: number, data: unknown) {
        return Object.assign(new Error('Request failed'), {
            isAxiosError: true,
            response: { status, data },
        });
    }

    test('decodes a JSON error body delivered as a Buffer', () => {
        const body = Buffer.from(JSON.stringify({ status: 404, message: 'Artefato não está disponível.' }));
        const err = toSdkError(axiosErr(404, body), 'Failed to download document');
        expect(err.message).toBe('Artefato não está disponível.');
    });

    test('decodes a JSON error body delivered as an ArrayBuffer', () => {
        const src = Buffer.from(JSON.stringify({ message: 'Documento não encontrado.' }));
        const ab = src.buffer.slice(src.byteOffset, src.byteOffset + src.byteLength);
        const err = toSdkError(axiosErr(404, ab), 'Failed');
        expect(err.message).toBe('Documento não encontrado.');
    });

    test('decodes a JSON error body delivered as a typed-array view', () => {
        const bytes = new TextEncoder().encode(JSON.stringify({ message: 'Download unavailable.' }));
        const err = toSdkError(axiosErr(503, bytes), 'Failed');

        expect(err.message).toBe('Download unavailable.');
    });

    test('keeps a non-JSON binary body as the message rather than losing it', () => {
        const err = toSdkError(axiosErr(502, Buffer.from('<html>Bad Gateway</html>')), 'Failed');
        expect(err.message).toBe('<html>Bad Gateway</html>');
    });

    test('leaves an ordinary JSON error body untouched', () => {
        const err = toSdkError(axiosErr(400, { message: 'Plain JSON' }), 'Failed');
        expect(err.message).toBe('Plain JSON');
    });

    // A gateway or proxy in front of the API answers with text/plain or HTML,
    // not the Assinafy JSON envelope. That body is the only explanation of the
    // failure, so reporting the generic fallback instead throws it away.
    test('keeps a plain-text (non-binary) error body as the message', () => {
        const err = toSdkError(axiosErr(504, 'upstream request timeout'), 'Failed');
        expect(err.message).toBe('upstream request timeout');
    });

    test('collapses whitespace and caps an oversized unstructured body', () => {
        const html = `<html>\n  <body>${'x'.repeat(900)}</body>\n</html>`;
        const err = toSdkError(axiosErr(502, html), 'Failed');

        expect(err.message).toHaveLength(501); // 500 characters plus the ellipsis
        expect(err.message.endsWith('…')).toBe(true);
        expect(err.message).not.toContain('\n');
        // The untruncated body is still available for programmatic inspection.
        expect((err as ApiError).responseData).toBe(html);
    });

    test('falls back when an unstructured body is only whitespace', () => {
        const err = toSdkError(axiosErr(500, '   \n  '), 'Failed');
        expect(err.message).toBe('API request failed');
    });
});

// These three replaced five copies of the email pattern and two of the E.164
// pattern across the resource files. They are the single definition of what
// counts as a contact value at a public boundary, so pin the behaviour here.
describe('shared contact validation', () => {
    test('isEmail accepts plausible addresses', () => {
        for (const value of [
            'ana@example.com',
            'ana.souza+tag@sub.example.co.uk',
            "o'brien@example.com",
        ]) {
            expect(isEmail(value)).toBe(true);
        }
    });

    test('isEmail rejects values that cannot be an address', () => {
        for (const value of [
            'ana',                 // no @
            'ana@example',         // no dot in the domain
            'ana @example.com',    // embedded whitespace
            '@example.com',        // no local part
            'ana@@example.com',    // @ in the domain
            '',
            42,
            null,
            undefined,
            { toString: () => 'ana@example.com' },
        ]) {
            expect(isEmail(value)).toBe(false);
        }
    });

    test('assertEmail throws a labelled ValidationError', () => {
        expect(() => assertEmail('ana@example.com')).not.toThrow();
        expect(() => assertEmail('nope')).toThrow(ValidationError);
        try {
            assertEmail('nope', 'recipient');
        } catch (err) {
            expect((err as ValidationError).message).toBe('recipient must be a valid email address');
            expect((err as ValidationError).errors).toEqual({ recipient: 'nope' });
        }
    });

    test('isPhoneNumber accepts E.164 and Brazilian numbers the API normalizes', () => {
        for (const value of ['+5511999998888', '5511999998888', '(48) 99999-0000', '+55 11 99999-8888', '+12025550123']) {
            expect(isPhoneNumber(value)).toBe(true);
        }
        for (const value of [
            '1234567',              // 7 digits, too short
            '+1234567890123456',    // 16 digits, too long
            '+55 11 9999a-8888',    // letter
            'signer@example.com',
            '',
            null,
        ]) {
            expect(isPhoneNumber(value)).toBe(false);
        }
    });

    test('MAX_LIST_PAGE_SIZE is the page size the server actually honours', () => {
        // Larger values are clamped silently rather than rejected, so this
        // constant is the only way a caller can size a page correctly.
        expect(MAX_LIST_PAGE_SIZE).toBe(50);
    });
});

describe('shared request guards', () => {
    test('assertCreditCeiling accepts zero or more credits and nothing else', () => {
        for (const value of [undefined, 0, 1.5]) expect(() => assertCreditCeiling(value)).not.toThrow();
        for (const value of [-1, Number.NaN, Number.POSITIVE_INFINITY, '1', null]) {
            expect(() => assertCreditCeiling(value)).toThrow(ValidationError);
        }
    });

    test('assertTimestamp accepts ISO dates and Unix seconds only', () => {
        for (const value of [0, 1_800_000_000, 1_800_000_000.5, '1800000000.5', '2027-01-15', '2027-01-15T12:00:00', '2027-01-15T12:00:00-03:00']) {
            expect(() => assertTimestamp(value, 'send_at')).not.toThrow();
        }
        for (const value of [-1, -0.5, NaN, Infinity, '', 'tomorrow', '2027-02-29', null, undefined, {}, []]) {
            expect(() => assertTimestamp(value, 'send_at')).toThrow(ValidationError);
        }
    });

    test('requireIdList returns a copy of a list of non-empty IDs and refuses anything else', () => {
        const ids = ['a', 'b'];
        const copy = requireIdList(ids, 'ids');
        expect(copy).toEqual(ids);
        expect(copy).not.toBe(ids);
        expect(requireIdList([], 'ids')).toEqual([]);
        for (const value of [undefined, null, 'a', {}, [''], [' '], [1], ['a', null], new Array(1)]) {
            expect(() => requireIdList(value, 'ids')).toThrow(ValidationError);
        }
    });

    test('idempotencyConfig sets the header only for a non-empty key', () => {
        expect(idempotencyConfig(undefined)).toEqual({});
        expect(idempotencyConfig('key-1')).toEqual({ headers: { 'Idempotency-Key': 'key-1' } });
        for (const value of ['', '  ', 42, null]) expect(() => idempotencyConfig(value)).toThrow(ValidationError);
    });

    test('assertBooleanMap requires a non-empty boolean map', () => {
        expect(() => assertBooleanMap({ A: true, B: false }, 'prefs')).not.toThrow();
        for (const value of [{}, { A: 'yes' }, null, []]) {
            expect(() => assertBooleanMap(value, 'prefs')).toThrow(ValidationError);
        }
    });
});

describe('ApiError refusal codes', () => {
    test('exposes the string code and the field errors of an error body', () => {
        const error = ApiError.fromResponse(400, {
            status: 400,
            message: '"Name" is required.',
            code: 'Invalid',
            errors: [
                { field: 'name', code: 'Required', message: '"Name" is required.' },
                { field: null, code: 'Invalid', message: 'Signer not found.' },
                { field: 3, code: 'Invalid', message: 'dropped: field is not text' },
            ],
        });
        expect(error.code).toBe('Invalid');
        expect(error.fieldErrors).toEqual([
            { field: 'name', code: 'Required', message: '"Name" is required.' },
            { field: null, code: 'Invalid', message: 'Signer not found.' },
        ]);
    });

    test('ignores the numeric code of the generic 404 body and absent or empty lists', () => {
        const notFound = ApiError.fromResponse(404, { name: 'Not Found', message: 'Página não encontrada.', code: 0, status: 404 });
        expect(notFound.code).toBeUndefined();
        expect(notFound.fieldErrors).toBeUndefined();
        expect(ApiError.fromResponse(409, { message: 'x', code: '', errors: [null] }).fieldErrors).toBeUndefined();
        expect(ApiError.fromResponse(500, 'plain text').code).toBeUndefined();
    });

    test('carries the code through envelope unwrapping', () => {
        try {
            handleAssinafyResponse({ status: 403, message: 'Plan', data: null, code: 'PlanRestricted' });
            throw new Error('expected a refusal');
        } catch (error) {
            expect(error).toBeInstanceOf(ApiError);
            expect((error as ApiError).code).toBe('PlanRestricted');
        }
    });
});

describe('expandParam', () => {
    test('joins allowed values with commas and rejects anything else', () => {
        const allowed = new Set(['a', 'b']);
        expect(expandParam(undefined, allowed)).toEqual({});
        expect(expandParam([], allowed)).toEqual({});
        expect(expandParam(['a', 'b'], allowed)).toEqual({ expand: 'a,b' });
        for (const value of ['a', ['c'], [1], new Array(1)]) expect(() => expandParam(value, allowed)).toThrow(ValidationError);
    });
});
