import { describe, test, expect, beforeEach } from 'bun:test';
import { DocumentResource } from './documents';
import { ApiError, ValidationError } from '../errors';
import axios, { type AxiosInstance } from 'axios';
import { recordingHttp } from '../testing/recording-http';

describe('document watchers', () => {
    test('reads and replaces watchers, including clearing and duplicate contacts', async () => {
        const contacts = [{ id: 's', full_name: 'Example Watcher', email: 'watcher@example.com' }];
        const { http, calls } = recordingHttp(contacts);
        const resource = new DocumentResource(http);
        expect(await resource.listWatchers('doc/1')).toEqual(contacts);
        for (const ids of [['s'], [], Array<string>(10).fill('s')]) {
            expect(await resource.setWatchers('doc/1', ids)).toEqual(contacts);
            expect(calls.at(-1)).toEqual({ method: 'PUT', url: '/documents/doc%2F1/watchers', body: { watcher_ids: ids }, config: undefined });
        }
        expect(calls[0]).toEqual({ method: 'GET', url: '/documents/doc%2F1/watchers', config: undefined });
    });

    test('rejects invalid contacts, IDs and oversized sets before dispatch', async () => {
        const { http, calls } = recordingHttp();
        const resource = new DocumentResource(http);
        const rejected = [null, {}, [''], [null], Array.from({ length: 11 }, (_, i) => String(i)), Array<string>(11).fill('s')];
        for (const ids of rejected) {
            await expect(resource.setWatchers('d', ids as never)).rejects.toBeInstanceOf(ValidationError);
        }
        await expect(resource.listWatchers('')).rejects.toBeInstanceOf(ValidationError);
        await expect(resource.setWatchers('..', [])).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });
});

