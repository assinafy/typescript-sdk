import type { IAuthenticateChallenge, IRateLimitInfo } from './support/headers';

/** Used when a failure response carries nothing that explains it. */
const FALLBACK_MESSAGE = 'API request failed';

/** Upper bound on an `Error.message` lifted out of an unstructured body. */
const MAX_MESSAGE_LENGTH = 500;

/**
 * Keep an unstructured error body readable in logs.
 *
 * An HTML error page is a legitimate response body but a terrible
 * `Error.message`, so collapse its whitespace and cap the length. The untouched
 * body always remains on {@link ApiError.responseData}.
 */
function summarize(text: string): string {
    const collapsed = text.replaceAll(/\s+/gu, ' ');
    return collapsed.length > MAX_MESSAGE_LENGTH
        ? `${collapsed.slice(0, MAX_MESSAGE_LENGTH)}…`
        : collapsed;
}

/** Base class for all Assinafy SDK errors. */
export class AssinafyError extends Error {
    public readonly context: Record<string, unknown>;

    /**
     * Create a base SDK error with structured diagnostic context.
     *
     * @param message - Human-readable error summary.
     * @param context - Structured details safe for the caller to inspect.
     * @param options - Standard JavaScript error options, including `cause`.
     *
     * @example
     * ```ts
     * throw new AssinafyError('Operation failed', { operation: 'upload' });
     * ```
     */
    constructor(message: string, context: Record<string, unknown> = {}, options?: ErrorOptions) {
        super(message, options);
        this.name = 'AssinafyError';
        this.context = context;
    }
}

/** One field the API refused, from the `errors` list of a `400` body. */
export interface IApiFieldError {
    /** Field path, e.g. `documents[1].signer_ids`; `null` when the refusal names no field. */
    field: string | null;
    /** `Required`, `UnknownField`, `Invalid`, or a more specific code. */
    code: string;
    message: string;
}

/** Thrown when the API returns a non-success HTTP status. */
export class ApiError extends AssinafyError {
    public readonly statusCode: number;
    public readonly responseData: unknown;
    /**
     * Machine-readable refusal code from the error body, on the refusals a
     * client can act on. `undefined` when the body has none. Among them:
     *
     * - `400`: `SignerDataUnconfirmed`, `TermsNotAccepted`,
     *   `EmailVerificationRequired`, `WhatsappVerificationRequired`,
     *   `IdentityVerificationRequired`, `DigitalCertificateRequired`,
     *   `SignatureMissing`, `ScrollToEndRequired` (the signer still has a step
     *   to complete), `SignatureImageInvalid`,
     *   `SignatureImageBlank`, `InvalidEmail`.
     * - `403`: `PlanRestricted` (offer the upgrade, don't retry),
     *   `FreePlanSignerLimit` (a free workspace above three signers),
     *   `FreeWorkspaceLimit`, `InsufficientScope`, `InactiveWorkspaceMember`.
     * - `409`: `DocumentNotReady` (retry with backoff), `DocumentClosed` (it
     *   won't reopen: don't retry), `CreditCeilingExceeded`,
     *   `IdempotencyKeyInUse`, `EnvelopeOpen`, `EnvelopeClosed`,
     *   `ContractChanged`, `NoContractTerms`, `SubscriptionChanged`, `TagInUse`.
     * - `429`: `FreePlanEmailLimit` (the free plan's daily signer e-mail limit;
     *   `rateLimit.retryAfter` can be hours), `FreePlanEmailLimitExceeded` (more
     *   invitations than a whole day allows: don't retry).
     * - `embed_origins_missing` and other lowercase codes on embed refusals.
     *
     * @example
     * ```ts
     * if (error instanceof ApiError && error.code === 'IdempotencyKeyInUse') {
     *   await sleep(1000); // the first request with this key is still running
     * }
     * ```
     */
    public readonly code?: string;
    /** Each field a `400` refused, in the order the API reports them. */
    public readonly fieldErrors?: IApiFieldError[];
    /**
     * Parsed `WWW-Authenticate` challenge, when the response carried one.
     *
     * A `403` whose challenge is `{ error: 'insufficient_scope', scope: '…' }`
     * means the OAuth token is valid but was never granted that permission:
     * enable the permission in the app before reconnecting. Some operations
     * return `code: 'InsufficientScope'` with the missing permission in `message`
     * alone. OAuth apps cannot obtain `account:write`.
     *
     * @example
     * ```ts
     * try {
     *   await connected.documents.upload({ filePath: './contract.pdf' });
     * } catch (error) {
     *   if (error instanceof ApiError && error.challenge?.error === 'insufficient_scope') {
     *     return reconnect(error.challenge.scope);   // 'documents:write'
     *   }
     *   throw error;
     * }
     * ```
     */
    public challenge?: IAuthenticateChallenge;
    /**
     * Rate-limit headers carried by the failed response: `X-Rate-Limit-Limit`,
     * `X-Rate-Limit-Remaining`, `X-Rate-Limit-Reset` and, on `429`,
     * `Retry-After` (all in requests or seconds). `undefined` when the response
     * carried none of them. The client retries a `429` up to `maxRetries`
     * times only on `GET`, `HEAD`, `OPTIONS`, `DELETE` and a `POST` with an
     * `Idempotency-Key`, and only when the server's wait fits the retry cap;
     * this is what remains otherwise.
     *
     * @example
     * ```ts
     * try {
     *   await client.documents.list();
     * } catch (error) {
     *   if (error instanceof ApiError && error.code === 'FreePlanEmailLimit') {
     *     return scheduleLater(error.rateLimit?.retryAfter); // can be hours away
     *   }
     *   if (error instanceof ApiError && error.statusCode === 429) {
     *     await sleep((error.rateLimit?.retryAfter ?? 60) * 1000);
     *   }
     * }
     * ```
     */
    public rateLimit?: IRateLimitInfo;

