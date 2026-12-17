import { describe, test, expect, beforeEach } from 'bun:test';
import { WorkspaceResource } from './workspaces';
import { ValidationError } from '../errors';
import type { AxiosInstance } from 'axios';
import { recordingHttp } from '../testing/recording-http';

describe('WorkspaceResource', () => {
    let mockAxios: AxiosInstance;
    let workspaceResource: WorkspaceResource;

    beforeEach(() => {
        mockAxios = {
            post: async () => ({ data: { status: 200, data: { id: '123' } } }),
            get: async () => ({ data: { status: 200, data: [] } }),
            put: async () => ({ data: { status: 200, data: { id: '123' } } }),
            delete: async () => ({ status: 200 }),
        } as unknown as AxiosInstance;

        workspaceResource = new WorkspaceResource(mockAxios);
    });

    test('throws when getting workspace without account ID', async () => {
        await expect(workspaceResource.get('')).rejects.toThrow(ValidationError);
    });

    test('throws when updating workspace without account ID', async () => {
        await expect(workspaceResource.update('', { name: 'Test' })).rejects.toThrow(ValidationError);
    });

    test('throws when deleting workspace without account ID', async () => {
        await expect(workspaceResource.delete('')).rejects.toThrow(ValidationError);
    });

    test('rejects malformed payload and option objects with ValidationError', async () => {
        await expect(workspaceResource.create(null as never)).rejects.toBeInstanceOf(
            ValidationError,
        );
        await expect(workspaceResource.update('w1', null as never)).rejects.toBeInstanceOf(
            ValidationError,
        );
        await expect(workspaceResource.delete('w1', null as never)).rejects.toBeInstanceOf(
            ValidationError,
        );
        const malformedPayloads = [
            { name: 42 },
            { name: 'Workspace', notification_sender_type: 'Other' },
            { name: 'Workspace', primary_color: 42 },
        ];
        for (const payload of malformedPayloads) {
            await expect(workspaceResource.create(payload as never)).rejects.toBeInstanceOf(
                ValidationError,
            );
        }
        await expect(
            workspaceResource.update('w1', { secondary_color: false } as never),
        ).rejects.toBeInstanceOf(ValidationError);
    });

    test('rejects malformed workspace colours before create or update requests', async () => {
        let calls = 0;
        const ax = {
            ...mockAxios,
            post: async () => {
                calls++;
                return { data: { status: 200, data: { id: 'w1' } } };
            },
            put: async () => {
                calls++;
                return { data: { status: 200, data: { id: 'w1' } } };
            },
        } as unknown as AxiosInstance;
        const workspaces = new WorkspaceResource(ax);

        for (const color of ['abcde', '#aabbcc', 'gg0011']) {
            await expect(
                workspaces.create({ name: 'Workspace', primary_color: color }),
            ).rejects.toBeInstanceOf(ValidationError);
            await expect(
                workspaces.update('w1', { secondary_color: color }),
            ).rejects.toBeInstanceOf(ValidationError);
        }

        expect(calls).toBe(0);
    });

    test('create POSTs to /accounts and forwards the payload', async () => {
        let url = '';
        let body: unknown;
        const ax = {
            ...mockAxios,
            post: async (u: string, b: unknown) => {
                url = u;
                body = b;
                return {
                    data: {
                        status: 200,
                        data: {
                            id: 'w1',
                            name: 'Acme Legal',
                            notification_sender_type: 'Account',
                            primary_color: 'ff0066',
                            secondary_color: '0066ff',
                            created_at: '2026-05-12T18:05:11Z',
                        },
                    },
                };
            },
        } as unknown as AxiosInstance;
        const ws = await new WorkspaceResource(ax).create({
            name: 'Acme Legal',
            notification_sender_type: 'Account',
            primary_color: 'ff0066',
            secondary_color: '0066ff',
            internal_secret: 'do-not-send',
        } as never);
        expect(url).toBe('/accounts');
        expect(body).toEqual({
            name: 'Acme Legal',
            notification_sender_type: 'Account',
            primary_color: 'ff0066',
            secondary_color: '0066ff',
        });
        expect(ws.id).toBe('w1');
        expect(ws.name).toBe('Acme Legal');
        expect(ws.notification_sender_type).toBe('Account');
    });

    test('list GETs /accounts and returns { data }', async () => {
        let url = '';
        const ax = {
            ...mockAxios,
            get: async (u: string) => {
                url = u;
                return {
                    status: 200,
                    data: {
                        status: 200,
                        data: [
                            {
                                id: 'w1',
                                name: 'MT',
                                roles: ['owner'],
                                is_delete_allowed: true,
                                created_at: '2026-05-12T18:05:11Z',
                            },
                        ],
                    },
                    headers: {},
                };
            },
        } as unknown as AxiosInstance;
        const res = await new WorkspaceResource(ax).list();
        expect(url).toBe('/accounts');
        expect(res.data).toHaveLength(1);
        expect(res.data[0]?.id).toBe('w1');
        expect(res.data[0]?.roles).toEqual(['owner']);
    });

    test('get hits /accounts/{id}', async () => {
        let url = '';
        const ax = {
            ...mockAxios,
            get: async (u: string) => {
                url = u;
                return {
                    data: {
                        status: 200,
                        data: {
                            id: 'w1',
                            name: 'MT',
                            primary_color: null,
                            secondary_color: null,
                            created_at: '2026-05-12T18:05:11Z',
                        },
                    },
                };
            },
        } as unknown as AxiosInstance;
        const ws = await new WorkspaceResource(ax).get('w1');
        expect(url).toBe('/accounts/w1');
        expect(ws.id).toBe('w1');
    });

    test('getTheme fetches the account theme', async () => {
        let url = '';
        const theme = {
            account_name: 'Acme',
            primary_color: 'aabbcc',
            secondary_color: 'ffffff',
            logo: 'https://example.test/logo',
        };
        const ax = {
            ...mockAxios,
            get: async (u: string) => {
                url = u;
                return { status: 200, data: { status: 200, data: theme } };
            },
        } as unknown as AxiosInstance;
        await expect(new WorkspaceResource(ax).getTheme('w1')).resolves.toEqual(theme);
        expect(url).toBe('/accounts/w1/theme');
    });

    test('downloadLogo requests binary image data', async () => {
        let config: unknown;
        const bytes = new Uint8Array([137, 80, 78, 71]).buffer;
        const ax = {
            ...mockAxios,
            get: async (_url: string, c: unknown) => {
                config = c;
                return { status: 200, data: bytes };
            },
        } as unknown as AxiosInstance;
        const logo = await new WorkspaceResource(ax).downloadLogo('w1');
        expect([...logo]).toEqual([137, 80, 78, 71]);
        expect(config).toEqual({ responseType: 'arraybuffer' });
    });

    test('uploadLogo posts a one-file multipart body and validates empty files', async () => {
        let url = '';
        let body: FormData | undefined;
        const ax = {
            ...mockAxios,
            post: async (u: string, b: FormData) => {
                url = u;
                body = b;
                return { status: 200, data: { status: 200, message: '' } };
            },
        } as unknown as AxiosInstance;
        const workspaces = new WorkspaceResource(ax);
        await workspaces.uploadLogo('w1', {
            buffer: Buffer.from([1, 2, 3]),
            fileName: 'logo.png',
        });
        expect(url).toBe('/accounts/w1/logo');
        const file = body?.get('file') as File;
        expect(file.name).toBe('logo.png');
        expect(file.type).toBe('image/png');
        expect([...new Uint8Array(await file.arrayBuffer())]).toEqual([1, 2, 3]);
        await expect(
            workspaces.uploadLogo('w1', { buffer: Buffer.alloc(0), fileName: 'logo.png' }),
        ).rejects.toBeInstanceOf(ValidationError);
    });

    test('uploadLogo infers supported image MIME types and uses a binary fallback', async () => {
        const uploads: Array<{ fileName: string; contentType: string }> = [];
        const ax = {
            ...mockAxios,
            post: async (_url: string, body: FormData) => {
                const file = body.get('file') as File;
                uploads.push({ fileName: file.name, contentType: file.type });
                return { status: 200, data: { status: 200, message: '' } };
            },
        } as unknown as AxiosInstance;
        const workspaces = new WorkspaceResource(ax);

        for (const fileName of [
            'logo.JPG',
            'logo.jpeg',
            'logo.webp',
            'logo.gif',
            'logo.bin',
        ]) {
            await workspaces.uploadLogo('w1', { buffer: Buffer.from([1]), fileName });
        }
        await workspaces.uploadLogo('w1', {
            buffer: Buffer.from([1]),
            fileName: 'logo.data',
            contentType: 'image/avif',
        });

        expect(uploads).toEqual([
            { fileName: 'logo.JPG', contentType: 'image/jpeg' },
            { fileName: 'logo.jpeg', contentType: 'image/jpeg' },
            { fileName: 'logo.webp', contentType: 'image/webp' },
            { fileName: 'logo.gif', contentType: 'application/octet-stream' },
            { fileName: 'logo.bin', contentType: 'application/octet-stream' },
            { fileName: 'logo.data', contentType: 'image/avif' },
        ]);
    });

    test('deleteLogo calls the documented account logo endpoint', async () => {
        let url = '';
        const ax = {
            ...mockAxios,
            delete: async (u: string) => {
                url = u;
                return { status: 200, data: { status: 200, message: '' } };
            },
        } as unknown as AxiosInstance;
        await new WorkspaceResource(ax).deleteLogo('w1');
        expect(url).toBe('/accounts/w1/logo');
    });

    test('getStats validates and forwards granularity/month', async () => {
        let config: unknown;
        const rows = [
            {
                period: '2026-06-01',
                documents_uploaded: 2,
                documents_sent: 2,
                signature_requests: 3,
                signature_requests_notification_email: 2,
                signature_requests_notification_whatsapp: 1,
                signature_requests_notification_bypass: 0,
                signature_requests_verification_email: 2,
                signature_requests_verification_whatsapp: 1,
                signature_requests_verification_bypass: 0,
                signature_requests_verification_digital_certificate: 0,
                signature_requests_viewed: 2,
                signature_requests_completed: 1,
                documents_certified: 1,
            },
        ];
        const ax = {
            ...mockAxios,
            get: async (_url: string, c: unknown) => {
                config = c;
                return { status: 200, data: { status: 200, data: rows } };
            },
        } as unknown as AxiosInstance;
        const workspaces = new WorkspaceResource(ax);
        await expect(
            workspaces.getStats('w1', { granularity: 'daily', month: '2026-06' }),
        ).resolves.toEqual(rows);
        expect(config).toEqual({ params: { granularity: 'daily', month: '2026-06' } });
        await expect(
            workspaces.getStats('w1', { granularity: 'daily' }),
        ).rejects.toBeInstanceOf(ValidationError);
    });

    test('sends only an explicit boolean member MFA policy on workspace updates', async () => {
        for (const require_mfa of [true, false]) {
            const { http, calls } = recordingHttp({ id: 'w', require_mfa });
            const workspace = await new WorkspaceResource(http).update('w', { require_mfa });
            expect(workspace.require_mfa).toBe(require_mfa);
            expect(calls).toEqual([{ method: 'PUT', url: '/accounts/w', body: { require_mfa }, config: undefined }]);
        }
        const { http, calls } = recordingHttp();
        for (const bad of [null, 1, 'false']) {
            await expect(new WorkspaceResource(http).update('w', { require_mfa: bad as never }))
                .rejects.toBeInstanceOf(ValidationError);
        }
        expect(calls).toHaveLength(0);
    });

    test('update PUTs /accounts/{id} with the payload', async () => {
        let url = '';
        let body: unknown;
        const ax = {
            ...mockAxios,
            put: async (u: string, b: unknown) => {
                url = u;
                body = b;
                return { data: { status: 200, data: { id: 'w1', name: 'Renamed' } } };
            },
        } as unknown as AxiosInstance;
        await new WorkspaceResource(ax).update('w1', {
            name: 'Renamed',
            notification_sender_type: 'Account',
            primary_color: 'ff0066',
            internal_secret: 'do-not-send',
        } as never);
        expect(url).toBe('/accounts/w1');
        expect(body).toEqual({
            name: 'Renamed',
            notification_sender_type: 'Account',
            primary_color: 'ff0066',
        });
    });

    test('delete forwards { force: true } in the request body config', async () => {
        let url = '';
        let config: unknown;
        const ax = {
            ...mockAxios,
            delete: async (u: string, c: unknown) => {
                url = u;
                config = c;
                return { status: 200 };
            },
        } as unknown as AxiosInstance;
        await new WorkspaceResource(ax).delete('w1', { force: true });
        expect(url).toBe('/accounts/w1');
        expect(config).toEqual({ data: { force: true } });
    });

    test('delete without force sends no request body config', async () => {
        let config: unknown = 'unset';
        const ax = {
            ...mockAxios,
            delete: async (_u: string, c: unknown) => {
                config = c;
                return { status: 200 };
            },
        } as unknown as AxiosInstance;
        await new WorkspaceResource(ax).delete('w1');
        expect(config).toBeUndefined();
    });

    test('delete rejects non-boolean force values before requesting', async () => {
        let calls = 0;
        const ax = {
            ...mockAxios,
            delete: async () => {
                calls++;
                return { status: 200 };
            },
        } as unknown as AxiosInstance;
        await expect(
            new WorkspaceResource(ax).delete('w1', { force: 'false' as never }),
        ).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toBe(0);
    });
});

