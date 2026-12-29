import axios from 'axios';
import { ApiError, AssinafyError, NetworkError, ValidationError } from './errors';
import type { DocumentArtifactName, Logger } from './types';
import { parseRateLimit, parseWwwAuthenticate, readHeader } from './support/headers';

const SAFE_LOG_NUMBER_FIELDS = new Set([
    'attempt',
    'attempts',
    'delayMs',
    'maxRetries',
    'signerCount',
    'documentCount',
    'size',
]);

/**
 * Unwrap the Assinafy API envelope `{ status, message, data }`.
 * Throws {@link ApiError} when the envelope reports a non-success status.
 */
export function handleAssinafyResponse<T>(response: unknown): T {
    const resp = response as { status?: number; data?: T; message?: string } | null | undefined;

    if (
        resp
        && typeof resp === 'object'
        && typeof resp.status === 'number'
        && ('data' in resp || 'message' in resp)
    ) {
        if (resp.status >= 200 && resp.status < 300) {
            // Some acknowledgement operations intentionally omit `data`.
            return resp.data as T;
        }
        throw ApiError.fromResponse(resp.status, resp);
    }

    return response as T;
}

/**
 * Decode an error body that arrived as binary.
 *
 * Artifact downloads are issued with `responseType: 'arraybuffer'`, which axios
 * applies to error responses too — so a JSON error body comes back as a Buffer
 * (Node) or ArrayBuffer. Left undecoded, {@link ApiError.fromResponse} finds no
 * `message` field and reports the generic "API request failed", discarding what
 * the server actually said (e.g. "Artefato não está disponível.").
 *
 * Returns the parsed JSON when the body is JSON, the raw string when it is not
 * (so {@link ApiError.fromResponse} applies its single unstructured-body rule),
 * and the value untouched when it was never binary.
 */
function decodeBinaryErrorBody(data: unknown): unknown {
    let text: string;
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(data)) {
        text = data.toString('utf8');
    } else if (data instanceof ArrayBuffer) {
        text = Buffer.from(data).toString('utf8');
    } else if (ArrayBuffer.isView(data)) {
        text = Buffer.from(data.buffer, data.byteOffset, data.byteLength).toString('utf8');
    } else {
        return data;
    }

    try {
        return JSON.parse(text);
    } catch {
        // Not JSON (an HTML error page, say) — keep the text so it is not lost.
        return text.length > 0 ? text : null;
    }
}

/**
 * Convert an unknown thrown value into a typed SDK error.
 * Axios errors become {@link ApiError} / {@link NetworkError}; SDK errors pass through.
 */
export function toSdkError(error: unknown, fallbackMessage: string): AssinafyError {
    if (error instanceof AssinafyError) {
        return error;
    }

    if (axios.isAxiosError(error)) {
        const status = error.response?.status;
        if (status) {
            const body = decodeBinaryErrorBody(error.response?.data ?? null);
            const apiError = ApiError.fromResponse(status, body ?? null);
            // A 401/403 can carry `WWW-Authenticate: Bearer error="…", scope="…"`.
            // It is the only machine-readable signal telling a missing OAuth
            // scope apart from a permission the token can never hold, so keep it
            // rather than discarding the response headers wholesale.
            const headers = error.response?.headers as Record<string, unknown> | undefined;
            const challenge = parseWwwAuthenticate(readHeader(headers, 'www-authenticate'));
            if (challenge) apiError.challenge = challenge;
            const rateLimit = parseRateLimit(headers);
            if (rateLimit) apiError.rateLimit = rateLimit;
            return apiError;
        }
        // AxiosError retains the entire request config, including Authorization
        // and X-Api-Key headers. Never attach that object to a public SDK error:
        // error reporters commonly serialize `cause`, which would disclose the
        // caller's credentials and request body. Keep only diagnostic fields
        // that are useful for transport failures.
        const cause = sanitiseNetworkCause(error);
        return new NetworkError(`${fallbackMessage}: ${cause.message}`, { cause });
    }

    if (error instanceof Error) {
        return new AssinafyError(`${fallbackMessage}: ${error.message}`, {}, { cause: error });
    }

    return new AssinafyError(fallbackMessage, {}, { cause: error });
}

/** No-op logger used when the caller does not supply one. */
export function createNoopLogger(): Logger {
    return {
        debug: () => undefined,
        info: () => undefined,
        warn: () => undefined,
        error: () => undefined,
    };
}

