import { describe, test, expect } from 'bun:test';
import type { AxiosInstance } from 'axios';
import { recordingHttp } from '../testing/recording-http';
import { SignerDocumentsResource } from './signer-documents';
import { ValidationError } from '../errors';
import type {
    IAcceptTermsResult,
    IUploadSignatureOptions,
    ISigningDocument,
    IDocumentListResponse,
    ISigner,
    ISignerSelf,
} from '../types';

const signerResponse: ISigner = {
    resource: 'signer',
    id: 'signer-1',
    full_name: 'Example Signer',
    email: 'signer@example.com',
    has_accepted_terms: true,
};

const signerSelfResponse: ISignerSelf = {
    ...signerResponse,
    has_signature: true,
    has_initial: false,
    is_signature_reusable: true,
    verification_method: 'IdDocumentFaceMatchBasic',
};

describe('signer workflow', () => {
    test('uses link codes only in the query and approval declarations only in JSON', async () => {
        const workflow = { role: 'approver', handoff: null } as const;
        const { http, calls } = recordingHttp(workflow);
        const resource = new SignerDocumentsResource(http);
        const config = { params: { 'signer-access-code': 'code' } };
        expect(await resource.getWorkflow('code')).toEqual(workflow);
        await resource.approve('code');
        for (const scrolledToEnd of [true, false]) await resource.approve('code', { scrolledToEnd });
        expect(calls).toEqual([
            { method: 'GET', url: '/signers/workflow', config },
            { method: 'POST', url: '/signers/approve', body: {}, config },
            { method: 'POST', url: '/signers/approve', body: { scrolled_to_end: true }, config },
            { method: 'POST', url: '/signers/approve', body: { scrolled_to_end: false }, config },
        ]);
    });

    test('forwards ordered IDs and only the recipient fields on handoff', async () => {
        const { http, calls } = recordingHttp([]);
        const resource = new SignerDocumentsResource(http);
        const scope = { document_ids: ['b', 'a'], full_name: 'New recipient', reason: 'Delegate' };
        for (const contact of [{ email: 'new@example.com' }, { whatsapp_phone_number: '+5511999990000' }]) {
            const body = { ...scope, ...contact };
            const payload = { ...body, signer_id: 'unused', max_total_credits: 1 };
            await resource.handoff('code', payload);
            expect(calls.at(-1)).toEqual({
                method: 'POST', url: '/signers/handoff', body, config: { params: { 'signer-access-code': 'code' } },
            });
        }
    });

    test('refuses malformed scopes, missing channel details and blank codes before sending', async () => {
        const { http, calls } = recordingHttp();
        const resource = new SignerDocumentsResource(http);
        const payload = { document_ids: ['d'], reason: 'Delegate', full_name: 'New recipient' };
        for (const request of [
            () => resource.getWorkflow(' '), () => resource.approve(''),
            () => resource.approve('code', { scrolledToEnd: 1 as never }),
            () => resource.handoff('', { ...payload, email: 'new@example.com' }),
            () => resource.handoff('code', null as never),
            ...[{}, { email: 'bad' }, { whatsapp_phone_number: 'invalid' }, { full_name: ' ', email: 'new@example.com' },
                { reason: 'x'.repeat(256), email: 'new@example.com' }, { document_ids: [], email: 'new@example.com' }]
                .map(change => () => resource.handoff('code', { ...payload, ...change })),
        ]) await expect(request()).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });
});

describe('SignerDocumentsResource identity verification', () => {
    test('preserves nullable status and the complete capture URL, and sends explicit consent', async () => {
        const state = { can_start: true, status: null, url: null, expires_at: null, completed_at: null };
        const session = { id: 'verification-1', url: 'https://verify.example.com/c/session#t=opaque', expires_at: null };
        const calls: unknown[] = [];
        const http = {
            get: async (url: string, config: unknown) => {
                calls.push({ method: 'GET', url, config });
                return { status: 200, data: { status: 200, data: state } };
            },
            post: async (url: string, body: unknown, config: unknown) => {
                calls.push({ method: 'POST', url, body, config });
                return { status: 200, data: { status: 200, data: session } };
            },
        } as unknown as AxiosInstance;
        const resource = new SignerDocumentsResource(http);
        expect(await resource.getIdentityVerification('code')).toEqual(state);
        expect(await resource.startIdentityVerification('code', { consent: true, extra: 'private' } as never)).toEqual(session);
        expect(calls).toEqual([
            { method: 'GET', url: '/signers/identity-verification', config: { params: { 'signer-access-code': 'code' } } },
            { method: 'POST', url: '/signers/identity-verification', body: { consent: true }, config: { params: { 'signer-access-code': 'code' } } },
        ]);
    });

    test('rejects blank access codes or anything other than explicit biometric consent', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);
        const requests = [
            () => resource.getIdentityVerification(' '),
            () => resource.startIdentityVerification('', { consent: true }),
            ...[null, [], {}, { consent: false }, { consent: 'true' }, { consent: 1 }].map((payload) =>
                () => resource.startIdentityVerification('code', payload as never)),
        ];
        for (const request of requests) await expect(request()).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });
});

