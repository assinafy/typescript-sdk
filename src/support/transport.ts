import axios, { type AxiosInstance, type AxiosRequestConfig } from 'axios';
import { version } from '../../package.json';
import { readHeader } from './headers';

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
 */
function guardedHook(hook?: GuardedRedirect): GuardedRedirect {
    if (hook?.[GUARDED_REDIRECT]) return hook;
    const guarded: GuardedRedirect = (options, response, request) => {
        guardRedirect(options, response, request);
        if (
            hook
            && typeof options['href'] === 'string'
            && new URL(request.url).origin === new URL(options['href']).origin
        ) {
            const destination = DESTINATION_KEYS.map((key) => options[key]);
            const host = readHeader(options['headers'] as Record<string, unknown> | undefined, 'host');
            hook(options, response, request);
            if (DESTINATION_KEYS.some((key, index) => options[key] !== destination[index])
                || readHeader(options['headers'] as Record<string, unknown> | undefined, 'host') !== host) {
                throw new Error('Redirect hooks must not change the destination');
            }
            guardRedirect(options, response, request);
        }
    };
    guarded[GUARDED_REDIRECT] = true;
    return guarded;
}

// Everything follow-redirects uses to choose the next hop's socket.
const DESTINATION_KEYS = [
    'protocol', 'host', 'hostname', 'port', 'socketPath', 'servername', 'agent', 'agents', 'lookup',
] as const;
const REDIRECT_INTERCEPTED = new WeakSet<AxiosInstance>();

export function applySdkTransportDefaults(http: AxiosInstance): AxiosInstance {
    applySdkUserAgent(http);
    if (!http.defaults) return http;
    http.defaults.beforeRedirect = guardedHook(http.defaults.beforeRedirect as GuardedRedirect | undefined);
    // A per-request `beforeRedirect` replaces the default one when axios merges
    // configs, so wrap it too. (The fetch adapter follows redirects natively and
    // never calls these hooks; the guarantee holds for the default adapter.)
    if (http.interceptors?.request && !REDIRECT_INTERCEPTED.has(http)) {
        REDIRECT_INTERCEPTED.add(http);
        http.interceptors.request.use((config) => {
            if (config.beforeRedirect) {
                config.beforeRedirect = guardedHook(config.beforeRedirect as GuardedRedirect);
            }
            return config;
        });
    }
    const sensitiveHeaders = Array.isArray(http.defaults.sensitiveHeaders)
        ? http.defaults.sensitiveHeaders.filter((name): name is string => typeof name === 'string')
        : [];
    for (const required of ['Authorization', 'X-Api-Key']) {
        if (!sensitiveHeaders.some((name) => name.toLowerCase() === required.toLowerCase())) {
            sensitiveHeaders.push(required);
        }
    }
    http.defaults.sensitiveHeaders = sensitiveHeaders;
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