    /**
     * Create an error representing a non-success API response.
     *
     * @param message - API-provided or fallback error summary.
     * @param statusCode - HTTP response status.
     * @param responseData - Parsed response body, when available.
     * @param options - Standard JavaScript error options, including `cause`.
     */
    constructor(message: string, statusCode: number, responseData: unknown = null, options?: ErrorOptions) {
        super(message, { statusCode, responseData }, options);
        this.name = 'ApiError';
        this.statusCode = statusCode;
        this.responseData = responseData;
        if (responseData !== null && typeof responseData === 'object') {
            const body = responseData as Record<string, unknown>;
            // The generic 404 body carries a numeric `code: 0`, which names nothing.
            if (typeof body['code'] === 'string' && body['code'].length > 0) this.code = body['code'];
            if (Array.isArray(body['errors'])) {
                const fieldErrors = body['errors'].filter(isFieldError);
                if (fieldErrors.length > 0) this.fieldErrors = fieldErrors;
            }
        }
    }

    /**
     * Convert a status/body pair into an {@link ApiError}.
     *
     * @param statusCode - Non-success HTTP response status.
     * @param responseData - API body. For a JSON object, string `message` takes
     * priority, followed by string `error`. A non-JSON body (a proxy's
     * `text/plain` or HTML error page) is used verbatim rather than discarded —
     * otherwise the only failures reported as the generic fallback would be the
     * ones with no structured body to explain them. Anything else falls back to
     * the stable message.
     * @returns An `ApiError` retaining the original response body in
     * {@link ApiError.responseData}. A JSON `message` is used verbatim; only an
     * unstructured text body is whitespace-collapsed and truncated for
     * legibility.
     *
     * @example
     * ```ts
     * const error = ApiError.fromResponse(422, { message: 'Invalid signer' });
     * console.log(error.statusCode, error.message);
     * ```
     */
    static fromResponse(statusCode: number, responseData: unknown): ApiError {
        if (typeof responseData === 'string') {
            const text = responseData.trim();
            return new ApiError(text ? summarize(text) : FALLBACK_MESSAGE, statusCode, responseData);
        }
        const data = (responseData ?? {}) as Record<string, unknown>;
        const rawMessage = data['message'];
        const rawError = data['error'];
        const message =
            typeof rawMessage === 'string' && rawMessage.length > 0
                ? rawMessage
                : typeof rawError === 'string' && rawError.length > 0
                    ? rawError
                    : FALLBACK_MESSAGE;
        return new ApiError(message, statusCode, responseData);
    }
}

/**
 * Thrown when an OAuth endpoint returns an RFC 6749 error object, or when an
 * authorization response comes back on the redirect URI carrying `?error=`.
 *
 * The OAuth endpoints answer with a flat `{ error, error_description }` body
 * instead of this API's `{ status, message, data }` envelope, because no
 * standard OAuth client would look for `error` inside a `data` key. This class
 * still extends {@link ApiError}, so existing `catch (err) { if (err instanceof
 * ApiError) … }` blocks keep matching.
 *
 * Branch on {@link OAuthError.error}, not on the message:
 *
 * | `error` | What to do |
 * | --- | --- |
 * | `invalid_grant` | The code or refresh token is spent, expired, or bound to other parameters. Send the user through the authorization flow again. |
 * | `invalid_client` | Wrong `client_id`/`client_secret`, or the application was disabled. Fix the configuration; retrying will not help. |
 * | `invalid_target` | The `resource` does not match the one that was authorized. |
 * | `unsupported_grant_type` | Only `authorization_code` and `refresh_token` exist. |
 * | `access_denied` | The user declined on the consent screen. |
 * | `invalid_scope` | A scope the application is not registered for. |
 * | `invalid_request` | Missing or malformed PKCE / request parameters. |
 */