const documentResponse: ISigningDocument = {
    resource: 'document',
    id: 'doc-1',
    account_id: 'account-1',
    name: 'Agreement.pdf',
    status: 'pending_signature',
    assignment: null,
    pages: [],
    created_at: '2026-08-06T12:00:00Z',
    updated_at: '2026-08-06T12:00:00Z',
    is_closed: false,
    current_signer: {
        id: 'signer-1',
        full_name: 'Example Signer',
        verification_method: 'Email',
        notification_methods: ['Email'],
        completed: false,
    },
    is_signer_access_closed: false,
    certified_copy: { available: false, notification_method: 'Email', resends_left: null },
};

function mockHttp(): { http: AxiosInstance; calls: Array<{ method: string; url: string; body?: unknown; config?: unknown }> } {
    const calls: Array<{ method: string; url: string; body?: unknown; config?: unknown }> = [];
    const ok = (data: unknown) => ({ status: 200, data: { status: 200, data } });
    const acknowledged = () => ({ status: 200, data: { status: 200, message: '' } });
    const binaryOk = (buf: Buffer) => ({ status: 200, data: buf.buffer });
    const http = {
        get: async (url: string, config?: unknown) => {
            calls.push({ method: 'GET', url, config });
            if (url.includes('/download') || url.startsWith('/signature/')) {
                return binaryOk(Buffer.from('pdf'));
            }
            if (url === '/signers/self') return ok(signerSelfResponse);
            if (url === '/sign' || url.endsWith('/document')) return ok(documentResponse);
            return ok([]);
        },
        post: async (url: string, body: unknown, config?: unknown) => {
            calls.push({ method: 'POST', url, body, config });
            if (url === '/verify' || url === '/signature') return acknowledged();
            return ok({ signed: true });
        },
        put: async (url: string, body: unknown, config?: unknown) => {
            calls.push({ method: 'PUT', url, body, config });
            if (url.endsWith('/signers/confirm-data')) return ok(signerResponse);
            if (url === '/signers/accept-terms') return acknowledged();
            if (url === '/signers/language') return ok({ language: 'en' });
            return ok([]);
        },
    } as unknown as AxiosInstance;
    return { http, calls };
}

describe('SignerDocumentsResource', () => {
    test('rejects malformed payload and option objects before requesting', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);
        const requests = [
            () => resource.verifyEmail(null as never),
            () => resource.confirmData('doc-1', 'code', null as never),
            () => resource.uploadSignature('code', Buffer.from([1]), null as never),
        ];

        for (const request of requests) {
            await expect(request()).rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toHaveLength(0);
    });

    test('reads the scroll requirement and sends declarations only as query parameters', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);
        await resource.getAssignment('code', { expand: ['envelope', 'require_scroll_to_end'] });
        await resource.sign('d', 'a', 'code', [], { scrolledToEnd: true });
        await resource.signMultiple(['d'], 'code', { scrolledToEnd: false });
        expect(calls).toEqual([
            { method: 'GET', url: '/sign',
                config: { params: { 'signer-access-code': 'code', expand: 'envelope,require_scroll_to_end' } } },
            { method: 'POST', url: '/documents/d/assignments/a', body: [],
                config: { params: { 'signer-access-code': 'code', scrolled_to_end: true } } },
            { method: 'PUT', url: '/signers/documents/sign-multiple', body: { document_ids: ['d'] },
                config: { params: { 'signer-access-code': 'code', scrolled_to_end: false } } },
        ]);
        calls.length = 0;
        for (const bad of [null, true, { scrolledToEnd: 'true' }, { scrolledToEnd: 1 }]) {
            await expect(resource.sign('d', 'a', 'code', [], bad as never)).rejects.toBeInstanceOf(ValidationError);
            await expect(resource.signMultiple(['d'], 'code', bad as never)).rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toHaveLength(0);
    });

    test('getCurrent requires both IDs', async () => {
        const { http } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await expect(r.getCurrent('', 'c')).rejects.toThrow(ValidationError);
        await expect(r.getCurrent('s', '')).rejects.toThrow(ValidationError);
    });

    test('the signer list preserves each document’s readability flag', async () => {
        const { http } = recordingHttp([{ id: 'd1', is_readable: false }, { id: 'd2', is_readable: true }]);
        const result = await new SignerDocumentsResource(http).list('s1', 'code');
        expect(result.data.map(row => row.is_readable)).toEqual([false, true]);
    });

    test('list passes the signer-access-code', async () => {
        const { http, calls } = mockHttp();
        const r = new SignerDocumentsResource(http);
        const result: IDocumentListResponse = await r.list(
            's1',
            'code',
            { search: 'foo', 'signer-access-code': 'attacker-code' } as never,
        );
        expect(calls[0]?.url).toBe('/signers/s1/documents');
        expect(calls[0]?.config).toEqual({ params: { 'signer-access-code': 'code', search: 'foo' } });
        expect(result).toEqual({ data: [] });
    });

    test('signMultiple rejects empty arrays', async () => {
        const { http } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await expect(r.signMultiple([], 'code')).rejects.toThrow(ValidationError);
    });

    test('declineMultiple needs a reason', async () => {
        const { http } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await expect(r.declineMultiple(['d1'], '', 'code')).rejects.toThrow(ValidationError);
    });

    test('uploadSignature posts to /signature with image data', async () => {
        const { http, calls } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await r.uploadSignature('code', Buffer.from([1, 2, 3]));
        expect(calls[0]?.url).toBe('/signature');
        expect(calls[0]?.config).toEqual({
            params: { 'signer-access-code': 'code', type: 'signature' },
            headers: { 'Content-Type': 'image/png' },
        });
    });

    test('sign POSTs an empty array for a virtual assignment', async () => {
        const { http, calls } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await r.sign('d', 'a', 'code', []);
        expect(calls).toEqual([{
            method: 'POST',
            url: '/documents/d/assignments/a',
            body: [],
            config: { params: { 'signer-access-code': 'code' } },
        }]);
    });

    test('sign rejects a non-array entries value before requesting', async () => {
        const { http, calls } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await expect(r.sign('d', 'a', 'code', null as never)).rejects.toThrow(ValidationError);
        expect(calls).toHaveLength(0);
    });

    test('decline requires reason', async () => {
        const { http } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await expect(r.decline('d', 'a', 'code', '')).rejects.toThrow(ValidationError);
    });
});

