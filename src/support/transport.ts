import axios, { type AxiosInstance, type AxiosRequestConfig, type InternalAxiosRequestConfig } from 'axios';
import { version } from '../../package.json';
import { ValidationError } from '../errors';

export const SDK_USER_AGENT = `Assinafy-Typescript-SDK/v${version}`;

const SENSITIVE_QUERY_KEYS = new Set([
    'accesstoken',
    'apikey',
    'password',
    'signeraccesscode',
    'token',
    'verificationcode',
]);
const GUARDED_REDIRECT = Symbol('assinafyGuardedRedirect');
const CREDENTIAL_FREE_TRANSPORTS = new WeakSet<AxiosInstance>();

const guardRedirect: NonNullable<AxiosRequestConfig['beforeRedirect']> = (
    options,
    _response,
    request,
) => {
    if (typeof options['href'] !== 'string') throw new Error('Invalid redirect destination');
    const from = new URL(request.url);
    const to = new URL(options['href']);
    if (from.origin === to.origin) return;

    const method = String(options['method'] ?? request.method).toUpperCase();
    const hasSensitiveQuery = [...from.searchParams.keys()].some((key) =>
        SENSITIVE_QUERY_KEYS.has(key.toLowerCase().replaceAll(/[-_]/gu, '')),
    );
    if (to.protocol !== 'https:' || !['GET', 'HEAD'].includes(method) || hasSensitiveQuery) {
        throw new Error('Unsafe cross-origin redirect blocked');
    }
};

function applySdkUserAgent(http: AxiosInstance): AxiosInstance {
    const defaults = http.defaults as unknown as {
        headers?: Record<string, unknown>;
    } | undefined;
    if (defaults?.headers) defaults.headers['User-Agent'] = SDK_USER_AGENT;
    return http;
}

/**
 * Wrap a caller's redirect hook so the SDK's cross-origin check runs first and
 * the hook can never retarget the request after credentials were stripped.
 *
 * The hook never sees a live object of the redirect options: it gets their
 * plain values plus a copy of the headers. Only the path and ordinary headers
 * carry back, and a change to any routing value or the Host header is refused.
 */
function guardedHook(hook?: GuardedRedirect | null): GuardedRedirect {
    if (hook?.[GUARDED_REDIRECT]) return hook;
    const guarded: GuardedRedirect = (options, response, request) => {
        guardRedirect(options, response, request);
        if (
            hook
            && typeof options['href'] === 'string'
            && new URL(request.url).origin === new URL(options['href']).origin
        ) {
            const headers = options['headers'] as Record<string, unknown> | undefined;
            const draft: Record<string, unknown> = Object.fromEntries(
                Object.entries(options).filter(([, value]) => value === null || typeof value !== 'object'
                    && typeof value !== 'function'),
            );
            draft['headers'] = { ...headers };
            hook(draft as typeof options, response, request);

            const draftHeaders = draft['headers'];
            if (
                ROUTING_KEYS.some((key) => key in draft && draft[key] !== options[key])
                || !isPlainRecord(draftHeaders)
                || authorityOf(draftHeaders) !== authorityOf(headers)
            ) {
                throw new Error('Redirect hooks must not change the destination');
            }
            if (typeof draft['path'] === 'string') options['path'] = draft['path'];
            options['headers'] = draftHeaders;
            guardRedirect(options, response, request);
        }
    };
    guarded[GUARDED_REDIRECT] = true;
    return guarded;
}

// Every routing value follow-redirects reads to choose the next hop's socket;
// object-valued ones (agents, lookup, createConnection, …) never reach the hook.
const ROUTING_KEYS = [
    'protocol', 'host', 'hostname', 'port', 'socketPath', 'servername', 'agent', 'agents',
    'lookup', 'createConnection', 'nativeProtocols', 'family', 'localAddress',
] as const;
const CREDENTIAL_HEADERS = ['Authorization', 'X-Api-Key'];

function isPlainRecord(value: unknown): value is Record<string, unknown> {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) return false;
    const proto = Object.getPrototypeOf(value) as unknown;
    return proto === Object.prototype || proto === null;
}