describe('WorkspaceResource plan, usage and notification policy', () => {
    test('expands signing features and reads usage and the notification policy', async () => {
        const { http, calls } = recordingHttp();
        const resource = new WorkspaceResource(http);
        await resource.get('acc', { expand: 'signing_features' });
        await resource.getUsage('acc');
        await resource.getIdentity('acc');
        // Undocumented form fields (here `observation`) never reach the payment gateway.
        // An explicit null clears a saved value and must reach the wire.
        const form = { phone_number: '48999999999', company: null, observation: 'internal', address: { postal_code: '88800-000', line2: null, note: 'x' } };
        await resource.updateIdentity('acc', form);
        await resource.getNotificationPolicy('acc');
        await resource.updateNotificationPolicy('acc', { events: { SignerViewed: false }, owners_receive_all: true });
        await resource.updateNotificationPolicy('acc', { owners_receive_all: false });
        expect(calls).toEqual([
            { method: 'GET', url: '/accounts/acc', config: { params: { expand: 'signing_features' } } },
            { method: 'GET', url: '/accounts/acc/usage', config: undefined },
            { method: 'GET', url: '/accounts/acc/customer', config: undefined },
            {
                method: 'PUT',
                url: '/accounts/acc/customer',
                body: { phone_number: '48999999999', company: null, address: { line2: null, postal_code: '88800-000' } },
                config: undefined,
            },
            { method: 'GET', url: '/accounts/acc/notification-policy', config: undefined },
            {
                method: 'PUT',
                url: '/accounts/acc/notification-policy',
                body: { events: { SignerViewed: false }, owners_receive_all: true },
                config: undefined,
            },
            { method: 'PUT', url: '/accounts/acc/notification-policy', body: { owners_receive_all: false }, config: undefined },
        ]);
    });

    test('rejects malformed expansion and policy updates before requesting', async () => {
        const { http, calls } = recordingHttp();
        const resource = new WorkspaceResource(http);
        const requests = [
            () => resource.get('acc', { expand: 'members' as never }),
            () => resource.get('acc', null as never),
            () => resource.getUsage(''),
            () => resource.getIdentity(' '),
            () => resource.updateIdentity('acc', null as never),
            () => resource.updateIdentity('', { name: 'Example' }),
            () => resource.updateIdentity('acc', { address: 'Rua das Flores' as never }),
            () => resource.getNotificationPolicy(' '),
            () => resource.updateNotificationPolicy('acc', {}),
            () => resource.updateNotificationPolicy('acc', null as never),
            () => resource.updateNotificationPolicy('acc', { events: {} }),
            () => resource.updateNotificationPolicy('acc', { events: { SignerViewed: 'no' as never } }),
            () => resource.updateNotificationPolicy('acc', { owners_receive_all: 1 as never }),
        ];
        for (const request of requests) await expect(request()).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });
});