describe('SignerDocumentsResource.search', () => {
    test('GETs the signer search endpoint with the access code and term', async () => {
        const { http, calls } = mockHttp();
        await new SignerDocumentsResource(http).search('signer-1', 'code-abc', 'nda');
        expect(calls[0]?.method).toBe('GET');
        expect(calls[0]?.url).toBe('/signers/signer-1/documents/search');
        expect((calls[0]?.config as { params: unknown }).params).toEqual({
            'signer-access-code': 'code-abc',
            search: 'nda',
        });
    });

    test('omits `search` when no term is given', async () => {
        const { http, calls } = mockHttp();
        await new SignerDocumentsResource(http).search('signer-1', 'code-abc');
        expect((calls[0]?.config as { params: unknown }).params).toEqual({
            'signer-access-code': 'code-abc',
        });
    });

    test('requires signerId and access code before any request', async () => {
        const { http, calls } = mockHttp();
        const res = new SignerDocumentsResource(http);
        await expect(res.search('', 'code')).rejects.toThrow(ValidationError);
        await expect(res.search('signer-1', '')).rejects.toThrow(ValidationError);
        await expect(res.search('signer-1', 'code', 42 as never)).rejects.toThrow(
            ValidationError,
        );
        expect(calls.length).toBe(0);
    });
});