/** Every Host / `:authority` entry, whatever its case or value type, as one string. */
export function authorityOf(headers: Record<string, unknown> | undefined): string {
    if (!headers) return '[]';
    const entries = Object.entries(headers)
        .filter(([key]) => ['host', ':authority'].includes(key.toLowerCase()))
        .map(([key, value]) => [key.toLowerCase(), value]);
    return JSON.stringify(entries.sort());
}
const REDIRECT_INTERCEPTED = new WeakSet<AxiosInstance>();

function withCredentialHeaders(value: unknown): string[] {
    const names = Array.isArray(value)
        ? value.filter((name): name is string => typeof name === 'string')
        : [];
    for (const required of CREDENTIAL_HEADERS) {
        if (!names.some((name) => name.toLowerCase() === required.toLowerCase())) names.push(required);
    }
    return names;
}

/**
 * Whether the adapter axios will really dispatch with may follow redirects
 * without the SDK's hooks: every adapter but axios's own `http` one (compared
 * by identity, so a function named `http` does not count), resolved as axios
 * resolves it. Fails closed for fetch, adapter functions and anything axios
 * cannot resolve. (axios's XHR adapter ignores `maxRedirects`, but axios
 * disables it at load time wherever `XMLHttpRequest` is absent, as in Node.js
 * and Bun.)
 */
function followsRedirectsUnguarded(config: InternalAxiosRequestConfig): boolean {
    try {
        return axios.getAdapter(config.adapter, config) !== axios.getAdapter('http', config);
    } catch {
        return true;
    }
}

export function applySdkTransportDefaults(http: AxiosInstance): AxiosInstance {
    applySdkUserAgent(http);
    if (!http.defaults) return http;
    http.defaults.beforeRedirect = guardedHook(http.defaults.beforeRedirect as GuardedRedirect | undefined);
    http.defaults.sensitiveHeaders = withCredentialHeaders(http.defaults.sensitiveHeaders);
    // A per-request `beforeRedirect` (even `null`) or `sensitiveHeaders` replaces
    // the default when axios merges configs, so both are re-applied to every
    // request. This runs after any interceptor a caller adds only under axios's
    // default (legacy) interceptor ordering, so the other ordering is refused.
    // Any adapter but axios's http one would follow redirects without these
    // hooks, so it gets no automatic redirects at all.
    if (http.interceptors?.request && !REDIRECT_INTERCEPTED.has(http)) {
        REDIRECT_INTERCEPTED.add(http);
        http.interceptors.request.use((config) => {
            if (config.transitional?.legacyInterceptorReqResOrdering === false) {
                throw new ValidationError('SDK transports require axios legacy interceptor ordering');
            }
            config.beforeRedirect = guardedHook(config.beforeRedirect as GuardedRedirect | null | undefined);
            config.sensitiveHeaders = withCredentialHeaders(config.sensitiveHeaders);
            if (followsRedirectsUnguarded(config)) config.maxRedirects = 0;
            return config;
        });
    }
    return http;
}

type GuardedRedirect = NonNullable<AxiosRequestConfig['beforeRedirect']> & {
    [GUARDED_REDIRECT]?: true;
};

export function withoutCredentials(http: AxiosInstance): AxiosInstance {
    if (CREDENTIAL_FREE_TRANSPORTS.has(http)) return applySdkTransportDefaults(http);
    if (!http.defaults) return applySdkTransportDefaults(http);
    const clone = axios.create(http.defaults);
    stripCredentials(
        (clone.defaults as unknown as { headers: Record<string, unknown> }).headers,
    );
    delete clone.defaults.auth;
    CREDENTIAL_FREE_TRANSPORTS.add(clone);
    return applySdkTransportDefaults(clone);
}

function stripCredentials(headers: Record<string, unknown>): void {
    for (const group of headerGroups(headers)) {
        for (const name of Object.keys(group)) {
            if (isCredentialHeader(name)) delete group[name];
        }
    }
}

function headerGroups(headers: Record<string, unknown>): Record<string, unknown>[] {
    return [
        headers,
        ...Object.values(headers).filter(
            (value): value is Record<string, unknown> =>
                value !== null && typeof value === 'object' && !Array.isArray(value),
        ),
    ];
}

function isCredentialHeader(name: string): boolean {
    const normalized = name.toLowerCase();
    return normalized === 'authorization' || normalized === 'x-api-key';
}