describe('document cancellation', () => {
    test('cancel sends a bodyless PUT and returns the kept document', async () => {
        const cancelled = { id: 'doc/1', status: 'rejected_by_user' };
        const { http, calls } = recordingHttp(cancelled);
        const resource = new DocumentResource(http);
        expect(await resource.cancel('doc/1') as unknown).toEqual(cancelled);
        expect(calls).toEqual([{ method: 'PUT', url: '/documents/doc%2F1/cancel', body: undefined, config: undefined }]);
        for (const id of ['', ' ', '..']) {
            await expect(resource.cancel(id)).rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toHaveLength(1);
    });
});

describe('DocumentResource', () => {
    test('template deadlines allow Unix seconds or no expiration', async () => {
        const { http, calls } = recordingHttp({ id: 'doc' });
        const documents = new DocumentResource(http, 'acc');
        const signers = [{ role_id: 'role', id: 's' }];
        for (const expires_at of [1_893_456_000, null, '']) {
            await documents.createFromTemplate('tpl', signers, { expires_at });
            expect(calls.at(-1)).toMatchObject({
                method: 'POST', url: '/accounts/acc/templates/tpl/documents', body: { signers, expires_at },
            });
        }
    });

    let mockAxios: AxiosInstance;
    let docs: DocumentResource;

    beforeEach(() => {
        mockAxios = {
            get: async () => ({ status: 200, data: { status: 200, data: [] }, headers: {} }),
            post: async () => ({ status: 200, data: { status: 200, data: [] } }),
            put: async () => ({ status: 200, data: { status: 200, data: [] } }),
            delete: async () => ({ status: 200, data: { status: 200, data: { detached: true } } }),
        } as unknown as AxiosInstance;
        docs = new DocumentResource(mockAxios, 'acc');
    });

    test('list GETs the workspace documents endpoint with status/envelope/method/tags/sort filters', async () => {
        let url = '';
        let params: unknown;
        const ax = {
            ...mockAxios,
            get: async (u: string, cfg: { params: unknown }) => {
                url = u;
                params = cfg.params;
                return { status: 200, data: { status: 200, data: [] }, headers: {} };
            },
        } as unknown as AxiosInstance;
        await new DocumentResource(ax, 'acc').list({
            status: 'pending_signature',
            envelope_id: 'env-1',
            method: 'virtual',
            tags: 'a,b',
            sort: '-name',
        });
        expect(url).toBe('/accounts/acc/documents');
        expect(params).toEqual({
            status: 'pending_signature',
            envelope_id: 'env-1',
            method: 'virtual',
            tags: 'a,b',
            sort: '-name',
        });
    });

    test('listTags hits the account-scoped document tags endpoint', async () => {
        let url = '';
        const ax = {
            ...mockAxios,
            get: async (u: string) => {
                url = u;
                return { status: 200, data: { status: 200, data: [] }, headers: {} };
            },
        } as unknown as AxiosInstance;
        await new DocumentResource(ax, 'acc').listTags('doc1');
        expect(url).toBe('/accounts/acc/documents/doc1/tags');
    });

    test('replaceTags PUTs the tags array (empty allowed)', async () => {
        let url = '';
        let body: unknown;
        const ax = {
            ...mockAxios,
            put: async (u: string, b: unknown) => {
                url = u;
                body = b;
                return { status: 200, data: { status: 200, data: [] } };
            },
        } as unknown as AxiosInstance;
        await new DocumentResource(ax, 'acc').replaceTags('doc1', []);
        expect(url).toBe('/accounts/acc/documents/doc1/tags');
        expect(body).toEqual({ tags: [] });
    });

    test('addTags rejects an empty array', async () => {
        await expect(docs.addTags('doc1', [])).rejects.toThrow(ValidationError);
    });

    test('tag mutations reject blank or non-string IDs before requesting', async () => {
        let calls = 0;
        const ax = {
            post: async () => {
                calls++;
                return { status: 200 };
            },
            put: async () => {
                calls++;
                return { status: 200 };
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(ax, 'acc');

        await expect(resource.replaceTags('doc1', [''])).rejects.toBeInstanceOf(ValidationError);
        await expect(resource.addTags('doc1', [null as never])).rejects.toBeInstanceOf(
            ValidationError,
        );
        expect(calls).toBe(0);
    });

    test('detachTag DELETEs the document/tag pair', async () => {
        let url = '';
        const ax = {
            ...mockAxios,
            delete: async (u: string) => {
                url = u;
                return { status: 200, data: { status: 200, data: { detached: true } } };
            },
        } as unknown as AxiosInstance;
        const result = await new DocumentResource(ax, 'acc').detachTag('doc1', 'tag1');
        expect(url).toBe('/accounts/acc/documents/doc1/tags/tag1');
        expect(result).toEqual({ detached: true });
    });

    test('download validates the document id', async () => {
        await expect(docs.download('')).rejects.toThrow(ValidationError);
    });

    test('list items expose the live fields (artifacts, signing_url, assignment, …)', async () => {
        const item = {
            id: 'd1',
            name: 'doc.pdf',
            status: 'metadata_ready',
            account_id: 'acc',
            template_id: null,
            artifacts: { original: 'https://api/d1/download/original', thumbnail: 'https://api/d1/thumbnail' },
            signing_url: 'https://app/sign/d1',
            pages: [{ id: 'p1', number: 1, height: 417, width: 417, download_url: 'https://api/d1/pages/p1/download' }],
            assignment: null,
            decline_reason: null,
            declined_by: null,
            tags: [],
            created_at: '2026-06-05T19:52:27Z',
            updated_at: '2026-06-05T19:52:30Z',
            is_closed: false,
        };
        const ax = {
            ...mockAxios,
            get: async () => ({ status: 200, data: { status: 200, data: [item] }, headers: {} }),
        } as unknown as AxiosInstance;
        const { data } = await new DocumentResource(ax, 'acc').list();
        expect(data[0]?.artifacts?.original).toContain('/download/original');
        expect(data[0]?.signing_url).toBe('https://app/sign/d1');
        expect(data[0]?.assignment).toBeNull();
        expect(data[0]?.pages?.[0]?.download_url).toContain('/pages/');
    });

    test('upload tolerates an absent assignment and empty pages', async () => {
        const uploaded = {
            resource: 'document',
            id: 'd1',
            account_id: 'acc',
            template_id: null,
            name: 'doc.pdf',
            status: 'uploaded',
            artifacts: { original: 'https://api/d1/download/original' },
            signing_url: 'https://app/sign/d1',
            tags: [],
            pages: [],
            created_at: '2026-06-05T20:50:33Z',
            updated_at: '2026-06-05T20:50:34Z',
            is_closed: false,
            decline_reason: null,
            declined_by: null,
        };
        const posts: Array<{ url: string; body: unknown; config: unknown }> = [];
        const ax = {
            ...mockAxios,
            post: async (url: string, body: unknown, config: unknown) => {
                posts.push({ url, body, config });
                return { status: 200, data: { status: 200, data: uploaded } };
            },
        } as unknown as AxiosInstance;
        const doc = await new DocumentResource(ax, 'acc').upload({
            buffer: Buffer.from('%PDF-1.4 minimal'),
            fileName: 'doc.pdf',
        });
        expect(posts).toHaveLength(1);
        expect(posts[0]?.url).toBe('/accounts/acc/documents');
        expect(posts[0]?.config).toEqual({ headers: { 'Content-Type': 'multipart/form-data' } });
        expect(posts[0]?.body).toBeInstanceOf(FormData);
        const file = (posts[0]?.body as FormData).get('file') as File;
        expect([file.name, file.type]).toEqual(['doc.pdf', 'application/pdf']);
        expect(doc.id).toBe('d1');
        expect(doc.assignment).toBeUndefined();
        expect(doc.pages).toEqual([]);
    });

    test('upload keeps a Word file’s extension on the file part and its display name', async () => {
        const posts: unknown[] = [];
        const ax = {
            post: async (url: string, body: FormData) => {
                const file = body.get('file') as File;
                posts.push({ url, name: file.name, type: file.type });
                return { status: 200, data: { status: 200, data: { id: 'd1' } } };
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(ax, 'acc');
        const buffer = Buffer.from('504b030414', 'hex');
        await resource.upload({ buffer, fileName: 'proposal.docx' });
        await resource.upload({ buffer, fileName: 'proposal.docx' }, { name: 'Service agreement' });
        const type = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
        expect(posts).toEqual([
            { url: '/accounts/acc/documents', name: 'proposal.docx', type },
            { url: '/accounts/acc/documents', name: 'Service agreement.docx', type },
        ]);
    });

    test('upload files the document under a team through a multipart team_id field', async () => {
        const forms: FormData[] = [];
        const ax = {
            post: async (_url: string, body: FormData) => {
                forms.push(body);
                return { status: 200, data: { status: 200, data: { id: 'd1', team_id: 'team-1' } } };
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(ax, 'acc');
        const source = { buffer: Buffer.from('%PDF-1.4'), fileName: 'doc.pdf' };
        await resource.upload(source, { team_id: 'team-1' });
        await resource.upload(source);
        // `null` (an unfiled document's own team_id) means no team, like omission.
        await resource.upload(source, { team_id: null });
        expect(forms.map((form) => form.get('team_id'))).toEqual(['team-1', null, null]);
        await expect(resource.upload(source, { team_id: ' ' })).rejects.toBeInstanceOf(ValidationError);
        expect(forms).toHaveLength(3);
    });

    test('upload rejects unsupported or mismatched files before requesting', async () => {
        const { http, calls } = recordingHttp({ id: 'd1' });
        const resource = new DocumentResource(http, 'acc');
        const sources = [
            { buffer: Buffer.from('%PDF-1.4'), fileName: 'notes.txt' },
            { buffer: Buffer.from('%PDF-1.4'), fileName: 'proposal.docx' },
            { buffer: Buffer.from('d0cf11e0a1b11ae1', 'hex'), fileName: 'contract.pdf' },
            { buffer: Buffer.from('504b0304', 'hex'), fileName: 'legacy.doc' },
        ];
        for (const source of sources) {
            await expect(resource.upload(source)).rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toHaveLength(0);
    });
});

describe('DocumentResource.search', () => {
    const okList = { status: 200, data: { status: 200, data: [] }, headers: {} };

    test('requests the certification queue flag and preserves false', async () => {
        const { http, calls } = recordingHttp([{ id: 'doc', status: 'pending_signature', awaiting_certification: false }]);
        const result = await new DocumentResource(http, 'acc').search({ expand: 'awaiting_certification' });
        expect(result.data[0]?.awaiting_certification).toBe(false);
        expect(calls[0]?.config).toEqual({ params: { expand: 'awaiting_certification' } });
    });

    test('GETs the search endpoint and forwards params', async () => {
        let url = '';
        let params: unknown;
        const ax = {
            get: async (u: string, cfg: { params: unknown }) => {
                url = u;
                params = cfg.params;
                return okList;
            },
        } as unknown as AxiosInstance;
        await new DocumentResource(ax, 'acc').search({ search: 'nda', status: 'pending_signature', 'per-page': 20 });
        expect(url).toBe('/accounts/acc/documents/search');
        expect(params).toEqual({ search: 'nda', status: 'pending_signature', 'per-page': 20 });
    });

    test('drops undefined params rather than sending them', async () => {
        let params: unknown;
        const ax = {
            get: async (_u: string, cfg: { params: unknown }) => {
                params = cfg.params;
                return okList;
            },
        } as unknown as AxiosInstance;
        // Deliberately exercise JavaScript callers that pass an explicit
        // `undefined`, even though exact optional property types tell TS callers
        // to omit the property instead.
        const dirtyParams = { search: undefined, page: 2 } as unknown as Parameters<
            DocumentResource['search']
        >[0];
        await new DocumentResource(ax, 'acc').search(dirtyParams);
        expect(params).toEqual({ page: 2 });
    });

    test('honours an explicit accountId override', async () => {
        let url = '';
        const ax = {
            get: async (u: string) => {
                url = u;
                return okList;
            },
        } as unknown as AxiosInstance;
        await new DocumentResource(ax, 'acc').search({}, 'other-acc');
        expect(url).toBe('/accounts/other-acc/documents/search');
    });

    test('throws ValidationError when no account ID is available', async () => {
        const ax = { get: async () => okList } as unknown as AxiosInstance;
        await expect(new DocumentResource(ax).search()).rejects.toThrow(ValidationError);
    });
});

describe('DocumentResource.rename', () => {
    test('PATCHes /documents/{id} with the new name', async () => {
        let url = '';
        let body: unknown;
        const ax = {
            patch: async (u: string, b: unknown) => {
                url = u;
                body = b;
                return { status: 200, data: { status: 200, data: { id: 'doc-1', name: 'New.pdf' } } };
            },
        } as unknown as AxiosInstance;
        const result = await new DocumentResource(ax, 'acc').rename('doc-1', 'New.pdf');
        expect(url).toBe('/documents/doc-1');
        expect(body).toEqual({ name: 'New.pdf' });
        expect(result.name).toBe('New.pdf');
    });

    test('validates documentId and name before any request', async () => {
        let called = false;
        const ax = {
            patch: async () => {
                called = true;
                return { status: 200, data: { status: 200, data: {} } };
            },
        } as unknown as AxiosInstance;
        const docs = new DocumentResource(ax, 'acc');
        await expect(docs.rename('', 'New.pdf')).rejects.toThrow(ValidationError);
        await expect(docs.rename('doc-1', '')).rejects.toThrow(ValidationError);
        await expect(docs.rename('doc-1', 'a'.repeat(256))).rejects.toThrow(ValidationError);
        expect(called).toBe(false);
    });
});

describe('DocumentResource.waitUntilReady error handling', () => {
    test('returns a processed document without waiting for its certification', async () => {
        for (const status of ['pending_identity_review', 'certificating']) {
            const http = { get: async () => envelope({ id: 'doc-1', status }) } as unknown as AxiosInstance;
            const result = await new DocumentResource(http).waitUntilReady('doc-1', { maxWaitMs: 500, pollIntervalMs: 1 });
            expect(result.status).toBe(status);
        }
    });
    const envelope = (data: unknown) => ({ status: 200, data: { status: 200, data }, headers: {} });

    test('surfaces a 4xx immediately instead of masking it as a timeout', async () => {
        // Regression: a bad API key used to be swallowed by the poll loop, so the
        // caller waited the full maxWaitMs and then got "Timeout waiting for
        // document to be ready" — hiding the real cause.
        let calls = 0;
        const ax = {
            get: async () => {
                calls++;
                throw new ApiError('Credenciais inválidas.', 401, null);
            },
        } as unknown as AxiosInstance;

        const started = Date.now();
        await expect(
            new DocumentResource(ax, 'acc').waitUntilReady('doc-1', { maxWaitMs: 5_000, pollIntervalMs: 50 }),
        ).rejects.toThrow(ApiError);
        // Bailed on the first attempt rather than polling to exhaustion.
        expect(calls).toBe(1);
        expect(Date.now() - started).toBeLessThan(1_000);
    });

    test('keeps polling through a transient 5xx and still succeeds', async () => {
        let calls = 0;
        const ax = {
            get: async () => {
                calls++;
                if (calls === 1) throw new ApiError('Server blew up', 500, null);
                return envelope({ id: 'doc-1', status: 'metadata_ready' });
            },
        } as unknown as AxiosInstance;
        const result = await new DocumentResource(ax, 'acc').waitUntilReady('doc-1', {
            maxWaitMs: 5_000,
            pollIntervalMs: 10,
        });
        expect(result.status).toBe('metadata_ready');
        expect(calls).toBe(2);
    });

    test('keeps polling through a 429 rather than bailing', async () => {
        let calls = 0;
        const ax = {
            get: async () => {
                calls++;
                if (calls === 1) throw new ApiError('Too many requests', 429, null);
                return envelope({ id: 'doc-1', status: 'metadata_ready' });
            },
        } as unknown as AxiosInstance;
        await new DocumentResource(ax, 'acc').waitUntilReady('doc-1', { maxWaitMs: 5_000, pollIntervalMs: 10 });
        expect(calls).toBe(2);
    });

    test('waits as long as a 429 asks, and surfaces it when that passes the deadline', async () => {
        let calls = 0;
        const limited = (retryAfter: number) => Object.assign(new ApiError('Too many requests', 429), { rateLimit: { retryAfter } });
        const poll = (retryAfter: number, maxWaitMs: number) => new DocumentResource({
            get: async () => {
                if (++calls === 1) throw limited(retryAfter);
                return envelope({ id: 'doc-1', status: 'metadata_ready' });
            },
        } as unknown as AxiosInstance, 'acc').waitUntilReady('doc-1', { maxWaitMs, pollIntervalMs: 1 });

        const start = Date.now();
        await poll(1, 5_000);
        expect(Date.now() - start).toBeGreaterThanOrEqual(990);
        calls = 0;
        await expect(poll(45, 5_000)).rejects.toMatchObject({ statusCode: 429 });
        expect(calls).toBe(1);
    });

    test('still throws ValidationError on a terminal failure status', async () => {
        // 'failed' is a REAL terminal status in FAILED_STATUSES, so this exercises
        // the terminal branch (immediate throw) — not the timeout fallback that a
        // non-existent status like 'metadata_failed' would have hit.
        const ax = {
            get: async () => envelope({ id: 'doc-1', status: 'failed' }),
        } as unknown as AxiosInstance;
        await expect(
            new DocumentResource(ax, 'acc').waitUntilReady('doc-1', { maxWaitMs: 500, pollIntervalMs: 10 }),
        ).rejects.toThrow(/Document processing failed with status: failed/);
    });
});

describe('DocumentResource.getSigningProgress', () => {
    const detailsFor = (data: unknown) =>
        ({
            get: async () => ({ status: 200, data: { status: 200, data }, headers: {} }),
        }) as unknown as AxiosInstance;

    test('1 of 3 signed → 33.33%', async () => {
        const ax = detailsFor({
            id: 'doc-1',
            status: 'pending_signature',
            assignment: { summary: { signer_count: 3, completed_count: 1 } },
        });
        const progress = await new DocumentResource(ax, 'acc').getSigningProgress('doc-1');
        expect(progress).toEqual({ signed: 1, total: 3, pending: 2, percentage: 33.33 });
    });

    test('no assignment → all zeros (total 0)', async () => {
        const ax = detailsFor({ id: 'doc-1', status: 'metadata_ready', assignment: null });
        const progress = await new DocumentResource(ax, 'acc').getSigningProgress('doc-1');
        expect(progress).toEqual({ signed: 0, total: 0, pending: 0, percentage: 0 });
    });

    test('falls back to signers.length when the summary is absent', async () => {
        const ax = detailsFor({
            id: 'doc-1',
            status: 'pending_signature',
            assignment: { signers: [{ id: 's1' }, { id: 's2' }] },
        });
        const progress = await new DocumentResource(ax, 'acc').getSigningProgress('doc-1');
        expect(progress).toEqual({ signed: 0, total: 2, pending: 2, percentage: 0 });
    });
});

describe('DocumentResource.isFullySigned', () => {
    const detailsFor = (data: unknown) =>
        ({
            get: async () => ({ status: 200, data: { status: 200, data }, headers: {} }),
        }) as unknown as AxiosInstance;

    test('status certificated short-circuits to true', async () => {
        const ax = detailsFor({ id: 'doc-1', status: 'certificated', assignment: null });
        expect(await new DocumentResource(ax, 'acc').isFullySigned('doc-1')).toBe(true);
    });

    test('true when every signer completed (signer_count === completed_count > 0)', async () => {
        const ax = detailsFor({
            id: 'doc-1',
            status: 'pending_signature',
            assignment: { summary: { signer_count: 2, completed_count: 2 } },
        });
        expect(await new DocumentResource(ax, 'acc').isFullySigned('doc-1')).toBe(true);
    });

    test('false when the counts disagree', async () => {
        const ax = detailsFor({
            id: 'doc-1',
            status: 'pending_signature',
            assignment: { summary: { signer_count: 2, completed_count: 1 } },
        });
        expect(await new DocumentResource(ax, 'acc').isFullySigned('doc-1')).toBe(false);
    });

    test('false when there is no summary', async () => {
        const ax = detailsFor({ id: 'doc-1', status: 'pending_signature', assignment: null });
        expect(await new DocumentResource(ax, 'acc').isFullySigned('doc-1')).toBe(false);
    });
});

describe('DocumentResource.createFromTemplate', () => {
    test('sends certificate creation and estimation for server-side template validation', async () => {
        const calls: unknown[] = [];
        const resource = new DocumentResource({
            post: async (url: string, body: unknown) => {
                calls.push({ url, body });
                return { status: 200, data: { status: 200, data: {} } };
            },
        } as unknown as AxiosInstance, 'acc');
        const descriptor = {
            role_id: 'signature-role', sign_as: 'Witness' as const,
            verification_method: 'DigitalCertificate' as const,
            notification_methods: ['Email'] as ['Email'],
        };

        await resource.createFromTemplate('t', [{ id: 's', ...descriptor }]);
        await resource.estimateCostFromTemplate('t', [descriptor]);

        expect(calls).toEqual([
            {
                url: '/accounts/acc/templates/t/documents',
                body: { signers: [{ id: 's', ...descriptor }] },
            },
            {
                url: '/accounts/acc/templates/t/documents/estimate-cost',
                body: { signers: [descriptor] },
            },
        ]);
    });
    test('uses identity verification for template creation and estimation with either channel', async () => {
        const calls: unknown[] = [];
        const http = { post: async (url: string, body: unknown) => {
            calls.push({ url, body });
            return { status: 200, data: { status: 200, data: { id: 'doc-1' } } };
        } } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');
        for (const channel of ['Email', 'Whatsapp'] as const) {
            const descriptor = { role_id: 'r', verification_method: 'IdDocumentFaceMatchBasic' as const, notification_methods: [channel] };
            await resource.createFromTemplate('t', [{ id: 's', ...descriptor }]);
            await resource.estimateCostFromTemplate('t', [descriptor]);
            expect(calls.splice(0)).toEqual([
                { url: '/accounts/acc/templates/t/documents', body: { signers: [{ id: 's', ...descriptor }] } },
                { url: '/accounts/acc/templates/t/documents/estimate-cost', body: { signers: [descriptor] } },
            ]);
        }
    });
    test('POSTs the template documents endpoint with { signers, ...options }', async () => {
        let url = '';
        let body: unknown;
        const ax = {
            post: async (u: string, b: unknown) => {
                url = u;
                body = b;
                return { status: 200, data: { status: 200, data: { id: 'doc-1' } } };
            },
        } as unknown as AxiosInstance;
        const signers = [
            {
                role_id: 'role1',
                id: 'signer1',
                verification_method: 'Email' as const,
                internal_secret: 'do-not-send',
            },
        ];
        await new DocumentResource(ax, 'acc').createFromTemplate(
            'tmpl1',
            signers,
            {
                name: 'My Contract',
                message: 'Please sign',
                expires_at: '2027-12-31',
                editor_fields: [
                    { field_id: 'field-1', value: 'Approved', internal_secret: 'do-not-send' },
                ],
                tags: ['agreements'],
                team_id: 'team-1',
                signers: [{ role_id: 'attacker', id: 'attacker' }],
                internal_secret: 'do-not-send',
            } as never,
        );
        expect(url).toBe('/accounts/acc/templates/tmpl1/documents');
        expect(body).toEqual({
            signers: [
                {
                    role_id: 'role1',
                    id: 'signer1',
                    verification_method: 'Email',
                },
            ],
            name: 'My Contract',
            message: 'Please sign',
            expires_at: '2027-12-31',
            editor_fields: [{ field_id: 'field-1', value: 'Approved' }],
            tags: ['agreements'],
            team_id: 'team-1',
        });
    });

    test('creates or reuses a template signer by email and projects only published fields', async () => {
        let body: unknown;
        const ax = {
            post: async (_url: string, value: unknown) => {
                body = value;
                return { status: 200, data: { status: 200, data: { id: 'doc-1' } } };
            },
        } as unknown as AxiosInstance;

        await new DocumentResource(ax, 'acc').createFromTemplate('tmpl1', [{
            role_id: 'role1',
            email: 'signer@example.com',
            name: 'Example Signer',
            whatsapp_phone_number: '+15555550100',
            internal_secret: 'do-not-send',
        } as never]);

        expect(body).toEqual({
            signers: [{
                role_id: 'role1',
                email: 'signer@example.com',
                name: 'Example Signer',
                whatsapp_phone_number: '+15555550100',
            }],
        });
    });

    test('uses signer id when both id and email are supplied', async () => {
        let body: unknown;
        const ax = {
            post: async (_url: string, value: unknown) => {
                body = value;
                return { status: 200, data: { status: 200, data: { id: 'doc-1' } } };
            },
        } as unknown as AxiosInstance;

        await new DocumentResource(ax, 'acc').createFromTemplate('tmpl1', [{
            role_id: 'role1',
            id: 'signer1',
            email: 'ignored',
            name: '',
            whatsapp_phone_number: 'ignored',
        }]);

        expect(body).toEqual({ signers: [{ role_id: 'role1', id: 'signer1' }] });
    });

    test('validates the template id before any request', async () => {
        let called = false;
        const ax = {
            post: async () => {
                called = true;
                return { status: 200, data: { status: 200, data: { id: 'doc-1' } } };
            },
        } as unknown as AxiosInstance;
        await expect(new DocumentResource(ax, 'acc').createFromTemplate('', [])).rejects.toThrow(
            ValidationError,
        );
        expect(called).toBe(false);
    });

    test('rejects malformed template signers before requesting', async () => {
        const resource = new DocumentResource({} as AxiosInstance, 'acc');
        const invalid = [
            [],
            new Array(1),
            [null],
            [{ role_id: '', id: 'signer1' }],
            [{ role_id: 'role1', id: '' }],
            [{ role_id: 'role1' }],
            [{ role_id: 'role1', email: 'invalid' }],
            [{ role_id: 'role1', email: 'signer@example.com' }],
            [{ role_id: 'role1', email: 'signer@example.com', name: '' }],
            [{ role_id: 'role1', email: 'signer@example.com', name: '  ' }],
            [{ role_id: 'role1', email: 'signer@example.com', name: 'Example Signer', whatsapp_phone_number: '555' }],
        ];
        for (const signers of invalid) {
            await expect(
                resource.createFromTemplate('tmpl1', signers as never),
            ).rejects.toBeInstanceOf(ValidationError);
        }
    });

    test('rejects invalid template signer channels before requesting', async () => {
        let called = false;
        const ax = {
            post: async () => {
                called = true;
                return { status: 200 };
            },
        } as unknown as AxiosInstance;
        await expect(
            new DocumentResource(ax, 'acc').createFromTemplate('tmpl1', [
                { role_id: 'role1', id: 'signer1', verification_method: 'SMS' as never },
            ]),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(called).toBe(false);
    });

    test('rejects invalid template notification and signing-order collections', async () => {
        const resource = new DocumentResource({} as AxiosInstance, 'acc');
        const invalid = [
            [
                {
                    role_id: 'role1',
                    id: 'signer1',
                    notification_methods: ['Email', 'Whatsapp'],
                },
            ],
            [{ role_id: 'role1', id: 'signer1', step: 0 }],
            [{ role_id: 'role1', id: 'signer1', sign_as: 'party' }],
        ];

        for (const signers of invalid) {
            await expect(
                resource.createFromTemplate('tmpl1', signers as never),
            ).rejects.toBeInstanceOf(ValidationError);
        }
        await expect(
            resource.createFromTemplate(
                'tmpl1',
                [{ role_id: 'role1', id: 'signer1' }],
                { expires_at: 'not-a-date' },
            ),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.createFromTemplate(
                'tmpl1',
                [{ role_id: 'role1', id: 'signer1' }],
                { editor_fields: [null] } as never,
            ),
        ).rejects.toBeInstanceOf(ValidationError);
        for (const editor_fields of [
            null,
            [{}],
            [{ field_id: 'field-1', value: {} }],
        ]) {
            await expect(
                resource.createFromTemplate(
                    'tmpl1',
                    [{ role_id: 'role1', id: 'signer1' }],
                    { editor_fields } as never,
                ),
            ).rejects.toBeInstanceOf(ValidationError);
        }
        for (const options of [{ tags: [''] }, { team_id: '' }, { team_id: 7 as never }]) {
            await expect(
                resource.createFromTemplate('tmpl1', [{ role_id: 'role1', id: 'signer1' }], options),
            ).rejects.toBeInstanceOf(ValidationError);
        }
        await expect(
            resource.createFromTemplate(
                'tmpl1',
                [{ role_id: 'role1', id: 'signer1' }],
                { name: 42 } as never,
            ),
        ).rejects.toBeInstanceOf(ValidationError);
        await expect(
            resource.createFromTemplate(
                'tmpl1',
                [{ role_id: 'role1', id: 'signer1' }],
                { message: {} } as never,
            ),
        ).rejects.toBeInstanceOf(ValidationError);
    });
});

describe('DocumentResource.estimateCostFromTemplate', () => {
    test('POSTs the estimate-cost endpoint with a body of exactly { signers }', async () => {
        let url = '';
        let body: unknown;
        const ax = {
            post: async (u: string, b: unknown) => {
                url = u;
                body = b;
                return { status: 200, data: { status: 200, data: { total_credits: 1 } } };
            },
        } as unknown as AxiosInstance;
        const signers = [
            { role_id: 'role1', verification_method: 'Email' as const },
        ];
        await new DocumentResource(ax, 'acc').estimateCostFromTemplate('tmpl1', signers);
        expect(url).toBe('/accounts/acc/templates/tmpl1/documents/estimate-cost');
        expect(body).toEqual({ signers });
    });

    test('strips signer identity and forwards the signing step in cost descriptors', async () => {
        let body: unknown;
        const ax = {
            post: async (_url: string, value: unknown) => {
                body = value;
                return { status: 200, data: { status: 200, data: { total_credits: 0 } } };
            },
        } as unknown as AxiosInstance;
        await new DocumentResource(ax, 'acc').estimateCostFromTemplate(
            'tmpl1',
            [{ role_id: 'role1', id: 'ignored', embedded: true, step: 2 } as never],
            undefined,
            { hide_signers: true, hide_signer_count: true },
        );
        expect(body).toEqual({ signers: [{ role_id: 'role1', embedded: true, step: 2 }], hide_signers: true, hide_signer_count: true });
        await expect(new DocumentResource(ax, 'acc').estimateCostFromTemplate(
            'tmpl1',
            [{ role_id: 'role1', step: 0 }],
        )).rejects.toThrow('step must be a positive safe integer');
    });

    test('requires at least one valid template role for cost estimation', async () => {
        const resource = new DocumentResource({} as AxiosInstance, 'acc');
        await expect(resource.estimateCostFromTemplate('tmpl1', [{ role_id: 'r', sign_as: 'party' as never }]))
            .rejects.toBeInstanceOf(ValidationError);
        await expect(resource.estimateCostFromTemplate('tmpl1', [])).rejects.toThrow(
            ValidationError,
        );
        await expect(
            resource.estimateCostFromTemplate('tmpl1', [{ role_id: '' }]),
        ).rejects.toThrow(ValidationError);
        await expect(
            resource.estimateCostFromTemplate('tmpl1', [null] as never),
        ).rejects.toThrow(ValidationError);
    });
});

describe('DocumentResource public request contracts', () => {
    const envelope = (data: unknown) => ({
        status: 200,
        data: { status: 200, data },
        headers: {},
    });

    test('details and its get alias fetch and unwrap the same document endpoint', async () => {
        const urls: string[] = [];
        const document = {
            id: 'doc-1',
            account_id: 'acc',
            name: 'Agreement.pdf',
            status: 'metadata_ready',
            verification_code: null,
            verification_url: null,
            has_contract: true,
            assignment: null,
            pages: [],
            created_at: '2026-08-06T12:00:00Z',
            updated_at: '2026-08-06T12:00:00Z',
            is_closed: false,
        };
        const http = {
            get: async (url: string) => {
                urls.push(url);
                return envelope(document);
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');

        const details = await resource.details('doc-1');
        expect(details).toEqual(document as never);
        expect(details.has_contract).toBe(true);
        expect(details.verification_code).toBeNull();
        expect(details.verification_url).toBeNull();
        expect(await resource.get('doc-1')).toEqual(document as never);
        expect(urls).toEqual(['/documents/doc-1', '/documents/doc-1']);
    });

    test('download, thumbnail, and downloadPage request binary response bodies', async () => {
        const calls: Array<{ url: string; config: unknown }> = [];
        const bytes = Uint8Array.from([37, 80, 68, 70]).buffer;
        const http = {
            get: async (url: string, config: unknown) => {
                calls.push({ url, config });
                return { status: 200, data: bytes };
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');

        expect(await resource.download('doc-1')).toEqual(Buffer.from(bytes));
        expect(await resource.download('doc-1', 'pades')).toEqual(Buffer.from(bytes));
        expect(await resource.thumbnail('doc-1')).toEqual(Buffer.from(bytes));
        expect(await resource.downloadPage('doc-1', 'page-1')).toEqual(Buffer.from(bytes));
        expect(calls).toEqual([
            {
                url: '/documents/doc-1/download/certificated',
                config: { responseType: 'arraybuffer' },
            },
            {
                url: '/documents/doc-1/download/pades',
                config: { responseType: 'arraybuffer' },
            },
            {
                url: '/documents/doc-1/thumbnail',
                config: { responseType: 'arraybuffer' },
            },
            {
                url: '/documents/doc-1/pages/page-1/download',
                config: { responseType: 'arraybuffer' },
            },
        ]);
    });

    test('download rejects an unsupported artifact before requesting', async () => {
        let calls = 0;
        const http = {
            get: async () => {
                calls++;
                return { status: 200, data: new ArrayBuffer(0) };
            },
        } as unknown as AxiosInstance;

        await expect(
            new DocumentResource(http, 'acc').download('doc-1', 'unsupported' as never),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toBe(0);
    });

    test('activities requests older pages and normalises pagination parameters', async () => {
        const calls: Array<{ url: string; config: unknown }> = [];
        const activity = {
            id: 1,
            event: 'document_uploaded',
            message: 'Documento criado.',
            payload: [],
            origin: null,
            created_at: '2026-07-19T14:56:55Z',
        };
        const http = {
            get: async (url: string, config?: { params: Record<string, unknown> }) => {
                calls.push({ url, config });
                return envelope(config?.params['page'] === 2 ? [activity] : []);
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');

        for (const params of [
            { page: 2, 'per-page': 100, sort: 'id' },
            { page: 2, per_page: 100, sort: 'id' },
            { page: 2, per_page: 10, 'per-page': 100, sort: 'id' },
        ]) {
            expect(await resource.activities('doc/1', params)).toEqual([activity]);
        }
        expect(calls).toEqual(Array.from({ length: 3 }, () => ({
            url: '/documents/doc%2F1/activities',
            config: { params: { page: 2, 'per-page': 100, sort: 'id' } },
        })));
        expect(await resource.activities('doc/1', { page: 3, sort: '-id' })).toEqual([]);
        expect(calls[3]).toEqual({
            url: '/documents/doc%2F1/activities',
            config: { params: { page: 3, sort: '-id' } },
        });
    });

    test('listActivities exposes pagination headers and forwards page parameters', async () => {
        let request: unknown;
        const activity = {
            id: 1,
            event: 'document_uploaded',
            message: 'Documento criado.',
            payload: [],
            origin: null,
            created_at: '2026-07-19T14:56:55Z',
        };
        const http = {
            get: async (url: string, config: unknown) => {
                request = { url, config };
                return {
                    ...envelope([activity]),
                    headers: {
                        'X-Pagination-Current-Page': '2',
                        'X-Pagination-Per-Page': '20',
                        'X-Pagination-Total-Count': '21',
                        'X-Pagination-Page-Count': '2',
                    },
                };
            },
        } as unknown as AxiosInstance;
        const result = await new DocumentResource(http, 'acc').listActivities('doc/1', {
            page: 2, per_page: 20, sort: '-id',
        });
        expect(result).toEqual({
            data: [activity],
            meta: { current_page: 2, per_page: 20, total: 21, last_page: 2 },
        });
        expect(request).toEqual({
            url: '/documents/doc%2F1/activities',
            config: { params: { page: 2, 'per-page': 20, sort: '-id' } },
        });
    });

    test('listActivities supports unpaged and absent activity bodies without inventing metadata', async () => {
        for (const body of [[], null, undefined]) {
            const http = {
                get: async () => envelope(body),
            } as unknown as AxiosInstance;
            expect(await new DocumentResource(http, 'acc').listActivities('doc-1')).toEqual({ data: [] });
        }
    });

    test('activities rejects missing IDs and invalid parameter bags before requesting', async () => {
        let calls = 0;
        const http = {
            get: async () => {
                calls++;
                return envelope([]);
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');
        const requests = [
            () => resource.activities(''),
            () => resource.activities('  '),
            () => resource.activities('..'),
            () => resource.activities('doc-1', null as never),
            () => resource.activities('doc-1', [] as never),
            () => resource.activities('doc-1', 'page=2' as never),
        ];
        for (const request of requests) {
            await expect(request()).rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toBe(0);
    });

    test('activities unwraps entries and normalises null to an empty array', async () => {
        const urls: string[] = [];
        let requestCount = 0;
        const activity = {
            id: 1,
            event: 'document_uploaded',
            message: 'Uploaded',
            origin: null,
            created_at: '2026-08-06T12:00:00Z',
        };
        const http = {
            get: async (url: string) => {
                urls.push(url);
                requestCount++;
                return envelope(requestCount === 1 ? [activity] : null);
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');

        expect(await resource.activities('doc-1')).toEqual([activity]);
        expect(await resource.activities('doc-1')).toEqual([]);
        expect(urls).toEqual(['/documents/doc-1/activities', '/documents/doc-1/activities']);
    });

    test('delete calls the document endpoint and resolves void', async () => {
        let url = '';
        const http = {
            delete: async (requestUrl: string) => {
                url = requestUrl;
                return { status: 204 };
            },
        } as unknown as AxiosInstance;

        const result: void = await new DocumentResource(http, 'acc').delete('doc-1');
        expect(url).toBe('/documents/doc-1');
        expect(result).toBeUndefined();
    });

    test('guarded deletion only sends the explicit unassigned_only flag', async () => {
        const { http, calls } = recordingHttp([]);
        const resource = new DocumentResource(http);
        for (const options of [null, { unassigned_only: 'true' }, { unassigned_only: 1 }]) {
            await expect(resource.delete('doc', options as never)).rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toHaveLength(0);
        await resource.delete('doc/1', { unassigned_only: true });
        await resource.delete('doc', { unassigned_only: false });
        await resource.delete('doc');
        expect(calls).toEqual([
            { method: 'DELETE', url: '/documents/doc%2F1', config: { params: { unassigned_only: true } } },
            { method: 'DELETE', url: '/documents/doc', config: { params: { unassigned_only: false } } },
            { method: 'DELETE', url: '/documents/doc', config: undefined },
        ]);
    });

    test('addTags posts a non-empty tag-name array and returns the attached tags', async () => {
        let request: { url: string; body: unknown } | undefined;
        const tags = [{ id: 'tag-1', name: 'Urgent' }];
        const http = {
            post: async (url: string, body: unknown) => {
                request = { url, body };
                return envelope(tags);
            },
        } as unknown as AxiosInstance;

        const result = await new DocumentResource(http, 'acc').addTags('doc-1', ['Urgent']);
        expect(request).toEqual({
            url: '/accounts/acc/documents/doc-1/tags',
            body: { tags: ['Urgent'] },
        });
        expect(result).toEqual(tags as never);
    });

    test('verify/getPublic use public transport while statuses uses its authenticated route', async () => {
        const urls: string[] = [];
        const http = {
            get: async (url: string) => {
                urls.push(url);
                if (url.endsWith('/verify')) {
                    return envelope({
                        hash: 'hash-1',
                        agreement_code: 'AGREEMENT-1',
                        is_valid: true,
                        verified_at: 'now',
                        erased_at: '2027-02-07T05:00:00Z',
                        message: '',
                    });
                }
                if (url === '/documents/statuses') {
                    return envelope([{ code: 'metadata_ready', deletable: true }]);
                }
                return envelope({
                    resource: 'document',
                    id: 'doc-1',
                    name: 'Agreement.pdf',
                    page_count: '1',
                    created_by: 'SDK Test',
                });
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');

        const verification = await resource.verify('hash-1');
        expect(verification.is_valid).toBe(true);
        expect(verification.erased_at).toBe('2027-02-07T05:00:00Z');
        expect(verification.agreement_code).toBe('AGREEMENT-1');
        expect(await resource.statuses()).toEqual([{ code: 'metadata_ready', deletable: true }]);
        expect((await resource.getPublic('doc-1')).page_count).toBe('1');
        expect(urls).toEqual([
            '/documents/hash-1/verify',
            '/documents/statuses',
            '/public/documents/doc-1',
        ]);
    });

    test('sendToken sends the documented { channel, recipient } body and returns data', async () => {
        const calls: Array<{ url: string; body: unknown }> = [];
        const data = {
            document: {
                resource: 'document',
                id: 'doc-1',
                name: 'Contract.pdf',
                page_count: '3',
                created_by: 'Jane Doe',
            },
            channel: 'email',
            recipient: 'signer@example.com',
        };
        const http = {
            put: async (url: string, body: unknown) => {
                calls.push({ url, body });
                return { status: 200, data: { status: 200, message: '', data } };
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');

        expect(await resource.sendToken('doc-1', 'signer@example.com')).toEqual(data);
        const expected = {
            url: '/public/documents/doc-1/send-token',
            body: { channel: 'email', recipient: 'signer@example.com' },
        };
        expect(calls).toEqual([expected]);
    });

    test('sendToken rejects a malformed recipient before requesting', async () => {
        let calls = 0;
        const http = {
            put: async () => {
                calls++;
                return { status: 200, data: { status: 200, message: '' } };
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');

        const requests = [
            () => resource.sendToken('doc-1', 42 as never),
            () => resource.sendToken('doc-1', 'not-an-email'),
            () => resource.sendToken('doc-1', '+5511999998888'),
            () => resource.sendToken(' ', 'signer@example.com'),
        ];
        for (const request of requests) {
            await expect(request()).rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toBe(0);
    });

    test('waitUntilReady reports an immediate timeout when its wait budget is zero', async () => {
        let called = false;
        const http = {
            get: async () => {
                called = true;
                return envelope({ status: 'metadata_processing' });
            },
        } as unknown as AxiosInstance;

        await expect(
            new DocumentResource(http, 'acc').waitUntilReady('doc-1', { maxWaitMs: 0 }),
        ).rejects.toThrow('Timeout waiting for document to be ready');
        expect(called).toBe(false);
    });

    test('waitUntilReady rejects non-finite or negative timing options before polling', async () => {
        let called = false;
        const http = {
            get: async () => {
                called = true;
                return envelope({ status: 'metadata_ready' });
            },
        } as unknown as AxiosInstance;
        const resource = new DocumentResource(http, 'acc');

        await expect(resource.waitUntilReady('doc-1', { maxWaitMs: -1 })).rejects.toThrow(
            /maxWaitMs must be a finite, non-negative number/,
        );
        await expect(
            resource.waitUntilReady('doc-1', { pollIntervalMs: Number.POSITIVE_INFINITY }),
        ).rejects.toThrow(/pollIntervalMs must be a finite, positive number/);
        await expect(resource.waitUntilReady('doc-1', { pollIntervalMs: 0 })).rejects.toThrow(
            /pollIntervalMs must be a finite, positive number/,
        );
        await expect(resource.waitUntilReady('doc-1', { maxWaitMs: Number.NaN })).rejects.toThrow(
            /maxWaitMs must be a finite, non-negative number/,
        );
        expect(called).toBe(false);
    });

    test('waitUntilReady never sleeps past the remaining timeout budget', async () => {
        let calls = 0;
        const http = {
            get: async () => {
                calls++;
                return envelope({ status: 'metadata_processing' });
            },
        } as unknown as AxiosInstance;
        const startedAt = Date.now();
        await expect(
            new DocumentResource(http, 'acc').waitUntilReady('doc-1', {
                maxWaitMs: 20,
                pollIntervalMs: 10_000,
            }),
        ).rejects.toThrow('Timeout waiting for document to be ready');
        expect(Date.now() - startedAt).toBeLessThan(500);
        expect(calls).toBe(1);
    });

    test('waitUntilReady bounds an in-flight details request to the remaining budget', async () => {
        const http = {
            get: async (_url: string, config?: { signal?: AbortSignal }) =>
                new Promise((_resolve, reject) => {
                    config?.signal?.addEventListener(
                        'abort',
                        () => reject(new axios.CanceledError('wait budget elapsed')),
                        { once: true },
                    );
                }),
        } as unknown as AxiosInstance;
        const startedAt = Date.now();

        await expect(
            new DocumentResource(http, 'acc').waitUntilReady('doc-1', {
                maxWaitMs: 20,
                pollIntervalMs: 10_000,
            }),
        ).rejects.toThrow('Timeout waiting for document to be ready');
        expect(Date.now() - startedAt).toBeLessThan(500);
    });

    test('encodes public document IDs as a single path segment', async () => {
        let url = '';
        const http = {
            get: async (requestUrl: string) => {
                url = requestUrl;
                return envelope({ id: 'doc/1', name: 'Contract.pdf' });
            },
        } as unknown as AxiosInstance;

        await new DocumentResource(http, 'acc').getPublic('doc/1?#');
        expect(url).toBe('/public/documents/doc%2F1%3F%23');
    });
});

describe('DocumentResource envelope expansion, signed renders and template safeguards', () => {
    test('expands envelope fields and requests signed renders', async () => {
        const { http, calls } = recordingHttp({ id: 'doc-1' });
        const resource = new DocumentResource(http, 'acc');
        await resource.details('doc-1', { expand: ['envelope_id', 'envelope'] });
        await resource.get('doc-1', { expand: [] });
        await resource.thumbnail('doc-1', { artifact: 'certificated' });
        await resource.downloadPage('doc-1', 'page-1', { artifact: 'certificated' });
        expect(calls).toEqual([
            { method: 'GET', url: '/documents/doc-1', config: { params: { expand: 'envelope_id,envelope' } } },
            { method: 'GET', url: '/documents/doc-1', config: {} },
            { method: 'GET', url: '/documents/doc-1/thumbnail', config: { responseType: 'arraybuffer', params: { artifact: 'certificated' } } },
            {
                method: 'GET',
                url: '/documents/doc-1/pages/page-1/download',
                config: { responseType: 'arraybuffer', params: { artifact: 'certificated' } },
            },
        ]);
    });

    test('sends the credit ceiling, embedded signers and the Idempotency-Key on template documents', async () => {
        const { http, calls } = recordingHttp({ id: 'doc-1' });
        await new DocumentResource(http, 'acc').createFromTemplate(
            'tmpl-1',
            [{ role_id: 'role-1', id: 'signer-1', verification_method: 'Email', embedded: true }],
            { max_total_credits: 1.5, require_signature_image: true, idempotencyKey: 'key-1' },
        );
        expect(calls).toEqual([{
            method: 'POST',
            url: '/accounts/acc/templates/tmpl-1/documents',
            body: {
                signers: [{ role_id: 'role-1', id: 'signer-1', verification_method: 'Email', embedded: true }],
                max_total_credits: 1.5,
                require_signature_image: true,
            },
            config: { headers: { 'Idempotency-Key': 'key-1' } },
        }]);
    });

    test('sends nullable template options, typed editor values and hidden signers', async () => {
        const { http, calls } = recordingHttp({ id: 'doc-1' });
        const options = {
            name: null, message: null, max_total_credits: null, hide_signers: true, hide_signer_count: true,
            editor_fields: [{ field_id: 'a', value: 'text' }, { field_id: 'b', value: 12.5 }, { field_id: 'c', value: true as const }],
        };
        const signers = [{ role_id: 'r', id: 's' }];
        const resource = new DocumentResource(http, 'acc');
        await resource.createFromTemplate('t', signers, options);
        await resource.listTags('doc-1', undefined, { expand: ['in_use', 'documents_count'] });
        expect(calls[0]!.body).toEqual({ signers, ...options });
        expect(calls[1]!.config).toEqual({ params: { expand: 'in_use,documents_count' } });
    });

    test('rejects unknown expansions, render artifacts and unsafe template options before requesting', async () => {
        const { http, calls } = recordingHttp();
        const resource = new DocumentResource(http, 'acc');
        const signer = [{ role_id: 'role-1', id: 'signer-1' }];
        const requests = [
            () => resource.details('doc-1', { expand: ['pages'] as never }),
            () => resource.details('doc-1', { expand: 'envelope' as never }),
            () => resource.details('doc-1', null as never),
            () => resource.thumbnail('doc-1', { artifact: 'original' as never }),
            () => resource.downloadPage('doc-1', 'page-1', null as never),
            () => resource.createFromTemplate('tmpl-1', signer, { max_total_credits: -1 }),
            () => resource.createFromTemplate('tmpl-1', signer, { idempotencyKey: '' }),
            () => resource.createFromTemplate('tmpl-1', signer, { require_signature_image: 'yes' as never }),
            () => resource.createFromTemplate('tmpl-1', signer, { hide_signer_count: true }),
            () => resource.createFromTemplate('tmpl-1', signer, { name: 1 as never }),
            () => resource.createFromTemplate('tmpl-1', signer, { editor_fields: [{ field_id: 'f', value: false as never }] }),
            () => resource.createFromTemplate('tmpl-1', signer, { editor_fields: [{ field_id: 'f', value: '' }] }),
            () => resource.estimateCostFromTemplate('tmpl-1', signer, undefined, { hide_signers: 1 as never }),
            () => resource.listTags('doc-1', undefined, { expand: ['color' as never] }),
            () => resource.upload({ buffer: Buffer.from('%PDF-1.4'), fileName: 'a.pdf' }, { idempotencyKey: ' ' }),
            () => resource.createFromTemplate('tmpl-1', [{ role_id: 'role-1', id: 's', embedded: 'yes' as never }]),
            () => resource.createFromTemplate('tmpl-1', [
                { role_id: 'role-1', id: 's', verification_method: 'DigitalCertificate', embedded: true },
            ]),
        ];
        for (const request of requests) await expect(request()).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });
});