/**
 * Wrap a caller-supplied logger so observability is never a correctness or
 * privacy boundary.
 *
 * Logger exceptions (including rejected promises returned by an `async`
 * callback) are swallowed, so a successful API request cannot be converted
 * into an SDK failure by telemetry. Context is reduced to a small allowlist of
 * operational numeric counters; request bodies, paths, URLs, names, emails,
 * phone numbers, account/document identifiers and credentials are never
 * forwarded.
 *
 * @internal
 */
export function createSafeLogger(logger: Logger = createNoopLogger()): Logger {
    return {
        debug: (message, context) => invokeLogger(logger, 'debug', message, context),
        info: (message, context) => invokeLogger(logger, 'info', message, context),
        warn: (message, context) => invokeLogger(logger, 'warn', message, context),
        error: (message, context) => invokeLogger(logger, 'error', message, context),
    };
}

function invokeLogger(
    logger: Logger,
    level: keyof Logger,
    message: string,
    context: Record<string, unknown> | undefined,
): void {
    try {
        // Although Logger callbacks are typed as `void`, JavaScript callers can
        // supply async functions. Observe a returned thenable so its rejection
        // does not become an unhandled rejection.
        const method = logger[level] as (
            message: string,
            context?: Record<string, unknown>,
        ) => unknown;
        const safeContext = sanitiseLogContext(context);
        const result = safeContext === undefined
            ? method.call(logger, message)
            : method.call(logger, message, safeContext);
        if (isPromiseLike(result)) {
            void Promise.resolve(result).catch(() => undefined);
        }
    } catch {
        // Logging is best-effort and must never alter request semantics.
    }
}

function sanitiseLogContext(
    context: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
    if (!context) return undefined;

    const safe: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(context)) {
        if (SAFE_LOG_NUMBER_FIELDS.has(key) && typeof value === 'number' && Number.isFinite(value)) {
            safe[key] = value;
        }
    }

    return Object.keys(safe).length > 0 ? safe : undefined;
}

function isPromiseLike(value: unknown): value is PromiseLike<unknown> {
    return (
        (typeof value === 'object' && value !== null) || typeof value === 'function'
    ) && typeof (value as { then?: unknown }).then === 'function';
}

type ErrorWithCode = Error & { code?: unknown };

const SENSITIVE_ERROR_VALUE_RE = new RegExp(
    '((?:authorization|x(?:-|_|%2d)api(?:-|_|%2d)key|api(?:-|_|%2d)?key|access(?:-|_|%2d)?token|refresh(?:-|_|%2d)?token|signer(?:-|_|%2d)access(?:-|_|%2d)code|verification(?:-|_|%2d)code|client(?:-|_|%2d)?secret|token|secret|password|passcode|otp)(?:["\\\']|%22)?\\s*(?::|=|%3a|%3d)\\s*(?:["\\\']|%22)?)(?:bearer\\s+)?[^\\s,;&"\\\']+',
    'gi',
);

function sanitiseNetworkCause(error: ErrorWithCode): ErrorWithCode {
    const safe = new Error(redactSensitiveErrorText(error.message)) as ErrorWithCode;
    safe.name = error.name || 'AxiosError';
    if (typeof error.code === 'string' || typeof error.code === 'number') {
        Object.defineProperty(safe, 'code', {
            configurable: false,
            enumerable: true,
            value: error.code,
            writable: false,
        });
    }
    return safe;
}

function redactSensitiveErrorText(message: string): string {
    return message
        .replace(SENSITIVE_ERROR_VALUE_RE, '$1[REDACTED]')
        .replace(/(https?:\/\/)[^/@\s]+:[^/@\s]+@/gi, '$1[REDACTED]@');
}

/**
 * Shape check used at every public boundary that accepts an email address.
 *
 * Deliberately permissive — the API is the authority on which addresses it
 * accepts, so this only rejects values that cannot be an address at all
 * (missing `@`, missing dot in the domain, embedded whitespace). Defined once
 * here because five resources need the same rule.
 */
export function isEmail(value: unknown): value is string {
    return typeof value === 'string' && /^[^\s@]+@[^\s@]+\.[^\s@]+$/u.test(value);
}

/**
 * Plausible `whatsapp_phone_number`: E.164 (`+5511999998888`) or a Brazilian
 * number without `+` (`(11) 99999-8888`), as the API normalizes both. Only
 * digits, spaces, `+`, `-`, `_` and parentheses, and 7 to 15 digits; the API
 * decides whether the number exists.
 */
export function isPhoneNumber(value: unknown): value is string {
    if (typeof value !== 'string' || !/^[\d\s()+_-]+$/u.test(value)) return false;
    const digits = value.replaceAll(/\D/gu, '').length;
    return digits >= 7 && digits <= 15;
}