export class OAuthError extends ApiError {
    /** RFC 6749 error code, e.g. `invalid_grant`. */
    public readonly error: string;
    /** The server's human-readable explanation, when it sent one. */
    public readonly errorDescription: string | null;

    /**
     * Create an OAuth protocol error.
     *
     * @param error - RFC 6749 error code.
     * @param errorDescription - Server-provided explanation, or `null`.
     * @param statusCode - HTTP status that carried it. Authorization responses
     * arrive as redirect query parameters rather than an HTTP response, so
     * {@link OAuthResource.readAuthorizationCallback} reports them as `400`.
     * @param responseData - The raw error object.
     *
     * @example
     * ```ts
     * throw new OAuthError('invalid_grant', 'Authorization code expired.', 400);
     * ```
     */
    constructor(
        error: string,
        errorDescription: string | null = null,
        statusCode = 400,
        responseData: unknown = null,
    ) {
        super(errorDescription ? `${error}: ${errorDescription}` : error, statusCode, responseData);
        this.name = 'OAuthError';
        this.error = error;
        this.errorDescription = errorDescription;
    }

    /**
     * Upgrade an {@link ApiError} to an {@link OAuthError} when its body is an
     * RFC 6749 error object; otherwise return the value untouched.
     *
     * @param error - Any thrown value.
     * @returns An `OAuthError` when the body carries a non-empty string
     * `error`, else the original value.
     *
     * @example
     * ```ts
     * const apiError = ApiError.fromResponse(400, {
     *   error: 'invalid_grant',
     *   error_description: 'The provided authorization grant is invalid.',
     * });
     * const upgraded = OAuthError.upgrade(apiError);
     * // upgraded instanceof OAuthError → true, .error → 'invalid_grant'
     * ```
     */
    static upgrade(error: unknown): unknown {
        if (!(error instanceof ApiError) || error instanceof OAuthError) return error;
        const body = error.responseData;
        if (body === null || typeof body !== 'object') return error;
        const code = (body as Record<string, unknown>)['error'];
        if (typeof code !== 'string' || code.length === 0) return error;
        const description = (body as Record<string, unknown>)['error_description'];
        const upgraded = new OAuthError(
            code,
            typeof description === 'string' && description.length > 0 ? description : null,
            error.statusCode,
            body,
        );
        if (error.challenge !== undefined) upgraded.challenge = error.challenge;
        if (error.rateLimit !== undefined) upgraded.rateLimit = error.rateLimit;
        return upgraded;
    }
}

/** Thrown when SDK validation fails, including invalid input or workflow state. */
export class ValidationError extends AssinafyError {
    public readonly errors: Record<string, unknown>;

    /**
     * Create an SDK validation failure.
     *
     * @param message - Human-readable validation summary.
     * @param errors - Field/value diagnostics for programmatic handling.
     *
     * @example
     * ```ts
     * throw new ValidationError('Signer ID is required', { signerId: '' });
     * ```
     */
    constructor(message = 'Validation failed', errors: Record<string, unknown> = {}) {
        super(message, { errors });
        this.name = 'ValidationError';
        this.errors = errors;
    }
}

/** Thrown when the HTTP transport itself fails (DNS, timeout, etc.). */
export class NetworkError extends AssinafyError {
    /**
     * Create a transport-layer failure such as DNS, connection, or timeout.
     *
     * @param message - Sanitized transport error summary.
     * @param options - Standard JavaScript error options carrying a safe cause.
     *
     * @example
     * ```ts
     * throw new NetworkError('Request timed out', { cause });
     * ```
     */
    constructor(message: string, options?: ErrorOptions) {
        super(message, {}, options);
        this.name = 'NetworkError';
    }
}

function isFieldError(value: unknown): value is IApiFieldError {
    if (value === null || typeof value !== 'object') return false;
    const entry = value as Record<string, unknown>;
    return (entry['field'] === null || typeof entry['field'] === 'string')
        && typeof entry['code'] === 'string'
        && typeof entry['message'] === 'string';
}
