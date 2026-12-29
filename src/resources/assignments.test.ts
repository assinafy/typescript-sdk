import { describe, test, expect } from 'bun:test';
import {
    AssignmentResource,
    buildAssignmentEstimatePayload,
    buildAssignmentPayload,
    DIGITAL_CERTIFICATE_REQUIRES_VIRTUAL_METHOD,
} from './assignments';
import { ValidationError } from '../errors';
import type { AxiosInstance } from 'axios';
import type { ISignerIdentityReview, ISignerReplacementPreview } from '../types';
import { recordingHttp } from '../testing/recording-http';

describe('assignment workflow', () => {
    test('prices and sends the same reviewers separately from the signers', async () => {
        const { http, calls } = recordingHttp();
        const resource = new AssignmentResource(http);
        const signers = [{ id: 's' }];
        const approvers = [{ id: 'r' }, { id: 'w', verification_method: 'Whatsapp' as const }];
        for (const allow_handoff of [false, true]) {
            const payload = { signers, approvers: [...approvers, { id: 'e', verification_method: 'Email' as const, step: 1 }], allow_handoff };
            await resource.estimateCost('d', payload);
            await resource.create('d', payload);
            const expected = { method: 'virtual', signers, allow_handoff, approvers: [...approvers, { id: 'e', verification_method: 'Email' }] };
            expect(calls.splice(0)).toEqual([
                { method: 'POST', url: '/documents/d/assignments/estimate-cost', body: expected, config: undefined },
                { method: 'POST', url: '/documents/d/assignments', body: expected, config: {} },
            ]);
        }
    });

    test('keeps the credit ceiling read during validation', () => {
        let reads = 0;
        const body = buildAssignmentPayload({ signers: ['s'], get max_total_credits() { return reads++ ? 10 : 0; } });
        expect(body['max_total_credits']).toBe(0);
    });

    test('rejects duplicate, signing or invalid reviewers before pricing or sending', async () => {
        const { http, calls } = recordingHttp();
        const resource = new AssignmentResource(http);
        for (const options of [
            { signers: new Array(1) }, { approvers: new Array(1) }, { entries: new Array(1) },
            { allow_handoff: 1 }, { hide_signers: 'yes' }, { hide_signer_count: true },
            { hide_signers: null, hide_signer_count: true }, { approvers: {} }, { approvers: [null] },
            { approvers: [{ id: ' ' }] }, { approvers: [{ id: 's' }] }, { approvers: [{ id: 'a' }, { id: 'a' }] },
            { approvers: [{ id: 'r', verification_method: 'Bypass' }] },
        ]) {
            const payload = { signers: [{ id: 's' }], ...options } as never;
            await expect(resource.create('doc', payload)).rejects.toBeInstanceOf(ValidationError);
            await expect(resource.estimateCost('doc', payload)).rejects.toBeInstanceOf(ValidationError);
        }
        await expect(resource.estimateCost('d', { signers: [{}], approvers: [{ id: 'r' }] }))
            .rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });

    test('preserves the sender preview order, Unicode reason and zero credit ceiling', async () => {
        const preview: ISignerReplacementPreview = {
            documents: [{ id: 'b', name: 'B.pdf' }, { id: 'a', name: null }], channels: ['Email'], credits: 0,
        };
        const { http, calls } = recordingHttp(preview);
        const resource = new AssignmentResource(http);
        const result = await resource.previewReplacement('d/1', 's/1');
        expect(result).toEqual(preview);
        const body = { document_ids: result.documents.map(d => d.id), reason: '📄'.repeat(255), signer_id: 'new', max_total_credits: 0 };
        const url = '/documents/d%2F1/signers/s%2F1/replacement';
        await resource.replaceSigner('d/1', 's/1', { ...body, email: 'unused@example.com' } as never);
        expect(calls).toEqual([{ method: 'GET', url, config: undefined }, { method: 'POST', url, body, config: undefined }]);
        calls.length = 0;
        for (const invalid of [{ document_ids: [] }, { document_ids: [''] }, { reason: ' ' }, { reason: body.reason + 'x' },
            { signer_id: '' }, { max_total_credits: -1 }, { max_total_credits: NaN }]) {
            await expect(resource.replaceSigner('d', 's', { ...body, ...invalid })).rejects.toBeInstanceOf(ValidationError);
        }
        await expect(resource.previewReplacement('..', 's')).rejects.toBeInstanceOf(ValidationError);
        await expect(resource.replaceSigner('d', '', body)).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });
});