// Every signer-side call is authenticated by the `signer-access-code` QUERY
// param, never the request body. These tests pin the verb, path, body, and
// `config.params` so the auth mechanism can't silently regress again.
describe('SignerDocumentsResource — signer-access-code query auth', () => {
    const paramsOf = (call: { config?: unknown } | undefined): unknown =>
        (call?.config as { params?: unknown } | undefined)?.params;

    test('getCurrent GETs the signer document endpoint with the code as a query param', async () => {
        const { http, calls } = mockHttp();
        const result: ISigningDocument = await new SignerDocumentsResource(
            http,
        ).getCurrent('signer/1', 'code-xyz');
        expect(calls[0]?.method).toBe('GET');
        expect(calls[0]?.url).toBe('/signers/signer%2F1/document');
        expect(paramsOf(calls[0])).toEqual({ 'signer-access-code': 'code-xyz' });
        expect(result).toEqual(documentResponse);
    });

    test('acceptTerms PUTs /signers/accept-terms with no body and the code as a query param', async () => {
        const { http, calls } = mockHttp();
        // An acknowledgement without data (older API versions) resolves to null.
        const result: IAcceptTermsResult | null = await new SignerDocumentsResource(http).acceptTerms('code-xyz');
        expect(calls[0]?.method).toBe('PUT');
        expect(calls[0]?.url).toBe('/signers/accept-terms');
        expect(calls[0]?.body).toBeUndefined();
        expect(calls[0]?.config).toEqual({ params: { 'signer-access-code': 'code-xyz' } });
        expect(result).toBeNull();
    });

    test('stopReminders PUTs the public route with no body and validates the code', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);
        expect(await resource.stopReminders('code-xyz')).toBeUndefined();
        expect(calls).toEqual([{
            method: 'PUT',
            url: '/signers/stop-reminders',
            body: undefined,
            config: { params: { 'signer-access-code': 'code-xyz' } },
        }]);
        await expect(resource.stopReminders(' ')).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(1);
    });

    test('setLanguage PUTs the language with the code as a query param only', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);
        expect(await resource.setLanguage('code-xyz', 'en')).toEqual({ language: 'en' });
        expect(calls).toEqual([{
            method: 'PUT',
            url: '/signers/language',
            body: { language: 'en' },
            config: { params: { 'signer-access-code': 'code-xyz' } },
        }]);
        await expect(resource.setLanguage(' ', 'en')).rejects.toBeInstanceOf(ValidationError);
        await expect(resource.setLanguage('code-xyz', '')).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(1);
    });

    test('verifyEmail POSTs /verify with the OTP in the body and the code as a query param', async () => {
        const { http, calls } = mockHttp();
        const result: void = await new SignerDocumentsResource(http).verifyEmail({
            signerAccessCode: 'code-xyz',
            verificationCode: '123456',
        });
        expect(calls[0]?.method).toBe('POST');
        expect(calls[0]?.url).toBe('/verify');
        expect(calls[0]?.body).toEqual({ 'verification-code': '123456' });
        expect(calls[0]?.config).toEqual({ params: { 'signer-access-code': 'code-xyz' } });
        // The access code must NEVER appear in the body (would leave the request unauthenticated → 401).
        expect(calls[0]?.body).not.toHaveProperty('signer-access-code');
        expect(result).toBeUndefined();
    });

    test('verifyEmail requires both the access code and the OTP', async () => {
        const { http, calls } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await expect(
            r.verifyEmail({ signerAccessCode: '', verificationCode: '123456' }),
        ).rejects.toThrow(ValidationError);
        await expect(
            r.verifyEmail({ signerAccessCode: 'code-xyz', verificationCode: '' }),
        ).rejects.toThrow(ValidationError);
        expect(calls.length).toBe(0);
    });

    test('self GETs /signers/self with the code as a query param', async () => {
        const { http, calls } = mockHttp();
        const result: ISignerSelf = await new SignerDocumentsResource(http).self('code-xyz');
        expect(calls[0]?.method).toBe('GET');
        expect(calls[0]?.url).toBe('/signers/self');
        expect(paramsOf(calls[0])).toEqual({ 'signer-access-code': 'code-xyz' });
        expect(result).toEqual(signerSelfResponse);
    });

    test('self accepts the older response without signature-state flags', async () => {
        const http = {
            get: async () => ({ status: 200, data: { status: 200, data: signerResponse } }),
        } as unknown as AxiosInstance;
        const result: ISignerSelf = await new SignerDocumentsResource(http).self('code-xyz');
        expect(result.id).toBe('signer-1');
        expect(result.has_signature).toBeUndefined();
    });

    test('self requires the access code', async () => {
        const { http, calls } = mockHttp();
        await expect(new SignerDocumentsResource(http).self('')).rejects.toThrow(ValidationError);
        expect(calls.length).toBe(0);
    });

    test('confirmData sends only official identity fields and keeps the code in params', async () => {
        const { http, calls } = mockHttp();
        const dirtyPayload = {
            full_name: 'Example Signer',
            government_id: '123.456.789-00',
            email: undefined,
        };
        const result: ISigner | null = await new SignerDocumentsResource(http).confirmData(
            'doc-1',
            'code-xyz',
            dirtyPayload as never,
        );
        expect(calls[0]?.method).toBe('PUT');
        expect(calls[0]?.url).toBe('/documents/doc-1/signers/confirm-data');
        expect(calls[0]?.body).toEqual({
            full_name: 'Example Signer',
            government_id: '123.456.789-00',
        });
        expect(paramsOf(calls[0])).toEqual({ 'signer-access-code': 'code-xyz' });
        expect(result).toEqual(signerResponse);
    });

    test('confirmData sends the documented terms flag and legacy WhatsApp field', async () => {
        const { http, calls } = mockHttp();
        await new SignerDocumentsResource(http).confirmData('doc-1', 'code-xyz', {
            full_name: 'Example Signer',
            whatsapp_phone_number: '+5548999990000',
            has_accepted_terms: true,
        });
        expect(calls[0]?.body).toEqual({
            full_name: 'Example Signer',
            whatsapp_phone_number: '+5548999990000',
            has_accepted_terms: true,
        });
        expect(calls).toHaveLength(1);
    });

    test('confirmData preserves a false legacy consent value without extra requests', async () => {
        const { http, calls } = mockHttp();
        await new SignerDocumentsResource(http).confirmData('doc-1', 'code-xyz', {
            full_name: 'Example Signer',
            has_accepted_terms: false,
        });
        expect(calls).toHaveLength(1);
        expect(calls[0]?.body).toEqual({ full_name: 'Example Signer', has_accepted_terms: false });
    });

    test('confirmData requires the document ID and the access code', async () => {
        const { http } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await expect(r.confirmData('', 'code', {})).rejects.toThrow(ValidationError);
        await expect(r.confirmData('doc-1', '', {})).rejects.toThrow(ValidationError);
    });

    test('confirmData rejects malformed optional identity values before requesting', async () => {
        const { http, calls } = mockHttp();
        const r = new SignerDocumentsResource(http);
        const payloads = [
            { full_name: 42 },
            { email: 'not-an-email' },
            { government_id: 42 },
            { whatsapp_phone_number: 'not-e164' },
            { has_accepted_terms: 'true' },
        ];

        for (const payload of payloads) {
            await expect(
                r.confirmData('doc-1', 'code-xyz', payload as never),
            ).rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toHaveLength(0);
    });

    test('uploadSignature sends the official raw PNG body with type + reuse params', async () => {
        const { http, calls } = mockHttp();
        const result: void = await new SignerDocumentsResource(http).uploadSignature(
            'code-xyz',
            Buffer.from([1, 2, 3]),
            {
                imageType: 'initial',
                reuse: true,
            },
        );
        expect(calls[0]?.method).toBe('POST');
        expect(calls[0]?.url).toBe('/signature');
        expect(calls[0]?.body).toBeInstanceOf(Buffer);
        expect(calls[0]?.config).toEqual({
            params: { 'signer-access-code': 'code-xyz', type: 'initial', reuse: true },
            headers: { 'Content-Type': 'image/png' },
        });
        expect(result).toBeUndefined();
    });

    test('uploadSignature sends the typed JPEG media type', async () => {
        const { http, calls } = mockHttp();
        await new SignerDocumentsResource(http).uploadSignature(
            'code-xyz',
            Buffer.from([1, 2, 3]),
            { contentType: 'image/jpeg' } satisfies IUploadSignatureOptions,
        );
        expect(calls[0]?.config).toEqual({
            params: { 'signer-access-code': 'code-xyz', type: 'signature' },
            headers: { 'Content-Type': 'image/jpeg' },
        });
    });

    test('uploadSignature rejects malformed options before requesting', async () => {
        const { http, calls } = mockHttp();
        const r = new SignerDocumentsResource(http);
        await expect(
            r.uploadSignature('code-xyz', Buffer.from([1]), { contentType: 'image/gif' } as never),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            r.uploadSignature('code-xyz', Buffer.from([1]), { contentType: 42 } as never),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });

    test('uploadSignature rejects an empty buffer', async () => {
        const { http } = mockHttp();
        await expect(
            new SignerDocumentsResource(http).uploadSignature('code-xyz', Buffer.alloc(0)),
        ).rejects.toThrow(ValidationError);
    });

    test('download sends the required access code and never follows the expired-link redirect', async () => {
        const { http, calls } = mockHttp();
        const buf = await new SignerDocumentsResource(http).download(
            'signer-1',
            'doc-1',
            'original',
            'code-xyz',
        );
        expect(calls[0]?.method).toBe('GET');
        expect(calls[0]?.url).toBe('/signers/signer-1/documents/doc-1/download/original');
        expect(calls[0]?.config).toEqual({
            responseType: 'arraybuffer',
            maxRedirects: 0,
            params: { 'signer-access-code': 'code-xyz' },
        });
        expect(buf).toBeInstanceOf(Buffer);
    });

    test('download rejects other artifacts and a missing or blank code before requesting', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);
        const requests = [
            () => resource.download('signer-1', 'doc-1', 'pades' as never, 'code-xyz'),
            () => resource.download('signer-1', 'doc-1', 'unsupported' as never, 'code-xyz'),
            () => resource.download('signer-1', 'doc-1', 'original', undefined as never),
            () => resource.download('signer-1', 'doc-1', 'original', ''),
        ];
        for (const request of requests) await expect(request()).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });

    test('downloadSignature fetches the selected image type as arraybuffer', async () => {
        const { http, calls } = mockHttp();
        const buf = await new SignerDocumentsResource(http).downloadSignature(
            'code-xyz',
            'initial',
        );
        expect(calls[0]?.method).toBe('GET');
        expect(calls[0]?.url).toBe('/signature/initial');
        expect(calls[0]?.config).toEqual({
            responseType: 'arraybuffer',
            params: { 'signer-access-code': 'code-xyz' },
        });
        expect(buf).toBeInstanceOf(Buffer);
    });

    test('forwards non-empty server-defined signature image categories', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);

        await resource.uploadSignature('code-xyz', Buffer.from([1]), {
            imageType: 'stamp',
        });
        await resource.downloadSignature('code-xyz', 'stamp');

        expect(calls[0]?.config).toMatchObject({ params: { type: 'stamp' } });
        expect(calls[1]?.url).toBe('/signature/stamp');
    });

    test('getAssignment GETs /sign and forwards has_accepted_terms=true', async () => {
        const { http, calls } = mockHttp();
        const result: ISigningDocument = await new SignerDocumentsResource(
            http,
        ).getAssignment('code-xyz', true);
        expect(calls[0]?.method).toBe('GET');
        expect(calls[0]?.url).toBe('/sign');
        expect(paramsOf(calls[0])).toEqual({
            'signer-access-code': 'code-xyz',
            has_accepted_terms: true,
        });
        expect(result).toEqual(documentResponse);
    });

    test('getAssignment returns the signer-context assignment: own items, no signers or links', async () => {
        const signerContextResponse: ISigningDocument = {
            ...documentResponse,
            assignment: {
                id: 'assignment-1',
                method: 'virtual',
                items: [{ id: 'item-1', page: null, signer: signerResponse, field: null, value: null, completed: false }],
            },
        };
        const http = {
            get: async () => ({ status: 200, data: { status: 200, data: signerContextResponse } }),
        } as unknown as AxiosInstance;

        const result = await new SignerDocumentsResource(http).getAssignment('code-xyz');
        expect(result.assignment?.items?.[0]?.id).toBe('item-1');
        expect(result.assignment && 'signers' in result.assignment).toBe(false);
    });

    test('getAssignment omits has_accepted_terms when it is not provided', async () => {
        const { http, calls } = mockHttp();
        await new SignerDocumentsResource(http).getAssignment('code-xyz');
        expect(paramsOf(calls[0])).toEqual({ 'signer-access-code': 'code-xyz' });
    });

    test('getAssignment keeps an explicit has_accepted_terms=false', async () => {
        const { http, calls } = mockHttp();
        await new SignerDocumentsResource(http).getAssignment('code-xyz', false);
        expect(paramsOf(calls[0])).toEqual({
            'signer-access-code': 'code-xyz',
            has_accepted_terms: false,
        });
    });

    test('signMultiple sends document_ids in the body and the code as a query param', async () => {
        const { http, calls } = mockHttp();
        const result: void = await new SignerDocumentsResource(http).signMultiple(
            ['d1', 'd2'],
            'code-xyz',
        );
        expect(calls[0]?.method).toBe('PUT');
        expect(calls[0]?.url).toBe('/signers/documents/sign-multiple');
        expect(calls[0]?.body).toEqual({ document_ids: ['d1', 'd2'] });
        expect(paramsOf(calls[0])).toEqual({ 'signer-access-code': 'code-xyz' });
        expect(result).toBeUndefined();
    });

    test('declineMultiple sends document_ids + decline_reason with the code as a query param', async () => {
        const { http, calls } = mockHttp();
        const result: void = await new SignerDocumentsResource(http).declineMultiple(
            ['d1'],
            'nope',
            'code-xyz',
        );
        expect(calls[0]?.method).toBe('PUT');
        expect(calls[0]?.url).toBe('/signers/documents/decline-multiple');
        expect(calls[0]?.body).toEqual({ document_ids: ['d1'], decline_reason: 'nope' });
        expect(paramsOf(calls[0])).toEqual({ 'signer-access-code': 'code-xyz' });
        expect(result).toBeUndefined();
    });

    test('sign POSTs the entries array with the code as a query param', async () => {
        const { http, calls } = mockHttp();
        const entries = [{
            itemId: 'i1',
            fieldId: 'f1',
            pageId: 'p1',
            value: 'Ana Souza',
            internal_secret: 'do-not-send',
        }];
        const result: Record<string, unknown> = await new SignerDocumentsResource(http).sign(
            'doc-1',
            'asg-1',
            'code-xyz',
            entries,
        );
        expect(calls[0]?.method).toBe('POST');
        expect(calls[0]?.url).toBe('/documents/doc-1/assignments/asg-1');
        expect(calls[0]?.body).toEqual([
            { itemId: 'i1', fieldId: 'f1', pageId: 'p1', value: 'Ana Souza' },
        ]);
        expect(paramsOf(calls[0])).toEqual({ 'signer-access-code': 'code-xyz' });
        expect(result).toEqual({ signed: true });
    });

    test('sends exactly the field value validated and rejects missing entries', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);
        let reads = 0;
        const item = { itemId: 'i', pageId: 'p', fieldId: 'f' };
        await resource.sign('d', 'a', 'code', [{ ...item, get value() { return reads++ === 0; } }]);
        expect(calls[0]?.body).toEqual([{ ...item, value: true }]);
        await expect(resource.sign('d', 'a', 'code', new Array(1))).rejects.toThrow(ValidationError);
        expect(calls).toHaveLength(1);
    });

    test('sign preserves checkbox, numeric, choice and empty values', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);
        const item = { itemId: 'i1', fieldId: 'f1', pageId: 'p1' };
        const entries = [item, ...[true, false, 0, 'Monthly', null].map((value, i) => ({
            ...item, itemId: 'item-' + i, value,
        }))];
        await resource.sign('doc', 'asg', 'code', entries);
        expect(calls[0]?.url).toBe('/documents/doc/assignments/asg');
        expect(paramsOf(calls[0])).toEqual({ 'signer-access-code': 'code' });
        expect(calls[0]?.body).toStrictEqual(entries);
        for (const value of [NaN, Infinity, {}, []]) {
            await expect(resource.sign('doc', 'asg', 'code', [{ ...item, value: value as never }]))
                .rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toHaveLength(1);
    });

    test('bulk and field signing reject malformed entries before requesting', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);

        await expect(resource.signMultiple([''], 'code-xyz')).rejects.toBeInstanceOf(
            ValidationError,
        );
        await expect(
            resource.declineMultiple([null as never], 'reason', 'code-xyz'),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.declineMultiple(['doc-1'], ' ' as never, 'code-xyz'),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.sign('doc-1', 'asg-1', 'code-xyz', [
                { itemId: '', fieldId: 'f1', pageId: 'p1', value: 'x' },
            ]),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.sign('doc-1', 'asg-1', 'code-xyz', [null as never]),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });

    test('legal-consent and signature options require exact runtime types', async () => {
        const { http, calls } = mockHttp();
        const resource = new SignerDocumentsResource(http);

        await expect(
            resource.confirmData('doc-1', 'code-xyz', {
                has_accepted_terms: 'false' as never,
            }),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.uploadSignature('code-xyz', Buffer.from([1]), {
                reuse: 'false' as never,
            }),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.uploadSignature('code-xyz', Buffer.from([1]), {
                imageType: '' as never,
            }),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.downloadSignature('code-xyz', '' as never),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.getAssignment('code-xyz', 'false' as never),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.decline('doc-1', 'asg-1', 'code-xyz', ' '),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });

    test('decline PUTs the reject endpoint with decline_reason and the code as a query param', async () => {
        const { http, calls } = mockHttp();
        const result: void = await new SignerDocumentsResource(http).decline(
            'doc-1',
            'asg-1',
            'code-xyz',
            'bad terms',
        );
        expect(calls[0]?.method).toBe('PUT');
        expect(calls[0]?.url).toBe('/documents/doc-1/assignments/asg-1/reject');
        expect(calls[0]?.body).toEqual({ decline_reason: 'bad terms' });
        expect(paramsOf(calls[0])).toEqual({ 'signer-access-code': 'code-xyz' });
        expect(result).toBeUndefined();
        await expect(
            new SignerDocumentsResource(http).decline(
                'doc-1', 'asg-1', 'code-xyz', '😀'.repeat(2000),
            ),
        ).resolves.toBeUndefined();
        await expect(
            new SignerDocumentsResource(http).decline(
                'doc-1', 'asg-1', 'code-xyz', '😀'.repeat(2001),
            ),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(2);
    });
});

