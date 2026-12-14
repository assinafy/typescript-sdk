import { describe, expect, test } from 'bun:test';
import axios, { type InternalAxiosRequestConfig } from 'axios';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { DocumentResource } from '../resources/documents';
import { SignerDocumentsResource } from '../resources/signer-documents';
import { SDK_USER_AGENT } from './transport';

describe('public resource transports', () => {
    test('strip privileged headers and dispatch the versioned user-agent', async () => {
        const seen: Array<Record<string, unknown>> = [];
        const http = axios.create({
            baseURL: 'https://api.assinafy.com.br/v1',
            headers: {
                Authorization: 'Bearer secret',
                'X-Api-Key': 'secret',
            },
            adapter: async (config) => {
                seen.push(config.headers.toJSON());
                return {
                    data: { status: 200, data: {} },
                    status: 200,
                    statusText: 'OK',
                    headers: {},
                    config,
                };
            },
        });

        await new DocumentResource(http).getPublic('doc-1');
        await new SignerDocumentsResource(http).self('access-code');

        expect(seen).toHaveLength(2);
        for (const headers of seen) {
            expect(headers['Authorization']).toBeUndefined();
            expect(headers['X-Api-Key']).toBeUndefined();
            expect(headers['User-Agent']).toBe(SDK_USER_AGENT);
        }
        expect(http.defaults.headers['Authorization']).toBe('Bearer secret');
        expect(http.defaults.headers['X-Api-Key']).toBe('secret');
    });

    test('does not copy interceptors that inject credentials', async () => {
        const seen: Array<Record<string, unknown>> = [];
        const http = axios.create({
            baseURL: 'https://api.assinafy.com.br/v1',
            auth: { username: 'secret', password: 'secret' },
            adapter: async (config) => {
                seen.push(config.headers.toJSON());
                return {
                    data: { status: 200, data: {} },
                    status: 200,
                    statusText: 'OK',
                    headers: {},
                    config,
                };
            },
        });
        http.interceptors.request.use((config) => {
            config.headers.set('Authorization', 'Bearer secret');
            config.headers.set('X-Api-Key', 'secret');
            return config;
        });

        await new DocumentResource(http).verify('sha256');
        await new SignerDocumentsResource(http).self('access-code');

        expect(seen).toHaveLength(2);
        for (const headers of seen) {
            expect(headers['Authorization']).toBeUndefined();
            expect(headers['X-Api-Key']).toBeUndefined();
            expect(headers['User-Agent']).toBe(SDK_USER_AGENT);
        }
    });

    test('sanitizes and identifies an explicitly supplied public transport', async () => {
        const authenticated = axios.create();
        const seen: Array<Record<string, unknown>> = [];
        const publicHttp = axios.create({
            headers: {
                Authorization: 'Bearer secret',
                'X-Api-Key': 'secret',
            },
            adapter: async (config) => {
                seen.push(config.headers.toJSON());
                return {
                    data: { status: 200, data: {} },
                    status: 200,
                    statusText: 'OK',
                    headers: {},
                    config,
                };
            },
        });
        publicHttp.interceptors.request.use((config) => {
            config.headers.set('Authorization', 'Bearer injected-secret');
            config.headers.set('X-Api-Key', 'injected-secret');
            return config;
        });

        await new DocumentResource(authenticated, undefined, undefined, publicHttp).getPublic(
            'doc-1',
        );
        await new SignerDocumentsResource(authenticated, undefined, undefined, publicHttp).self('access-code');

        expect(seen).toHaveLength(2);
        for (const headers of seen) {
            expect(headers['Authorization']).toBeUndefined();
            expect(headers['X-Api-Key']).toBeUndefined();
            expect(headers['User-Agent']).toBe(SDK_USER_AGENT);
        }
    });

    test('preserves caller redirect hooks and sensitive headers', () => {
        let redirects = 0;
        const beforeRedirect = () => {
            redirects++;
        };
        const http = axios.create({
            beforeRedirect,
            sensitiveHeaders: ['X-Custom-Secret'],
        });

        new DocumentResource(http);

        expect(http.defaults.beforeRedirect).not.toBe(beforeRedirect);
        expect(http.defaults.sensitiveHeaders).toEqual([
            'X-Custom-Secret',
            'Authorization',
            'X-Api-Key',
        ]);
        http.defaults.beforeRedirect?.(
            { href: 'https://api.example.com/v1/next', method: 'GET' },
            { headers: {}, statusCode: 302 },
            { headers: {}, url: 'https://api.example.com/v1/start', method: 'GET' },
        );
        http.defaults.beforeRedirect?.(
            { href: 'https://cdn.example.com/file', method: 'GET' },
            { headers: {}, statusCode: 302 },
            { headers: {}, url: 'https://api.example.com/v1/file', method: 'GET' },
        );
        expect(redirects).toBe(1);
    });

    test('blocks cross-origin redirects when the source URL carries a credential query', () => {
        const http = axios.create();
        new DocumentResource(http);

        expect(() =>
            http.defaults.beforeRedirect?.(
                { href: 'https://cdn.example.com/file', method: 'GET' },
                { headers: {}, statusCode: 302 },
                {
                    headers: {},
                    url: 'https://api.example.com/v1/file?signer_access_code=placeholder',
                    method: 'GET',
                },
            ),
        ).toThrow('Unsafe cross-origin redirect blocked');
    });

    test('blocks redirect hooks from changing the transport destination after credential checks', () => {
        for (const changes of [
            { hostname: 'other.example.com' }, { host: 'other.example.com' },
            { port: 444 }, { protocol: 'http:' }, { socketPath: '/tmp/other.sock' },
            { servername: 'other.example.com' }, { headers: { Host: 'other.example.com' } },
            { agent: {} }, { agents: { https: {} } }, { lookup: () => undefined },
        ]) {
            const http = axios.create({ beforeRedirect: (options) => { Object.assign(options, changes); } });
            new DocumentResource(http);
            expect(() => http.defaults.beforeRedirect?.(
                { href: 'https://api.example.com/next', hostname: 'api.example.com', protocol: 'https:', port: '', method: 'GET' },
                { headers: {}, statusCode: 302 },
                { headers: {}, url: 'https://api.example.com/start', method: 'GET' },
            )).toThrow('Redirect hooks must not change the destination');
        }
    });

    test('never hands a redirect hook a live routing object', () => {
        const start = { headers: {}, url: 'https://api.example.com/start', method: 'GET' };
        const hooks: Array<(options: Record<string, unknown>) => void> = [
            (options) => { (options['agents'] as Record<string, unknown>)['https'] = {}; },
            (options) => {
                ((options['agents'] as Record<string, Record<string, unknown>>)['https'])!['createConnection'] = () => undefined;
            },
            (options) => { (options['nativeProtocols'] as Record<string, unknown>)['https:'] = {}; },
            (options) => { (options['agent'] as Record<string, unknown>)['createConnection'] = () => undefined; },
            (options) => { options['createConnection'] = () => undefined; },
            (options) => { options['lookup'] = () => undefined; },
        ];
        for (const mutate of hooks) {
            const connect = () => 'original';
            const agent = { createConnection: connect };
            const agents = { https: agent };
            const nativeProtocols = { 'https:': { request: connect } };
            const http = axios.create({ beforeRedirect: (options) => mutate(options as Record<string, unknown>) });
            new DocumentResource(http);
            const options = {
                href: 'https://api.example.com/next', hostname: 'api.example.com', protocol: 'https:',
                method: 'GET', agent, agents, nativeProtocols, headers: {},
            };
            expect(() => http.defaults.beforeRedirect?.(options, { headers: {}, statusCode: 302 }, start)).toThrow();
            expect(options.agents).toBe(agents);
            expect(agents.https).toBe(agent);
            expect(agent.createConnection).toBe(connect);
            expect(nativeProtocols['https:'].request).toBe(connect);
            expect(options).not.toHaveProperty('createConnection');
            expect(options).not.toHaveProperty('lookup');
        }
    });

    test('sends no automatic redirect through the fetch adapter, which cannot run the guard', async () => {
        const http = axios.create({ headers: { 'X-Api-Key': 'secret' } });
        new DocumentResource(http);
        const modes: string[] = [];
        const fetch = async (input: Request) => {
            modes.push(input.redirect);
            return new Response('{}', { status: 200, headers: { 'content-type': 'application/json' } });
        };
        // axios's fetch adapter carries no name: passed as a resolved function it is still axios's own.
        const resolvedFetch = axios.getAdapter('fetch', { env: { fetch } } as never);
        for (const adapter of ['fetch', ['fetch', 'http'], resolvedFetch, [resolvedFetch]]) {
            await http.get('https://api.example.com/start', { adapter: adapter as never, env: { fetch } as never });
        }
        expect(modes).toEqual(['manual', 'manual', 'manual', 'manual']);
    });

    test('turns off automatic redirects for any adapter but axios\'s http one', async () => {
        const http = axios.create();
        new DocumentResource(http);
        const seen: unknown[] = [];
        const adapter = async (config: InternalAxiosRequestConfig) => {
            seen.push(config.maxRedirects);
            return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
        };
        const namedHttp = Object.assign(async (config: InternalAxiosRequestConfig) => adapter(config), { adapterName: 'http' });
        await http.get('https://api.example.com/start', { adapter });
        await http.get('https://api.example.com/start', { adapter: [adapter] });
        await http.get('https://api.example.com/start', { adapter: namedHttp });
        expect(seen).toEqual([0, 0, 0]);
        await expect(http.get('/start', { adapter: 'unknown' })).rejects.toThrow('Unknown adapter');
    });

    test('keeps same-origin redirects on axios\'s own http adapter', async () => {
        const server = createServer((request, response) => {
            if (request.url === '/start') response.writeHead(302, { Location: '/next' }).end();
            else response.writeHead(200, { 'Content-Type': 'application/json' }).end('{"reached":true}');
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        try {
            const { port } = server.address() as AddressInfo;
            const http = axios.create({ baseURL: `http://127.0.0.1:${port}`, adapter: 'http' });
            new DocumentResource(http);
            expect((await http.get('/start')).data).toEqual({ reached: true });
        } finally {
            await new Promise((resolve) => server.close(resolve));
        }
    });

    test('refuses the non-legacy interceptor ordering that would run caller interceptors after the guard', async () => {
        const http = axios.create();
        new DocumentResource(http);
        let dispatched = 0;
        http.defaults.adapter = async (config) => {
            dispatched++;
            return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
        };
        await expect(http.get('https://api.example.com/start', {
            transitional: { legacyInterceptorReqResOrdering: false },
        })).rejects.toThrow('SDK transports require axios legacy interceptor ordering');
        expect(dispatched).toBe(0);
    });

    test('re-applies the guard and credential stripping over per-request overrides', async () => {
        const http = axios.create({ headers: { 'X-Api-Key': 'secret' } });
        new DocumentResource(http);
        let dispatched: { beforeRedirect?: unknown; sensitiveHeaders?: unknown } = {};
        http.defaults.adapter = async (config) => {
            dispatched = config;
            return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
        };
        await http.get('https://api.example.com/start', { beforeRedirect: null as never, sensitiveHeaders: [] });
        expect(typeof dispatched.beforeRedirect).toBe('function');
        expect(dispatched.sensitiveHeaders).toEqual(['Authorization', 'X-Api-Key']);
        expect(() => (dispatched.beforeRedirect as (...args: unknown[]) => void)(
            { href: 'https://other.example.com/next', method: 'POST' },
            { headers: {}, statusCode: 307 },
            { headers: {}, url: 'https://api.example.com/start', method: 'POST' },
        )).toThrow('Unsafe cross-origin redirect blocked');
    });

    test('refuses a redirect hook that rewrites the headers into another shape or authority', () => {
        const start = { headers: {}, url: 'https://api.example.com/start', method: 'GET' };
        for (const rewrite of [
            (options: Record<string, unknown>) => { options['headers'] = ['X-Api-Key', 'k', 'Host', 'internal.example.com']; },
            (options: Record<string, unknown>) => { (options['headers'] as Record<string, unknown>)['HOST'] = 'internal.example.com'; },
            (options: Record<string, unknown>) => { (options['headers'] as Record<string, unknown>)['host'] = ['internal.example.com']; },
            (options: Record<string, unknown>) => { (options['headers'] as Record<string, unknown>)[':authority'] = 'internal.example.com'; },
            (options: Record<string, unknown>) => { options['headers'] = null; },
        ]) {
            const http = axios.create({ beforeRedirect: (options) => rewrite(options as Record<string, unknown>) });
            new DocumentResource(http);
            const options = {
                href: 'https://api.example.com/next', hostname: 'api.example.com', protocol: 'https:',
                method: 'GET', headers: { host: 'api.example.com' },
            };
            expect(() => http.defaults.beforeRedirect?.(options, { headers: {}, statusCode: 302 }, start))
                .toThrow('Redirect hooks must not change the destination');
            expect(options.headers).toEqual({ host: 'api.example.com' });
        }
    });

    test('carries a redirect hook\'s path and ordinary headers through', () => {
        const http = axios.create({
            beforeRedirect: (options) => {
                options['path'] = '/v1/next?x=1';
                (options['headers'] as Record<string, unknown>)['X-Trace'] = 'abc';
            },
        });
        new DocumentResource(http);
        const options: Record<string, unknown> = {
            href: 'https://api.example.com/next', hostname: 'api.example.com', protocol: 'https:',
            method: 'GET', path: '/v1/next', headers: { Accept: 'application/json' },
        };
        http.defaults.beforeRedirect?.(options, { headers: {}, statusCode: 302 },
            { headers: {}, url: 'https://api.example.com/start', method: 'GET' });
        expect(options['path']).toBe('/v1/next?x=1');
        expect(options['headers']).toEqual({ Accept: 'application/json', 'X-Trace': 'abc' });
    });

    test('wraps a per-request redirect hook, which axios would otherwise use instead of the guard', async () => {
        const http = axios.create();
        new DocumentResource(http);
        let dispatched: unknown;
        http.defaults.adapter = async (config) => {
            dispatched = config.beforeRedirect;
            return { data: {}, status: 200, statusText: 'OK', headers: {}, config };
        };
        const hook = () => undefined;
        await http.get('https://api.example.com/start', { beforeRedirect: hook });
        expect(dispatched).not.toBe(hook);
        expect(() => (dispatched as typeof hook & ((...args: unknown[]) => void))(
            { href: 'http://other.example.com/next', method: 'GET' },
            { headers: {}, statusCode: 302 },
            { headers: {}, url: 'https://api.example.com/start', method: 'GET' },
        )).toThrow('Unsafe cross-origin redirect blocked');
    });
});