/**
 * Observed page-size cap for document and signer lists on older API versions.
 *
 * The API silently clamps `per-page` to this value rather than rejecting a
 * larger one, so a caller asking for 100 receives 50 and no error. Methods that
 * need "as many rows as one request can give" pin this instead of guessing.
 */
export const MAX_LIST_PAGE_SIZE = 50;

/** Assert that caller-supplied JSON input is a non-array object. */
export function assertRecord(
    value: unknown,
    label: string,
): void {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        throw new ValidationError(`${label} must be an object`);
    }
}

/** Require a non-empty string at a public runtime boundary. */
export function assertNonEmptyString(value: unknown, label: string): asserts value is string {
    if (typeof value !== 'string' || !value.trim()) {
        throw new ValidationError(`${label} must be a non-empty string`);
    }
}

const DOCUMENT_ARTIFACT_NAMES = new Set<DocumentArtifactName>([
    'original',
    'certificated',
    'certificate-page',
    'pades',
    'bundle',
]);

/** Require one of the artifact names accepted by the document download endpoints. */
export function assertDocumentArtifactName(
    value: unknown,
): asserts value is DocumentArtifactName {
    if (
        typeof value !== 'string'
        || !DOCUMENT_ARTIFACT_NAMES.has(value as DocumentArtifactName)
    ) {
        throw new ValidationError(
            'Artifact name must be original, certificated, certificate-page, pades, or bundle',
        );
    }
}

/** Require an RFC 3339 date-time such as `2027-12-31T23:59:00Z`. */
export function assertDateTime(value: unknown, label: string): asserts value is string {
    if (typeof value !== 'string') throw new ValidationError(`${label} must be an ISO-8601 date-time`);
    const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?(?:Z|[+-](\d{2}):(\d{2}))$/u.exec(value);
    if (!match) throw new ValidationError(`${label} must be an ISO-8601 date-time`);

    const [year, month, day, hour, minute, second] = match.slice(1, 7).map(Number);
    const offsetHour = Number(match[7] ?? 0);
    const offsetMinute = Number(match[8] ?? 0);
    const leap = year !== undefined && (year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0));
    const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    if (
        year === undefined
        || year < 1
        || month === undefined
        || month < 1
        || month > 12
        || day === undefined
        || day < 1
        || day > (days[month - 1] ?? 0)
        || hour === undefined
        || hour > 23
        || minute === undefined
        || minute > 59
        || second === undefined
        || second > 60
        || offsetHour > 23
        || offsetMinute > 59
    ) {
        throw new ValidationError(`${label} must be an ISO-8601 date-time`);
    }
}

/** Require an ISO-8601 assignment deadline accepted by the API. */
export function assertExpirationDate(value: unknown, label: string): asserts value is string {
    if (typeof value !== 'string') {
        throw new ValidationError(`${label} must be an ISO-8601 date or date-time`);
    }
    // The API also reads a bare date, minute precision, no offset (UTC), `-0300`
    // and `24:00`, the end of the day.
    const parts = /^(\d{4}-\d{2}-\d{2})(?:T(\d{2}:\d{2})(:\d{2}(?:\.\d+)?)?(?:(Z)|([+-]\d{2}):?(\d{2}))?)?$/u.exec(value);
    try {
        const [, date, time = '00:00', seconds = ':00', , hours, minutes] = parts ?? [];
        const endOfDay = time === '24:00' && /^:00(?:\.0+)?$/u.test(seconds);
        assertDateTime(`${date}T${endOfDay ? '00:00' : time}${seconds}${hours ? `${hours}:${minutes}` : 'Z'}`, label);
    } catch {
        throw new ValidationError(`${label} must be an ISO-8601 date or date-time`);
    }
}

/**
 * Validate a time the API reads as an ISO date/date-time or as Unix seconds
 * (`send_at`, scheduled and envelope-document `expires_at`).
 */
export function assertTimestamp(value: unknown, label: string): void {
    if (typeof value === 'string' && /^\d+(?:\.\d+)?$/u.test(value)) value = Number(value);
    if (typeof value === 'number') {
        // The API truncates fractional seconds.
        if (!Number.isSafeInteger(Math.floor(value)) || value < 0) {
            throw new ValidationError(`${label} must be a non-negative Unix time in seconds`);
        }
    } else {
        assertExpirationDate(value, label);
    }
}