describe('assignment capacities and notification history', () => {
    test('preserves capacities on both create and estimate without changing their price descriptors', () => {
        for (const sign_as of ['Witness', 'Sign', null] as const) {
            expect(buildAssignmentPayload({ signers: [{ id: 's', sign_as }] })['signers']).toEqual([{ id: 's', sign_as }]);
            expect(buildAssignmentEstimatePayload({ signers: [{ sign_as }] })['signers']).toEqual([{ sign_as }]);
        }
        for (const sign_as of ['', 'witness', ['Sign'], 1, {}]) {
            expect(() => buildAssignmentPayload({ signers: [{ id: 's', sign_as: sign_as as never }] })).toThrow(ValidationError);
            expect(() => buildAssignmentEstimatePayload({ signers: [{ sign_as: sign_as as never }] })).toThrow(ValidationError);
        }
    });

    test('keeps both capacities on estimates and assignments, including collect placements', () => {
        const signers = (['Party', 'Witness'] as const).map(sign_as => ({ id: 's', sign_as, embedded: false }));
        const fields = signers.map(({ sign_as }, left) => ({
            signer_id: 's', field_id: 'f', sign_as,
            display_settings: { left, top: 0, width: 1, height: 1, fontSize: 10 },
        }));
        const collect = { method: 'collect' as const, signers, entries: [{ page_id: 'p', fields }] };
        const certificate = {
            method: 'virtual' as const,
            signers: signers.map(s => ({ ...s, verification_method: 'DigitalCertificate' as const })),
        };
        for (const build of [buildAssignmentPayload, buildAssignmentEstimatePayload]) {
            expect(build(collect)).toEqual(collect);
            expect(build(certificate)).toEqual(certificate);
            expect(() => build({ signers: [...certificate.signers, { id: 'other' }] })).toThrow(ValidationError);
            for (const sign_as of [null, 'invalid']) {
                expect(() => build({ ...collect, entries: [{ page_id: 'p', fields: [
                    { signer_id: 's', field_id: 'f', sign_as: sign_as as never },
                ] }] })).toThrow(ValidationError);
            }
        }
        expect(() => buildAssignmentEstimatePayload({ signers: [{ id: ' ' }] })).toThrow(ValidationError);
    });

    test('hides signers and their number on every send and estimate, never with a certificate signer', () => {
        for (const flags of [
            { hide_signers: true }, { hide_signers: true, hide_signer_count: true },
            { hide_signers: false, hide_signer_count: false }, { hide_signers: null, hide_signer_count: null },
        ]) {
            const payload = { signers: [{ id: 's' }], ...flags };
            expect(buildAssignmentPayload(payload)).toEqual({ method: 'virtual', ...payload });
            expect(buildAssignmentEstimatePayload(payload)).toEqual({ method: 'virtual', ...payload });
        }
        const certificate = { signers: [{ id: 's', verification_method: 'DigitalCertificate' as const }], hide_signers: true };
        expect(() => buildAssignmentPayload(certificate)).toThrow(ValidationError);
        expect(() => buildAssignmentEstimatePayload(certificate)).toThrow(ValidationError);
    });

    test('names a placed field and sets whether this document requires it', () => {
        const display_settings = { left: 0, top: 0, width: 1, height: 1, fontSize: 10 };
        const build = (options: object) => buildAssignmentPayload({
            method: 'collect', entries: [{ page_id: 'p', fields: [{ signer_id: 's', field_id: 'f', display_settings, ...options }] }],
        })['entries'];
        for (const options of [
            { field_name: 'x'.repeat(255), field_required: false }, { field_name: null, field_required: null }, { field_required: true },
        ]) {
            expect(build(options)).toEqual([{ page_id: 'p', fields: [{ signer_id: 's', field_id: 'f', display_settings, ...options }] }]);
        }
        for (const invalid of [{ field_name: 1 }, { field_name: 'x'.repeat(256) }, { field_required: 'false' }]) {
            expect(() => build(invalid)).toThrow(ValidationError);
        }
    });

    test.each(['allow_handoff', 'require_scroll_to_end', 'require_signature_image'] as const)('accepts a boolean or null %s', (key) => {
        for (const value of [false, true, null]) {
            expect(buildAssignmentPayload({ signers: ['s'], [key]: value })[key]).toBe(value);
        }
        expect(buildAssignmentPayload({ signers: ['s'] })).not.toHaveProperty(key);
        for (const invalid of ['false', {}, 1]) {
            expect(() => buildAssignmentPayload({ signers: ['s'], [key]: invalid as never })).toThrow(ValidationError);
        }
    });

    test('create sends the Idempotency-Key only when one is given', async () => {
        const { http, calls } = recordingHttp({ id: 'a' });
        const resource = new AssignmentResource(http);
        await resource.create('d', { signers: ['s'], require_signature_image: true }, { idempotencyKey: 'key-1' });
        await resource.create('d', { signers: ['s'] });
        const call = { method: 'POST', url: '/documents/d/assignments' };
        expect(calls).toEqual([
            { ...call, body: { method: 'virtual', signers: [{ id: 's' }], require_signature_image: true },
                config: { headers: { 'Idempotency-Key': 'key-1' } } },
            { ...call, body: { method: 'virtual', signers: [{ id: 's' }] }, config: {} },
        ]);
        for (const options of [null, { idempotencyKey: ' ' }, { idempotencyKey: 1 }]) {
            await expect(resource.create('d', { signers: ['s'] }, options as never)).rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toHaveLength(2);
    });

    test('reads capacities and detailed delivery history without dropping timestamps', async () => {
        const response = [{ signer_id: 's', sign_as: 'Witness', notification_history: [{
            event: 'signature_request', status: 'delivered', error_code: null, error_message: null,
            sent_at: '2026-11-24T12:00:00Z', failed_at: null, delivered_at: '2026-11-24T12:00:01Z', opened_at: null,
        }] }];
        const { http, calls } = recordingHttp(response);
        const resource = new AssignmentResource(http);
        expect(await resource.getSignerCapacities('doc/1')).toEqual(response);
        expect(await resource.getNotificationHistory('doc/1')).toEqual(response);
        expect(calls).toEqual([
            { method: 'GET', url: '/documents/doc%2F1/signer-capacities', config: undefined },
            { method: 'GET', url: '/documents/doc%2F1/notification-history', config: undefined },
        ]);
        await expect(resource.getSignerCapacities('')).rejects.toBeInstanceOf(ValidationError);
        await expect(resource.getNotificationHistory('..')).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(2);
    });
});

describe('AssignmentResource identity verification', () => {
    const review: ISignerIdentityReview = {
        id: 'verification-1', status: 'InReview',
        verification_method: 'IdDocumentFaceMatchBasic',
        reason_codes: [{ code: 'NAME_MISMATCH', description: 'Name differs' }],
        evidence_available: true, expected: { name: 'Example Signer', cpf: null },
        document: { type: 'CNH', name: 'EXAMPLE SIGNER', cpf: null },
        matches: { cpf: null, name: 0.52, birth_date: null },
        checks: [{ name: 'name', result: 'review', score: 0.52, reasons: ['NAME_MISMATCH'] }],
        images: ['document_front', 'face'], ruleset_version: '2026-10-12.2',
        evidence_sha256: null, reviewed_by: null, reviewed_at: null, review_note: null,
        completed_at: null,
    };

    test('reads the complete review and downloads each allowed evidence image', async () => {
        const calls: unknown[] = [];
        const bytes = Buffer.from('evidence');
        const http = {
            get: async (url: string, config?: unknown) => {
                calls.push({ url, config });
                return { status: 200, data: config ? bytes : { status: 200, data: review } };
            },
        } as unknown as AxiosInstance;
        const resource = new AssignmentResource(http);
        expect(await resource.getIdentityVerification('doc/1', 'asg?1', 'signer#1')).toEqual(review);
        for (const name of ['document_front', 'document_back', 'document_pdf', 'face'] as const) {
            expect(await resource.downloadIdentityVerificationImage('doc/1', 'asg?1', 'signer#1', name)).toEqual(bytes);
        }
        const path = '/documents/doc%2F1/assignments/asg%3F1/signers/signer%231/identity-verification';
        expect(calls).toEqual([
            { url: path, config: undefined },
            ...['document_front', 'document_back', 'document_pdf', 'face'].map((name) => ({
                url: `${path}/images/${name}`, config: { responseType: 'arraybuffer' },
            })),
        ]);
    });

    test('posts only the decision and optional nullable note', async () => {
        const calls: unknown[] = [];
        const http = {
            post: async (url: string, body: unknown) => {
                calls.push({ url, body });
                return { status: 200, data: { status: 200, data: { ...review, status: 'Approved', images: [] } } };
            },
        } as unknown as AxiosInstance;
        const resource = new AssignmentResource(http);
        for (const payload of [
            { decision: 'Approved' as const },
            { decision: 'Rejected' as const, note: null },
            { decision: 'Approved' as const, note: 'Verified independently.', extra: 'private' },
        ]) {
            const result = await resource.reviewIdentityVerification('d', 'a', 's', payload);
            expect(result.status).toBe('Approved');
            expect(result.images).toEqual([]);
            expect(result.reason_codes[0]?.description).toBe('Name differs');
        }
        expect(calls).toEqual([
            { url: '/documents/d/assignments/a/signers/s/identity-verification/review', body: { decision: 'Approved' } },
            { url: '/documents/d/assignments/a/signers/s/identity-verification/review', body: { decision: 'Rejected', note: null } },
            { url: '/documents/d/assignments/a/signers/s/identity-verification/review', body: { decision: 'Approved', note: 'Verified independently.' } },
        ]);
    });

    test('rejects invalid identifiers, evidence names and decisions before requesting', async () => {
        let calls = 0;
        const http = { get: async () => { calls++; }, post: async () => { calls++; } } as unknown as AxiosInstance;
        const resource = new AssignmentResource(http);
        const requests = [
            () => resource.getIdentityVerification('', 'a', 's'),
            () => resource.getIdentityVerification('d', '', 's'),
            () => resource.getIdentityVerification('d', 'a', ' '),
            () => resource.downloadIdentityVerificationImage('d', 'a', 's', '../face' as never),
            ...[null, [], {}, { decision: 'approved' }, { decision: 'Approved', note: 1 },
                { decision: 'Rejected', note: 'x'.repeat(2001) }].map((payload) =>
                () => resource.reviewIdentityVerification('d', 'a', 's', payload as never)),
        ];
        for (const request of requests) await expect(request()).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toBe(0);
    });

    test('enforces verification and notification pairings on creation and pricing', () => {
        for (const verification_method of ['Email', 'Whatsapp', 'Bypass', 'DigitalCertificate', 'IdDocumentFaceMatchBasic'] as const) {
            for (const channel of ['Email', 'Whatsapp', 'Bypass'] as const) {
                const signers = [{ id: 's', verification_method, notification_methods: [channel] }];
                for (const build of [buildAssignmentPayload, buildAssignmentEstimatePayload]) {
                    if (['Email', 'Whatsapp'].includes(verification_method) && channel !== verification_method) {
                        expect(() => build({ signers })).toThrow(ValidationError);
                    } else {
                        expect(build({ signers })['signers']).toEqual(signers);
                    }
                }
            }
        }
    });
});

describe('buildAssignmentPayload', () => {
    test('rejects malformed payload objects with ValidationError', () => {
        expect(() => buildAssignmentPayload(null as never)).toThrow(ValidationError);
        expect(() => buildAssignmentEstimatePayload([] as never)).toThrow(ValidationError);
    });

    test('normalises string signer ids into {id} objects', () => {
        const body = buildAssignmentPayload({ signers: ['a', 'b'] });
        expect(body).toEqual({ method: 'virtual', signers: [{ id: 'a' }, { id: 'b' }] });
    });

    test('validates and sends the same capacity on a getter-backed signer', () => {
        let reads = 0;
        const signer = { id: 's', get sign_as() { return reads++ ? 'invalid' as never : 'Party' as const; } };
        expect(buildAssignmentPayload({ signers: [signer] })['signers']).toEqual([{ id: 's', sign_as: 'Party' }]);
        expect(reads).toBe(1);
    });

    test('accepts legacy signer_ids and signerIds payloads', () => {
        expect(buildAssignmentPayload({ signer_ids: ['a'] })).toEqual({
            method: 'virtual',
            signers: [{ id: 'a' }],
        });
        expect(buildAssignmentPayload({ signerIds: ['b'] })).toEqual({
            method: 'virtual',
            signers: [{ id: 'b' }],
        });
    });

    test('accepts objects with id or signer_id', () => {
        const body = buildAssignmentPayload({
            signers: [{ id: 'a' }, { signer_id: 'b' }],
        });
        expect(body['signers']).toEqual([{ id: 'a' }, { id: 'b' }]);
        expect(buildAssignmentPayload({
            signers: [{ id: 'certificate-signer', verification_method: 'DigitalCertificate' }],
        })['signers']).toEqual([
            { id: 'certificate-signer', verification_method: 'DigitalCertificate' },
        ]);
    });

    test('forwards the sequential-signing step on signer objects', () => {
        const body = buildAssignmentPayload({
            signers: [
                { id: 'a', step: 1 },
                { id: 'b', verification_method: 'Whatsapp', notification_methods: ['Whatsapp'], step: 2 },
            ],
        });
        expect(body['signers']).toEqual([
            { id: 'a', step: 1 },
            { id: 'b', verification_method: 'Whatsapp', notification_methods: ['Whatsapp'], step: 2 },
        ]);
    });

    test('allows estimation payloads without signer ids when methods are supplied', () => {
        const body = buildAssignmentEstimatePayload({
            signers: [{ verification_method: 'DigitalCertificate', step: 1 }, { step: 2 }],
        });
        expect(body).toEqual({
            method: 'virtual',
            signers: [{ verification_method: 'DigitalCertificate', step: 1 }, { step: 2 }],
        });
    });

    test('estimates keep each certificate signer alone in its step, as creation does', () => {
        const certificate = { verification_method: 'DigitalCertificate' as const, notification_methods: ['Email' as const] };
        expect(buildAssignmentEstimatePayload({ signers: [{ ...certificate, step: 1 }, { ...certificate, step: 2 }] }))
            .toEqual({ method: 'virtual', signers: [{ ...certificate, step: 1 }, { ...certificate, step: 2 }] });
        for (const signers of [[certificate, certificate], [{ ...certificate, step: 1 }, { ...certificate, step: 1 }]]) {
            expect(() => buildAssignmentEstimatePayload({ signers })).toThrow(
                'DigitalCertificate assignment cost signers must be alone in their step',
            );
        }
        // Step gaps are priced; only creation refuses them.
        const signers = [{ id: 'a', step: 1 }, { id: 'b', step: 3 }];
        expect(buildAssignmentEstimatePayload({ signers })).toEqual({ method: 'virtual', signers });
        expect(() => buildAssignmentPayload({ signers })).toThrow('contiguous');
    });

    test('a collect assignment places a field for every listed signer', () => {
        const display_settings = { left: 1, top: 1, width: 10, height: 10, fontSize: 12 };
        const entries = [{ page_id: 'page-1', fields: [{ signer_id: 'a', field_id: 'f', display_settings }] }];
        expect(buildAssignmentPayload({ method: 'collect', signers: ['a'], entries })['signers']).toEqual([{ id: 'a' }]);
        expect(() => buildAssignmentPayload({ method: 'collect', signers: ['a', 'b'], entries }))
            .toThrow('Each listed collect signer needs at least one field');
    });

    test('rejects certificate collect payloads with a stable code', () => {
        const entries = [{ page_id: 'page-1', fields: [] }];
        const requests: Array<() => unknown> = [
            () => buildAssignmentPayload({
                method: 'collect',
                signers: [{ id: 'certificate-signer', verification_method: 'DigitalCertificate' }],
                entries,
            }),
            () => buildAssignmentEstimatePayload({
                method: 'collect',
                signers: [{ verification_method: 'DigitalCertificate' }],
                entries,
            }),
        ];

        for (const request of requests) {
            let caught: unknown;
            try {
                request();
            } catch (error) {
                caught = error;
            }
            expect(caught).toBeInstanceOf(ValidationError);
            expect((caught as ValidationError).errors).toEqual({
                code: DIGITAL_CERTIFICATE_REQUIRES_VIRTUAL_METHOD,
                method: 'collect',
            });
        }
    });

    test('projects collect entries and display settings to their exact wire fields', () => {
        const entries = [{
            page_id: 'page-1',
            internal_secret: 'do-not-send',
            fields: [{
                signer_id: 'signer-1',
                field_id: 'field-1',
                internal_secret: 'do-not-send',
                display_settings: {
                    left: 10,
                    top: 20,
                    width: 120,
                    height: 30,
                    fontSize: 12,
                    fontFamily: 'Arial',
                    backgroundColor: '#ffffff',
                    internal_secret: 'do-not-send',
                },
            }],
        }];
        const expectedEntries = [{
            page_id: 'page-1',
            fields: [{
                signer_id: 'signer-1',
                field_id: 'field-1',
                display_settings: {
                    left: 10,
                    top: 20,
                    width: 120,
                    height: 30,
                    fontSize: 12,
                    fontFamily: 'Arial',
                    backgroundColor: '#ffffff',
                },
            }],
        }];
        expect(buildAssignmentPayload({
            method: 'collect',
            signers: ['signer-1'],
            entries,
        })).toEqual({
            method: 'collect',
            signers: [{ id: 'signer-1' }],
            entries: expectedEntries,
        });
        expect(buildAssignmentEstimatePayload({
            method: 'collect',
            signers: [{}],
            entries,
        })).toEqual({
            method: 'collect',
            signers: [{}],
            entries: expectedEntries,
        });
    });

    test('requires a signer list for collect estimates', () => {
        // The API prices per signer in both modes and rejects a signer-less estimate.
        expect(() => buildAssignmentEstimatePayload({
            method: 'collect',
            signers: [],
            entries: [{ page_id: 'page-1', fields: [] }],
        })).toThrow(ValidationError);
    });

    test('requires entries to send a collect request, not to price it', () => {
        // An estimate prices the listed signers, so its entries are optional.
        expect(buildAssignmentEstimatePayload({ method: 'collect', signers: [{}] })).toEqual({ method: 'collect', signers: [{}] });
        expect(() => buildAssignmentPayload({ method: 'collect', signers: ['a'] })).toThrow(
            ValidationError,
        );
    });

    test('collect may omit signers but must place a field; virtual still needs a signer', () => {
        const fields = [{ signer_id: 's1', field_id: 'f1', display_settings: { left: 1, top: 2, width: 3, height: 4, fontSize: 12 } }];
        expect(buildAssignmentPayload({ method: 'collect', entries: [{ page_id: 'p1', fields }] })).toEqual({
            method: 'collect',
            entries: [{ page_id: 'p1', fields }],
        });
        for (const payload of [
            { method: 'collect' as const, signers: ['s1'], entries: [{ page_id: 'p1', fields: [] }] },
            { method: 'collect' as const, entries: [] },
            { method: 'collect' as const, entries: [{ page_id: 'p1', fields: [{ signer_id: 's1', field_id: 'f1' }] }] },
            { method: 'collect' as const, signers: { id: 's1' } as never, entries: [{ page_id: 'p1', fields }] },
            { method: 'collect' as const, signer_ids: 's1' as never, entries: [{ page_id: 'p1', fields }] },
            { method: 'virtual' as const },
        ]) {
            expect(() => buildAssignmentPayload(payload)).toThrow(ValidationError);
        }
    });

    test('an empty notification list lets the API infer the verification channel', () => {
        const signer = { verification_method: 'Whatsapp' as const, notification_methods: [] };
        expect(buildAssignmentPayload({ signers: [{ id: 's', ...signer }] })['signers']).toEqual([{ id: 's', ...signer }]);
        expect(buildAssignmentEstimatePayload({ signers: [signer] })['signers']).toEqual([signer]);
    });

    test('resetExpiration accepts Unix seconds and clearing values', async () => {
        const { http, calls } = recordingHttp();
        const resource = new AssignmentResource(http);
        for (const expires_at of [1_893_456_000, '1893456000', '0', 0, '']) {
            await resource.resetExpiration('doc', 'asg', expires_at);
            expect(calls.at(-1)).toMatchObject({
                method: 'PUT', url: '/documents/doc/assignments/asg/reset-expiration', body: { expires_at },
            });
        }
    });

    test('expires_at takes a date, Unix seconds or null; max_total_credits may be null', () => {
        expect(buildAssignmentPayload({ signers: ['s'], expires_at: 1_893_456_000 })['expires_at']).toBe(1_893_456_000);
        const cleared = buildAssignmentPayload({ signers: ['s'], expires_at: null, max_total_credits: null });
        expect(cleared).toEqual({ method: 'virtual', signers: [{ id: 's' }], expires_at: null });
        // `0` and `''` also mean no deadline; `''` goes out as null.
        expect(buildAssignmentPayload({ signers: ['s'], expires_at: 0 })['expires_at']).toBe(0);
        expect(buildAssignmentPayload({ signers: ['s'], expires_at: '' })['expires_at']).toBeNull();
        for (const expires_at of [-1, 'tomorrow']) {
            expect(() => buildAssignmentPayload({ signers: ['s'], expires_at })).toThrow(ValidationError);
        }
    });

    test('rejects malformed collect entry trees', () => {
        const malformed = [
            null,
            [null],
            [{}],
            [{ page_id: 'page-1', fields: null }],
            [{ page_id: 'page-1', fields: [null] }],
            [{ page_id: 'page-1', fields: [{ signer_id: '', field_id: 'field-1' }] }],
            [{ page_id: 'page-1', fields: [{ signer_id: 'signer-1' }] }],
            [{
                page_id: 'page-1',
                fields: [{
                    signer_id: 'signer-1',
                    field_id: 'field-1',
                    display_settings: null,
                }],
            }],
            [{
                page_id: 'page-1',
                fields: [{
                    signer_id: 'signer-1',
                    field_id: 'field-1',
                    display_settings: {
                        left: 0,
                        top: 0,
                        width: 1,
                        height: 1,
                        fontSize: 1,
                        fontFamily: 123,
                    },
                }],
            }],
            [{
                page_id: 'page-1',
                fields: [{
                    signer_id: 'signer-1',
                    field_id: 'field-1',
                    display_settings: { left: 0 },
                }],
            }],
        ];
        for (const entries of malformed) {
            expect(() => buildAssignmentPayload({
                method: 'collect',
                signers: ['signer-1'],
                entries,
            } as never)).toThrow(ValidationError);
        }
    });

    test('rejects invalid methods, signer IDs, channels, steps, and copy receivers', () => {
        expect(() =>
            buildAssignmentPayload({ method: 'other' as never, signers: ['a'] }),
        ).toThrow(ValidationError);
        expect(() => buildAssignmentPayload({ signers: [' '] })).toThrow(ValidationError);
        expect(() =>
            buildAssignmentPayload({ signers: [{ id: 'a', step: 0 }] }),
        ).toThrow(ValidationError);
        expect(() =>
            buildAssignmentPayload({
                signers: [{ id: 'a', verification_method: 'SMS' as never }],
            }),
        ).toThrow(ValidationError);
        expect(() =>
            buildAssignmentPayload({
                signers: [{ id: 'a', notification_methods: ['SMS' as never] }],
            }),
        ).toThrow(ValidationError);
        for (const copy_receivers of [[''], [' '], 'c', [1], null]) {
            expect(() =>
                buildAssignmentPayload({ signers: ['a'], copy_receivers: copy_receivers as never }),
            ).toThrow(ValidationError);
        }
        expect(() =>
            buildAssignmentPayload({ signers: ['a'], message: 42 as never }),
        ).toThrow(ValidationError);
        expect(() =>
            buildAssignmentPayload({
                signers: [{ id: 'a', step: 1 }, { id: 'b' }],
            }),
        ).toThrow(ValidationError);
        expect(() =>
            buildAssignmentPayload({
                signers: [{ id: 'a', step: 1 }, { id: 'b', step: 3 }],
            }),
        ).toThrow(ValidationError);
        expect(() =>
            buildAssignmentPayload({
                signers: [
                    { id: 'a', verification_method: 'DigitalCertificate' },
                    { id: 'b' },
                ],
            }),
        ).toThrow(ValidationError);
        expect(() =>
            buildAssignmentPayload({ signers: ['a'], expires_at: 'not-a-date' }),
        ).toThrow(ValidationError);
    });

    test('requires the method-specific cost-estimate inputs', () => {
        expect(() =>
            buildAssignmentEstimatePayload({ method: 'other' as never, signers: [{}] }),
        ).toThrow(ValidationError);
        // JavaScript callers can still omit `signers` that the type now requires.
        expect(() => buildAssignmentEstimatePayload({ method: 'virtual' } as never)).toThrow(
            ValidationError,
        );
        expect(() => buildAssignmentEstimatePayload({ method: 'collect' } as never)).toThrow(
            ValidationError,
        );
        expect(() =>
            buildAssignmentEstimatePayload({
                signers: [{ verification_method: 'SMS' as never }],
            }),
        ).toThrow(ValidationError);
        expect(() =>
            buildAssignmentEstimatePayload({ signers: [null as never] }),
        ).toThrow(ValidationError);
    });

    test('estimate bodies retain the contact ID and omit create-only fields', () => {
        const payload = {
            signers: [{ id: 'contact', step: 1, verification_method: 'Email' }],
            message: 'ignored',
            expires_at: 'ignored',
            copy_receivers: ['ignored'],
        } as never;
        expect(buildAssignmentEstimatePayload(payload)).toEqual({
            method: 'virtual',
            signers: [{ id: 'contact', verification_method: 'Email', step: 1 }],
        });
        expect(buildAssignmentEstimatePayload({ signers: ['legacy-id'] } as never)).toEqual({
            method: 'virtual',
            signers: [{}],
        });
    });

    test('includes optional fields when provided', () => {
        const body = buildAssignmentPayload({
            signers: ['a'],
            message: 'hi',
            expires_at: '2027-12-31',
            copy_receivers: ['c'],
            reminder: 'weekly',
        });
        expect(body['message']).toBe('hi');
        expect(body['expires_at']).toBe('2027-12-31');
        // The API reads only `copy_receiver_ids`; `copy_receivers` would be dropped.
        expect(body['copy_receiver_ids']).toEqual(['c']);
        expect(body['reminder']).toBe('weekly');
        expect('copy_receivers' in body).toBe(false);
        expect(buildAssignmentPayload({ signers: ['a'], reminder: null })['reminder']).toBeNull();
        for (const reminder of ['', 'monthly', 1, false, {}, []]) {
            expect(() => buildAssignmentPayload({ signers: ['a'], reminder: reminder as never }))
                .toThrow(ValidationError);
        }
    });

    test('omits undefined optional fields', () => {
        const body = buildAssignmentPayload({ signers: ['a'] });
        expect('message' in body).toBe(false);
        expect('expires_at' in body).toBe(false);
        expect('reminder' in body).toBe(false);
    });

    test('throws on empty signers array', () => {
        expect(() => buildAssignmentPayload({ signers: [] })).toThrow(ValidationError);
    });

    test('throws on invalid signer reference', () => {
        expect(() => buildAssignmentPayload({ signers: [{} as never] })).toThrow(ValidationError);
    });
});

describe('AssignmentResource', () => {
    test('create posts to /documents/{id}/assignments with normalised body', async () => {
        let capturedUrl = '';
        let capturedBody: unknown;
        let logContext: Record<string, unknown> | undefined;
        const axiosMock = {
            post: async (url: string, body: unknown) => {
                capturedUrl = url;
                capturedBody = body;
                return { status: 200, data: { status: 200, data: { id: 'assignment-1' } } };
            },
        } as unknown as AxiosInstance;
        const logger = {
            debug: () => undefined,
            info: (_message: string, context?: Record<string, unknown>) => {
                logContext = context;
            },
            warn: () => undefined,
            error: () => undefined,
        };

        const resource = new AssignmentResource(axiosMock, 'acc', logger);
        const result = await resource.create('doc-1', { signers: ['s1', 's2'], copy_receivers: ['c1'] });

        expect(capturedUrl).toBe('/documents/doc-1/assignments');
        expect(capturedBody).toEqual({
            method: 'virtual',
            signers: [{ id: 's1' }, { id: 's2' }],
            copy_receiver_ids: ['c1'],
        });
        expect(result).toEqual({ id: 'assignment-1' } as never);
        expect(logContext).toEqual({ signerCount: 2 });
    });

    test('resendNotification requires all three IDs', async () => {
        const axiosMock = {
            put: async () => ({ status: 200, data: { status: 200, data: {} } }),
        } as unknown as AxiosInstance;
        const resource = new AssignmentResource(axiosMock, 'acc');
        await expect(resource.resendNotification('', 'a', 's')).rejects.toThrow(ValidationError);
        await expect(resource.resendNotification('d', '', 's')).rejects.toThrow(ValidationError);
        await expect(resource.resendNotification('d', 'a', '')).rejects.toThrow(ValidationError);
    });

    test('estimateCost accepts signer descriptors without ids', async () => {
        const { http, calls } = recordingHttp({ total_credits: 0.45 });
        const resource = new AssignmentResource(http, 'acc');
        await resource.estimateCost('doc/1', {
            signers: [{ verification_method: 'Whatsapp' }],
        });

        expect(calls).toEqual([{
            method: 'POST',
            url: '/documents/doc%2F1/assignments/estimate-cost',
            body: { method: 'virtual', signers: [{ verification_method: 'Whatsapp' }] },
            config: undefined,
        }]);
    });

    test('estimateCost sends signers alongside collect entries', async () => {
        let capturedBody: unknown;
        const axiosMock = {
            post: async (_url: string, body: unknown) => {
                capturedBody = body;
                return { status: 200, data: { status: 200, data: { total_credits: 0 } } };
            },
        } as unknown as AxiosInstance;
        const resource = new AssignmentResource(axiosMock, 'acc');

        await resource.estimateCost('doc-1', {
            method: 'collect',
            signers: [{ verification_method: 'Email' }],
            entries: [{ page_id: 'page-1', fields: [] }],
        });

        expect(capturedBody).toEqual({
            method: 'collect',
            signers: [{ verification_method: 'Email' }],
            entries: [{ page_id: 'page-1', fields: [] }],
        });

        // The API rejects a signer-less estimate in either mode.
        await expect(resource.estimateCost('doc-1', {
            method: 'collect',
            signers: [],
            entries: [{ page_id: 'page-1', fields: [] }],
        })).rejects.toThrow(/At least one signer/);
    });

    test('create sends a signer-less collect assignment as given', async () => {
        const posted: unknown[] = [];
        const resource = new AssignmentResource({
            post: async (url: string, body: unknown) => {
                posted.push([url, body]);
                return { status: 200, data: { status: 200, message: '', data: { id: 'asg-1' } } };
            },
        } as unknown as AxiosInstance, 'acc');
        const entries = [{ page_id: 'p1', fields: [{ signer_id: 's1', field_id: 'f1', display_settings: { left: 100, top: 100, width: 200, height: 60, fontSize: 12 } }] }];
        await resource.create('doc-1', { method: 'collect', entries });
        expect(posted).toEqual([['/documents/doc-1/assignments', { method: 'collect', entries }]]);
    });

    test('create and estimateCost refuse certificate collect requests before HTTP', async () => {
        let calls = 0;
        const resource = new AssignmentResource({
            post: async () => {
                calls++;
                return { status: 200 };
            },
        } as unknown as AxiosInstance, 'acc');
        const entries = [{ page_id: 'page-1', fields: [] }];
        const requests = [
            () => resource.create('doc-1', {
                method: 'collect',
                signers: [{ id: 'certificate-signer', verification_method: 'DigitalCertificate' }],
                entries,
            }),
            () => resource.estimateCost('doc-1', {
                method: 'collect',
                signers: [{ verification_method: 'DigitalCertificate' }],
                entries,
            }),
        ];

        for (const request of requests) {
            await expect(request()).rejects.toMatchObject({
                errors: { code: DIGITAL_CERTIFICATE_REQUIRES_VIRTUAL_METHOD },
            });
        }
        expect(calls).toBe(0);
    });

    test('estimateCost returns the full ICostEstimate shape', async () => {
        const estimate = {
            documents: 1,
            credits: 0,
            needs_extra_document: false,
            extra_document_cost: 0,
            total_credits: 0,
            breakdown: [],
            document_balance: 67,
            credit_balance: 0,
            has_sufficient_resources: true,
            blocking_reason: null,
            message: null,
        };
        const axiosMock = {
            post: async () => ({ status: 200, data: { status: 200, data: estimate } }),
        } as unknown as AxiosInstance;
        const resource = new AssignmentResource(axiosMock, 'acc');
        const result = await resource.estimateCost('doc-1', { signers: [{}] });
        expect(result).toEqual(estimate);
        expect(result.has_sufficient_resources).toBe(true);
        expect(result.blocking_reason).toBeNull();
    });

    test('estimateResendCost returns the IResendCostEstimate shape', async () => {
        const estimate = {
            total: 0,
            breakdown: [{ code: 'NotificationEmailResend', name: 'Email Notification Resend', cost: 0 }],
            credit_balance: 0,
            has_sufficient_credits: true,
        };
        const { http, calls } = recordingHttp(estimate);
        const resource = new AssignmentResource(http, 'acc');
        const result = await resource.estimateResendCost('doc/1', 'asg?1', 's#1');
        expect(calls).toEqual([{
            method: 'POST',
            url: '/documents/doc%2F1/assignments/asg%3F1/signers/s%231/estimate-resend-cost',
            body: undefined,
            config: undefined,
        }]);
        expect('total' in result).toBe(true);
        if (!('total' in result)) throw new Error('Expected the legacy resend-cost shape');
        expect(result.total).toBe(0);
        expect(result.breakdown[0]?.code).toBe('NotificationEmailResend');
    });

    test('create response exposes typed items, signers and array signing_urls', async () => {
        const liveShape = {
            resource: 'assignment',
            id: 'asg-1',
            document_id: 'doc-1',
            created_at: '2026-10-28T12:00:00Z',
            method: 'virtual',
            expires_at: null,
            signers: [
                {
                    id: 's1',
                    full_name: 'A',
                    email: 'a@example.com',
                    completed: false,
                    notification_history: [],
                    verification_method: 'Email',
                    notification_methods: ['Email'],
                    step: 1,
                    notified: true,
                },
            ],
            items: [{ id: 'i1', page: null, signer: { id: 's1', full_name: 'A', email: 'a@example.com' }, field: { id: 'f1', name: 'Virtual', type: 'virtual', is_active: true }, value: null }],
            signing_urls: [{ signer_id: 's1', url: 'https://app/sign/abc' }],
        };
        const axiosMock = {
            post: async () => ({ status: 200, data: { status: 200, data: liveShape } }),
        } as unknown as AxiosInstance;
        const resource = new AssignmentResource(axiosMock, 'acc');
        const asg = await resource.create('doc-1', { signers: ['s1'] });
        // typed access compiles + matches the live wire shape
        expect(asg.signers[0]?.step).toBe(1);
        expect(asg.signers[0]?.notified).toBe(true);
        expect(asg.items?.[0]?.field?.type).toBe('virtual');
        expect(asg.signing_urls?.[0]).toEqual({ signer_id: 's1', url: 'https://app/sign/abc' });
        expect(asg.document_id).toBe('doc-1');
        expect(asg.created_at).toBe('2026-10-28T12:00:00Z');
    });

    test('keeps future server-side signer channel values representable', () => {
        type Signer = import('../types').IAssignmentSigner;
        const verification: Signer['verification_method'] = 'FutureVerificationMethod';
        const notifications: Signer['notification_methods'] = ['FutureNotificationChannel'];

        expect(verification).toBe('FutureVerificationMethod');
        expect(notifications).toEqual(['FutureNotificationChannel']);
    });

    test('resetExpiration puts the reset-expiration path with a non-null date', async () => {
        let capturedUrl = '';
        let capturedBody: unknown;
        const axiosMock = {
            put: async (url: string, body: unknown) => {
                capturedUrl = url;
                capturedBody = body;
                return { status: 200, data: { status: 200, data: { id: 'asg-1' } } };
            },
        } as unknown as AxiosInstance;

        const resource = new AssignmentResource(axiosMock, 'acc');
        await resource.resetExpiration('doc-1', 'asg-1', '2027-12-31T23:59:59');

        expect(capturedUrl).toBe('/documents/doc-1/assignments/asg-1/reset-expiration');
        expect(capturedBody).toEqual({ expires_at: '2027-12-31T23:59:59' });
    });

    test('resetExpiration keeps expires_at: null in the body (does not strip null)', async () => {
        let capturedUrl = '';
        let capturedBody: unknown;
        const axiosMock = {
            put: async (url: string, body: unknown) => {
                capturedUrl = url;
                capturedBody = body;
                return { status: 200, data: { status: 200, data: { id: 'asg-1' } } };
            },
        } as unknown as AxiosInstance;

        const resource = new AssignmentResource(axiosMock, 'acc');
        await resource.resetExpiration('doc-1', 'asg-1', null);

        expect(capturedUrl).toBe('/documents/doc-1/assignments/asg-1/reset-expiration');
        // `null` is meaningful ("no expiration") and must survive as an explicit key.
        expect(capturedBody).toEqual({ expires_at: null });
        expect('expires_at' in (capturedBody as Record<string, unknown>)).toBe(true);
    });

    test('resetExpiration requires both the document and assignment IDs', async () => {
        const axiosMock = {
            put: async () => ({ status: 200, data: { status: 200, data: {} } }),
        } as unknown as AxiosInstance;
        const resource = new AssignmentResource(axiosMock, 'acc');
        await expect(resource.resetExpiration('', 'asg-1', null)).rejects.toThrow(ValidationError);
        await expect(resource.resetExpiration('doc-1', '', null)).rejects.toThrow(ValidationError);
        await expect(
            resource.resetExpiration('doc-1', 'asg-1', 'not-a-date'),
        ).rejects.toThrow(ValidationError);
    });

    test('listWhatsAppNotifications gets the whatsapp-notifications path', async () => {
        let capturedUrl = '';
        const axiosMock = {
            get: async (url: string) => {
                capturedUrl = url;
                return { status: 200, data: { status: 200, data: [] } };
            },
        } as unknown as AxiosInstance;

        const resource = new AssignmentResource(axiosMock, 'acc');
        const result = await resource.listWhatsAppNotifications('doc-1', 'asg-1');

        expect(capturedUrl).toBe('/documents/doc-1/assignments/asg-1/whatsapp-notifications');
        expect(result).toEqual([]);
    });

    test('listWhatsAppNotifications requires both the document and assignment IDs', async () => {
        const axiosMock = {
            get: async () => ({ status: 200, data: { status: 200, data: [] } }),
        } as unknown as AxiosInstance;
        const resource = new AssignmentResource(axiosMock, 'acc');
        await expect(resource.listWhatsAppNotifications('', 'asg-1')).rejects.toThrow(ValidationError);
        await expect(resource.listWhatsAppNotifications('doc-1', '')).rejects.toThrow(ValidationError);
    });
});

describe('AssignmentResource.list', () => {
    const okList = { status: 200, data: { status: 200, data: [] }, headers: {} };

    test('sends the account as an `accountId` query param (not account_id)', async () => {
        let url = '';
        let params: Record<string, unknown> = {};
        const ax = {
            get: async (u: string, cfg: { params: Record<string, unknown> }) => {
                url = u;
                params = cfg.params;
                return okList;
            },
        } as unknown as AxiosInstance;
        await new AssignmentResource(ax, 'acc').list(
            { 'per-page': 20, accountId: 'attacker-account' } as never,
        );
        expect(url).toBe('/assignments');
        // The API 400s on account_id / X-Account-Id; only camelCase accountId works.
        expect(params).toEqual({ accountId: 'acc', 'per-page': 20 });
        expect(params['account_id']).toBeUndefined();
        expect(params['accountId']).toBe('acc');
    });

    test('honours an explicit accountId override', async () => {
        let params: Record<string, unknown> = {};
        const ax = {
            get: async (_u: string, cfg: { params: Record<string, unknown> }) => {
                params = cfg.params;
                return okList;
            },
        } as unknown as AxiosInstance;
        await new AssignmentResource(ax, 'acc').list({}, 'other-acc');
        expect(params['accountId']).toBe('other-acc');
    });

    test('throws ValidationError when no account ID is available', async () => {
        const ax = { get: async () => okList } as unknown as AxiosInstance;
        await expect(new AssignmentResource(ax).list()).rejects.toThrow(ValidationError);
    });
});

describe('AssignmentResource.resendNotification', () => {
    test('PUTs the signer resend endpoint without a request body and unwraps the result', async () => {
        let capturedUrl = '';
        let argumentCount = 0;
        const response = { is_sent: true, document_id: 'doc-1', signer_id: 'signer-1' };
        const http = {
            put: async (...args: unknown[]) => {
                capturedUrl = args[0] as string;
                argumentCount = args.length;
                return { status: 200, data: { status: 200, data: response } };
            },
        } as unknown as AxiosInstance;

        const result = await new AssignmentResource(http, 'acc').resendNotification(
            'doc-1',
            'assignment-1',
            'signer-1',
        );

        expect(capturedUrl).toBe(
            '/documents/doc-1/assignments/assignment-1/signers/signer-1/resend',
        );
        expect(argumentCount).toBe(1);
        expect(result).toEqual(response);
    });

    test('encodes every caller-controlled ID as one path segment', async () => {
        let capturedUrl = '';
        const ax = {
            put: async (url: string) => {
                capturedUrl = url;
                return {
                    status: 200,
                    data: {
                        status: 200,
                        data: { is_sent: true, document_id: 'doc/1', signer_id: 'signer/1' },
                    },
                };
            },
        } as unknown as AxiosInstance;

        await new AssignmentResource(ax, 'acc').resendNotification(
            'doc/1',
            'assignment/1',
            'signer/1',
        );
        expect(capturedUrl).toBe(
            '/documents/doc%2F1/assignments/assignment%2F1/signers/signer%2F1/resend',
        );
    });
});

describe('Assignment Bypass, embedded signers and credit ceiling', () => {
    test('accepts the Bypass pairings and embedded Email, Whatsapp and Bypass signers', () => {
        const body = buildAssignmentPayload({
            method: 'virtual',
            max_total_credits: 0,
            signers: [
                { id: 's1', verification_method: 'Bypass', notification_methods: ['Bypass'], embedded: true },
                { id: 's2', verification_method: 'Bypass', notification_methods: ['Email'] },
                { id: 's3', verification_method: 'Whatsapp', notification_methods: ['Whatsapp'], embedded: true },
                { id: 's4', notification_methods: ['Bypass'], embedded: false },
                { id: 's5', verification_method: 'IdDocumentFaceMatchBasic', notification_methods: ['Bypass'] },
            ],
        });
        expect(body).toEqual({
            method: 'virtual',
            max_total_credits: 0,
            signers: [
                { id: 's1', verification_method: 'Bypass', notification_methods: ['Bypass'], embedded: true },
                { id: 's2', verification_method: 'Bypass', notification_methods: ['Email'] },
                { id: 's3', verification_method: 'Whatsapp', notification_methods: ['Whatsapp'], embedded: true },
                { id: 's4', notification_methods: ['Bypass'], embedded: false },
                { id: 's5', verification_method: 'IdDocumentFaceMatchBasic', notification_methods: ['Bypass'] },
            ],
        });
    });

    test('accepts the Bypass notification for a certificate signer, as the API does', () => {
        expect(buildAssignmentEstimatePayload({
            method: 'virtual',
            signers: [{ verification_method: 'DigitalCertificate', notification_methods: ['Bypass'] }],
        })).toEqual({
            method: 'virtual',
            signers: [{ verification_method: 'DigitalCertificate', notification_methods: ['Bypass'] }],
        });
    });

    test('rejects unpaired Bypass, non-boolean embedded, embedded certificate/identity signers and bad ceilings', () => {
        const invalid = [
            { signers: [{ id: 's', verification_method: 'Email', notification_methods: ['Bypass'] }] },
            { signers: [{ id: 's', embedded: 'true' }] },
            { signers: [{ id: 's', verification_method: 'DigitalCertificate', embedded: true }] },
            { signers: [{ id: 's', verification_method: 'IdDocumentFaceMatchBasic', embedded: true }] },
            { signers: ['s'], max_total_credits: -0.5 },
            { signers: ['s'], max_total_credits: Number.POSITIVE_INFINITY },
            { signers: ['s'], max_total_credits: '1' },
        ];
        for (const payload of invalid) {
            expect(() => buildAssignmentPayload({ method: 'virtual', ...payload } as never)).toThrow(ValidationError);
        }
    });

    test('create forwards the ceiling and embedded flag on the wire', async () => {
        const { http, calls } = recordingHttp({ id: 'asg-1' });
        await new AssignmentResource(http, 'acc').create('doc-1', {
            method: 'virtual',
            signers: [{ id: 's1', embedded: true }],
            max_total_credits: 3,
        });
        expect(calls).toEqual([{
            method: 'POST',
            url: '/documents/doc-1/assignments',
            body: { method: 'virtual', signers: [{ id: 's1', embedded: true }], max_total_credits: 3 },
            config: {},
        }]);
    });
});