describe('SignerDocumentsResource signing page and envelope reads', () => {
    type Call = { method: string; url: string; body?: unknown; config?: unknown };
    const recorder = (data: unknown = {}) => {
        const calls: Call[] = [];
        const reply = () => ({ status: 200, data: { status: 200, message: '', data } });
        const http = {
            get: async (url: string, config?: unknown) => {
                calls.push({ method: 'GET', url, config });
                return url.includes('logo') || url.includes('/downloads/')
                    ? { status: 200, data: Buffer.from('bytes').buffer }
                    : reply();
            },
            post: async (url: string, body?: unknown, config?: unknown) => {
                calls.push({ method: 'POST', url, body, config });
                return reply();
            },
            put: async (url: string, body?: unknown, config?: unknown) => {
                calls.push({ method: 'PUT', url, body, config });
                return reply();
            },
        } as unknown as AxiosInstance;
        return { calls, resource: new SignerDocumentsResource(http) };
    };
    const code = { 'signer-access-code': 'code' };

    test('reads the signing document with envelope expansion and another envelope document', async () => {
        const { resource, calls } = recorder();
        await resource.getAssignment('code');
        await resource.getAssignment('code', false);
        await resource.getAssignment('code', { hasAcceptedTerms: true, expand: ['envelope'], documentId: 'doc-2' });
        await resource.getAssignment('code', { expand: [] });
        await resource.getCurrent('signer-1', 'code', { expand: ['envelope'] });
        expect(calls).toEqual([
            { method: 'GET', url: '/sign', config: { params: code } },
            { method: 'GET', url: '/sign', config: { params: { ...code, has_accepted_terms: false } } },
            {
                method: 'GET',
                url: '/sign',
                config: { params: { ...code, has_accepted_terms: true, document_id: 'doc-2', expand: 'envelope' } },
            },
            { method: 'GET', url: '/sign', config: { params: code } },
            { method: 'GET', url: '/signers/signer-1/document', config: { params: { ...code, expand: 'envelope' } } },
        ]);
    });

    test('filters signer document lists and searches by envelope', async () => {
        const { resource, calls } = recorder([]);
        await resource.list('signer-1', 'code', { envelope_id: 'env-1' });
        await resource.search('signer-1', 'code', 'kit', { envelope_id: 'env-1' });
        await resource.searchAsWorkspace('signer-1', undefined, { envelope_id: 'env-1' });
        expect(calls.map((call) => call.config)).toEqual([
            { params: { envelope_id: 'env-1', ...code } },
            { params: { ...code, search: 'kit', envelope_id: 'env-1' } },
            { params: { envelope_id: 'env-1' } },
        ]);
    });

    test('forwards every documented filter and never lets params replace the access code', async () => {
        const { resource, calls } = recorder([]);
        const filters = {
            status: 'pending_signature,certificated', method: 'virtual' as const, tags: 'tag-1,tag-2',
            sort: '-name' as const, page: 2, per_page: 50,
        };
        const sent = {
            status: 'pending_signature,certificated', method: 'virtual', tags: 'tag-1,tag-2',
            sort: '-name', page: 2, 'per-page': 50,
        };
        const params = { ...filters, search: 'kit', 'signer-access-code': 'other', ' signer-access-code ': 'other' };
        await resource.list('signer-1', 'code', params);
        await resource.search('signer-1', 'code', undefined, params);
        await resource.search('signer-1', 'code', 'agreement', params);
        await resource.listAsWorkspace('signer-1', params);
        await resource.searchAsWorkspace('signer-1', 'agreement', params);
        expect(calls.map((call) => call.config)).toEqual([
            { params: { ...sent, search: 'kit', ...code } },
            { params: { ...sent, search: 'kit', ...code } },
            { params: { ...sent, search: 'agreement', ...code } },
            { params: { ...sent, search: 'kit' } },
            { params: { ...sent, search: 'agreement' } },
        ]);
    });

    test('search reads filters from getters and accepts an interface without an index signature', async () => {
        interface Filters { envelope_id: string }
        class EnvelopeFilter implements Filters { get envelope_id() { return 'env-1'; } }
        const { resource, calls } = recorder([]);
        const filter: Filters = new EnvelopeFilter();
        await resource.search('signer-1', 'code', 'kit', filter);
        await resource.searchAsWorkspace('signer-1', 'kit', filter);
        expect(calls.map((call) => call.config)).toEqual([
            { params: { envelope_id: 'env-1', search: 'kit', ...code } },
            { params: { envelope_id: 'env-1', search: 'kit' } },
        ]);
    });

    test('brands the page, resends the certified copy, and downloads it without following redirects', async () => {
        const { resource, calls } = recorder({ available: true, notification_method: 'Email', resends_left: null, sent_to: 'j***@example.com' });
        await resource.getTheme('code');
        expect(await resource.downloadLogo('code')).toBeInstanceOf(Buffer);
        await resource.resendCertifiedCopy('code');
        await resource.resendCertifiedCopy('code', 'doc-2');
        expect(await resource.downloadCertifiedCopy('a'.repeat(64))).toBeInstanceOf(Buffer);
        await resource.downloadCertifiedCopy('b'.repeat(64), 'pades');
        await resource.resendCertifiedCopyFromLink('c'.repeat(64));
        expect(calls).toEqual([
            { method: 'GET', url: '/sign/theme', config: { params: code } },
            { method: 'GET', url: '/sign/logo', config: { responseType: 'arraybuffer', params: code } },
            { method: 'POST', url: '/sign/certified-copy', body: {}, config: { params: code } },
            { method: 'POST', url: '/sign/certified-copy', body: { document_id: 'doc-2' }, config: { params: code } },
            { method: 'GET', url: `/signers/downloads/${'a'.repeat(64)}`, config: { responseType: 'arraybuffer', maxRedirects: 0 } },
            { method: 'GET', url: `/signers/downloads/${'b'.repeat(64)}/pades`, config: { responseType: 'arraybuffer', maxRedirects: 0 } },
            { method: 'POST', url: `/signers/downloads/${'c'.repeat(64)}/resend`, body: undefined, config: undefined },
        ]);
    });

    test('returns accept-terms data and normalises the confirm-data acknowledgement', async () => {
        const accepted = { full_name: 'Example Signer', email: 'signer@example.com', has_accepted_terms: true };
        expect(await recorder(accepted).resource.acceptTerms('code')).toEqual(accepted);
        const confirm = recorder([]);
        expect(await confirm.resource.confirmData('doc-1', 'code', {
            email: 'signer@example.com',
            whatsapp_phone_number: '+5511999998888',
            has_accepted_terms: true,
        })).toBeNull();
        expect(confirm.calls[0]?.body).toEqual({
            email: 'signer@example.com',
            whatsapp_phone_number: '+5511999998888',
            has_accepted_terms: true,
        });
        expect(await recorder(signerResponse).resource.confirmData('doc-1', 'code', { email: 'signer@example.com' }))
            .toEqual(signerResponse);
    });

    test('rejects malformed signing options and blank credentials before requesting', async () => {
        const { resource, calls } = recorder();
        const requests = [
            () => resource.getAssignment('code', { expand: ['document'] as never }),
            () => resource.getAssignment('code', { expand: 'envelope' as never }),
            () => resource.getAssignment('code', { documentId: ' ' }),
            () => resource.getAssignment('code', { hasAcceptedTerms: 'yes' as never }),
            () => resource.getCurrent('signer-1', 'code', null as never),
            () => resource.search('signer-1', 'code', 1 as never),
            () => resource.searchAsWorkspace('signer-1', 'kit', null as never),
            () => resource.getTheme(''),
            () => resource.downloadLogo(' '),
            () => resource.resendCertifiedCopy('code', ''),
            () => resource.resendCertifiedCopy(''),
            () => resource.downloadCertifiedCopy(''),
            () => resource.downloadCertifiedCopy('token', 'certificated' as never),
            () => resource.resendCertifiedCopyFromLink('..'),
        ];
        for (const request of requests) await expect(request()).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });
});

describe('SignerDocumentsResource workspace list isolation', () => {
    test('listAsWorkspace drops a signer-access-code smuggled through list params', async () => {
        const calls: Array<{ url: string; config: unknown }> = [];
        const workspaceHttp = {
            get: async (url: string, config: unknown) => {
                calls.push({ url, config });
                return { status: 200, data: { status: 200, data: [] } };
            },
        } as unknown as AxiosInstance;
        await new SignerDocumentsResource(workspaceHttp).listAsWorkspace('signer-1', {
            'signer-access-code': 'code',
            envelope_id: 'env-1',
        });
        expect(calls).toEqual([{ url: '/signers/signer-1/documents', config: { params: { envelope_id: 'env-1' } } }]);
    });
});