/** Require an array of non-empty ID strings and return a copy for the request body. */
export function requireIdList(value: unknown, label: string): string[] {
    if (!Array.isArray(value)) throw new ValidationError(`${label} must be an array of non-empty strings`);
    const ids = [...value];
    if (ids.some((id) => typeof id !== 'string' || !id.trim())) {
        throw new ValidationError(`${label} must be an array of non-empty strings`);
    }
    return ids;
}

/**
 * Validate an optional `max_total_credits` ceiling: a finite number of credits,
 * zero or more; `null` sets none. The API refuses a send above it with `409 CreditCeilingExceeded`
 * and charges nothing.
 */
export function assertCreditCeiling(value: unknown): void {
    if (value != null && (typeof value !== 'number' || !Number.isFinite(value) || value < 0)) {
        throw new ValidationError('max_total_credits must be a finite number of credits, zero or more, or null');
    }
}

/** Read the named boolean-or-null options once each and return those given, `null` included. */
export function optIns<K extends string>(
    source: { [P in K]?: unknown },
    ...names: K[]
): { [P in K]?: boolean | null } {
    const given: { [P in K]?: boolean | null } = {};
    for (const name of names) {
        const value: unknown = source[name];
        if (value === undefined) continue;
        if (value !== null && typeof value !== 'boolean') {
            throw new ValidationError(`${name} must be a boolean or null`);
        }
        given[name] = value;
    }
    return given;
}

/** Read each named property once, so the values validated are the values sent. */
export function pick<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K> {
    return Object.fromEntries(keys.map((key) => [key, source[key]])) as Pick<T, K>;
}

/**
 * Request config carrying an optional `Idempotency-Key`. Only routes that
 * deduplicate the key server-side accept it (creation of a workspace, document,
 * signer, tag, field, team, assignment, envelope or template document); with
 * it, the SDK's 429 replay is safe for those POSTs. An OAuth token needs the
 * scope that reads the created item, or its key is ignored.
 */
export function idempotencyConfig(key: unknown): { headers?: Record<string, string> } {
    if (key === undefined) return {};
    if (typeof key !== 'string' || key.trim().length === 0) {
        throw new ValidationError('idempotencyKey must be a non-empty string');
    }
    return { headers: { 'Idempotency-Key': key } };
}

/**
 * Require a non-empty `{ code: boolean }` map, as the preference and policy
 * endpoints merge. The API's own `400` judges the codes, since the maps may grow.
 */
export function assertBooleanMap(value: unknown, label: string): void {
    assertRecord(value, label);
    const entries = Object.entries(value as Record<string, unknown>);
    if (entries.length === 0) throw new ValidationError(`${label} must set at least one key`);
    for (const [key, item] of entries) {
        if (typeof item !== 'boolean') throw new ValidationError(`${label}.${key} must be a boolean`);
    }
}

/**
 * Serialize an `expand` list comma-joined (`expand=a,b`), as the API reads it
 * (`style: form, explode: false`); Axios would otherwise send `expand[]=`.
 */
export function expandParam(value: unknown, allowed: ReadonlySet<string>): { expand?: string } {
    if (value === undefined) return {};
    const items = Array.isArray(value) ? [...value] : undefined;
    if (!items || items.some((item) => !allowed.has(item))) {
        throw new ValidationError(`expand must list only ${[...allowed].join(', ')}`);
    }
    return items.length > 0 ? { expand: items.join(',') } : {};
}

/** Strip undefined and null values from a params record (Axios sends `undefined` as literal). */
export function cleanParams(params: Record<string, unknown>): Record<string, unknown> {
    assertRecord(params, 'params');
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== null) {
            out[key] = value;
        }
    }
    return out;
}

/**
 * Clean query params for a paginated list call, normalising `per_page` to the
 * `per-page` spelling the API actually reads.
 *
 * The API honours **only** `per-page`. `per_page` is not rejected — it is
 * silently ignored and the response falls back to the default page size of 20.
 * Accepting both spellings keeps the
 * snake_case form working for callers rather than failing them quietly.
 *
 * An explicit `per-page` always wins over `per_page`.
 */
export function cleanListParams(params: Record<string, unknown>): Record<string, unknown> {
    const out = cleanParams(params);
    for (const [key, value] of Object.entries(out)) {
        if (!['string', 'number', 'boolean'].includes(typeof value)) {
            throw new ValidationError(`${key} must be a scalar list parameter`);
        }
    }
    if (out['per_page'] !== undefined) {
        out['per-page'] ??= out['per_page'];
        delete out['per_page'];
    }
    return out;
}
