import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from 'axios';
import { setTimeout as delay } from 'node:timers/promises';
import type {
    AssinafyClientOptions,
    AutomaticReminderFrequency,
    ICreateAssignmentPayload,
    ICreateSignerPayload,
    IUploadAndRequestSignaturesResult,
    IUploadAndRequestSignaturesSigner,
    Logger,
} from './types';
import { AssinafyError, ValidationError } from './errors';
import { assertExpirationDate, assertRecord, createSafeLogger, requireIdList } from './utils';
import { nextRetryDelayMs } from './support/retry';
import { readHeader } from './support/headers';
import {
    DocumentResource,
    validateDocumentWaitOptions,
    type DocumentUploadSource,
} from './resources/documents';
import { SignerResource, validateCreateSignerPayload } from './resources/signers';
import { WorkspaceResource } from './resources/workspaces';
import { AssignmentResource, assertAutomaticReminder } from './resources/assignments';
import { WebhookResource } from './resources/webhooks';
import { TemplateResource } from './resources/templates';
import { TagResource } from './resources/tags';
import { OAuthResource } from './resources/oauth';
import { FieldsResource } from './resources/fields';
import { SignerDocumentsResource } from './resources/signer-documents';
import { UserResource } from './resources/users';
import { ContractResource } from './resources/contracts';
import { RetentionResource } from './resources/retention';
import { EnvelopeResource } from './resources/envelopes';
import { EmbedResource } from './resources/embed';
import { ScheduledSendResource } from './resources/scheduled-sends';
import { TeamResource } from './resources/teams';
import { WebhookVerifier } from './support/webhook-verifier';
import { SDK_USER_AGENT, authorityOf, withoutCredentials } from './support/transport';

/** Flexible input accepted by {@link AssinafyClient.fromConfig} (snake_case or camelCase). */
export interface ClientConfigInput {
    api_key?: string;
    apiKey?: string;
    token?: string;
    access_token?: string;
    accessToken?: string;
    account_id?: string;
    accountId?: string;
    base_url?: string;
    baseUrl?: string;
    webhook_secret?: string;
    webhookSecret?: string;
    timeout?: number;
    maxRetries?: number;
    max_retries?: number;
    logger?: Logger;
}

const DEFAULT_BASE_URL = 'https://api.assinafy.com.br/v1';

/**
 * Primary entry point for the Assinafy API.
 *
 * @example
 * ```ts
 * const client = new AssinafyClient({
 *   apiKey: process.env.ASSINAFY_API_KEY!,
 *   accountId: process.env.ASSINAFY_ACCOUNT_ID!,
 *   webhookSecret: process.env.ASSINAFY_WEBHOOK_SECRET!,
 * });
 *
 * const document = await client.documents.upload({ filePath: './contract.pdf' });
 * ```
 */
export class AssinafyClient {
    private readonly axiosInstance: AxiosInstance;
    private readonly publicAxiosInstance: AxiosInstance;
    private readonly defaultAccountId: string | undefined;
    private readonly logger: Logger;
    private readonly webhookSecret: string | undefined;

    public readonly documents: DocumentResource;
    public readonly signers: SignerResource;
    public readonly workspaces: WorkspaceResource;
    public readonly assignments: AssignmentResource;
    public readonly webhooks: WebhookResource;
    public readonly templates: TemplateResource;
    public readonly tags: TagResource;
    public readonly oauth: OAuthResource;
    public readonly fields: FieldsResource;
    public readonly signerDocuments: SignerDocumentsResource;
    public readonly users: UserResource;
    public readonly retention: RetentionResource;
    public readonly contracts: ContractResource;
    public readonly envelopes: EnvelopeResource;
    public readonly embed: EmbedResource;
    public readonly scheduledSends: ScheduledSendResource;
    public readonly teams: TeamResource;
    public readonly webhookVerifier: WebhookVerifier;

    /**
     * Create a client. Supply `apiKey` (sent as `X-Api-Key`) for your own
     * workspace, or an OAuth access `token` (sent as `Authorization: Bearer`)
     * for a workspace connected to your application. Credentials are optional
     * so the same client can drive public verification, OAuth and
     * signer-access-code flows; a protected request without credentials
     * receives the API's normal `401` {@link ApiError}.
     *
     * @param options - Credentials and configuration. `apiKey` or `token`
     * authenticates protected operations (`apiKey` is used when both are set);
     * `accountId` sets the default
     * workspace used by every account-scoped resource; `baseUrl` (default the
     * production API), `timeout`
     * (default 30 s), `maxRetries` (default 2, for HTTP 429 on replay-safe
     * requests), `webhookSecret` (enables
     * {@link AssinafyClient.webhookVerifier}) and `logger` are optional.
     * Automatic retries cover `GET`, `HEAD`, `OPTIONS`, and `DELETE`, except
     * `GET /sign` because that read records a signer view. An
     * `Idempotency-Key` opts a `POST` into SDK replay (never a `PUT` or `PATCH`); confirm
     * that the target route deduplicates that key first. A `429` whose
     * `Retry-After` exceeds 30 s is thrown at once.
     *
     * @throws {ValidationError} If `timeout` / `maxRetries` is invalid or
     * `baseUrl` is not an absolute HTTP(S) URL.
     *
     * @example
     * ```ts
     * const client = new AssinafyClient({
     *   apiKey: process.env.ASSINAFY_API_KEY!,
     *   accountId: process.env.ASSINAFY_ACCOUNT_ID!,
     * });
     * ```
     */
    constructor(options: AssinafyClientOptions = {}) {
        assertRecord(options, 'client options');
        assertOptionalNonEmptyString(options.apiKey, 'apiKey');
        assertOptionalNonEmptyString(options.token, 'token');
        assertOptionalNonEmptyString(options.accountId, 'accountId');
        assertOptionalNonEmptyString(options.webhookSecret, 'webhookSecret');
        const timeout = options.timeout ?? 30_000;
        if (!Number.isFinite(timeout) || timeout < 0) {
            throw new ValidationError('timeout must be a finite, non-negative number');
        }
        const maxRetries = options.maxRetries ?? 2;
        if (!Number.isSafeInteger(maxRetries) || maxRetries < 0) {
            throw new ValidationError('maxRetries must be a non-negative safe integer');
        }

        this.defaultAccountId = options.accountId;
        // Resource logging is routed through this failure-isolated, redacting
        // facade. A logger callback must never change request semantics or see
        // payload-derived PII/credentials.
        this.logger = createSafeLogger(options.logger);
        this.webhookSecret = options.webhookSecret;

        const baseURL = normaliseBaseUrl(
            options.baseUrl === undefined ? DEFAULT_BASE_URL : options.baseUrl,
        );
        const headers: Record<string, string> = {
            'User-Agent': SDK_USER_AGENT,
        };
        if (options.apiKey) {
            headers['X-Api-Key'] = options.apiKey;
        } else if (options.token) {
            headers['Authorization'] = `Bearer ${options.token}`;
        }

        const transportOptions = {
            baseURL,
            timeout,
        };
        this.axiosInstance = axios.create({
            ...transportOptions,
            headers,
            // Authorization is stripped by the redirect stack already;
            // X-Api-Key is custom, so mark it explicitly as sensitive too.
            sensitiveHeaders: ['Authorization', 'X-Api-Key'],
        });
        installCredentialOriginGuard(this.axiosInstance, baseURL);
        // Public and signer-access-code calls must never inherit privileged
        // account credentials. Both transports still target the same configured
        // Assinafy host and share timeout/retry behavior.
        this.publicAxiosInstance = withoutCredentials(
            axios.create({
                ...transportOptions,
                headers: { 'User-Agent': SDK_USER_AGENT },
            }),
        );

        if (maxRetries > 0) {
            installRateLimitRetry(this.axiosInstance, maxRetries, this.logger);
            installRateLimitRetry(this.publicAxiosInstance, maxRetries, this.logger);
        }

        this.documents = new DocumentResource(
            this.axiosInstance,
            this.defaultAccountId,
            this.logger,
            this.publicAxiosInstance,
        );
        this.signers = new SignerResource(this.axiosInstance, this.defaultAccountId, this.logger);
        this.workspaces = new WorkspaceResource(this.axiosInstance, undefined, this.logger);
        this.assignments = new AssignmentResource(
            this.axiosInstance,
            this.defaultAccountId,
            this.logger,
        );
        this.webhooks = new WebhookResource(this.axiosInstance, this.defaultAccountId, this.logger);
        this.templates = new TemplateResource(this.axiosInstance, this.defaultAccountId, this.logger);
        this.tags = new TagResource(this.axiosInstance, this.defaultAccountId, this.logger);
        this.oauth = new OAuthResource(
            this.axiosInstance,
            undefined,
            this.logger,
            this.publicAxiosInstance,
        );
        this.fields = new FieldsResource(
            this.axiosInstance,
            this.defaultAccountId,
            this.logger,
            this.publicAxiosInstance,
        );
        this.signerDocuments = new SignerDocumentsResource(
            this.axiosInstance,
            this.defaultAccountId,
            this.logger,
            this.publicAxiosInstance,
        );
        this.users = new UserResource(this.axiosInstance, undefined, this.logger);
        this.retention = new RetentionResource(this.axiosInstance, this.defaultAccountId, this.logger);
        this.contracts = new ContractResource(
            this.axiosInstance,
            this.defaultAccountId,
            this.logger,
        );
        this.envelopes = new EnvelopeResource(this.axiosInstance, this.defaultAccountId, this.logger);
        this.embed = new EmbedResource(this.axiosInstance, this.defaultAccountId, this.logger);
        this.scheduledSends = new ScheduledSendResource(this.axiosInstance, this.defaultAccountId, this.logger);
        this.teams = new TeamResource(this.axiosInstance, this.defaultAccountId, this.logger);
        this.webhookVerifier = new WebhookVerifier(this.webhookSecret);
    }

    /**
     * Convenience factory for the common apiKey + accountId setup.
     *
     * @param apiKey - Workspace API key (sent as the `X-Api-Key` header).
     * @param accountId - Default account ID used by account-scoped calls.
     * @param options - Extra client options (`baseUrl`, `timeout`, `maxRetries`,
     * `webhookSecret`, `logger`), minus `apiKey`/`accountId`.
     * @returns A configured {@link AssinafyClient}.
     * @throws {ValidationError} If an extra client option is invalid.
     *
     * @example
     * ```ts
     * const client = AssinafyClient.create(
     *   process.env.ASSINAFY_API_KEY!,
     *   process.env.ASSINAFY_ACCOUNT_ID!,
     *   { webhookSecret: process.env.ASSINAFY_WEBHOOK_SECRET },
     * );
     * ```
     */
    static create(
        apiKey: string,
        accountId: string,
        options: Omit<AssinafyClientOptions, 'apiKey' | 'accountId'> = {},
    ): AssinafyClient {
        assertRecord(options, 'client options');
        if (typeof apiKey !== 'string' || !apiKey.trim()) {
            throw new ValidationError('apiKey is required');
        }
        if (typeof accountId !== 'string' || !accountId.trim()) {
            throw new ValidationError('accountId is required');
        }
        return new AssinafyClient({ ...options, apiKey, accountId });
    }

    /**
     * Build a client from a plain object, accepting both snake_case and
     * camelCase keys (e.g. `api_key`/`apiKey`, `account_id`/`accountId`,
     * `webhook_secret`/`webhookSecret`). Handy for loading config straight from
     * environment variables or a JSON file.
     *
     * @param config - Loosely-typed configuration ({@link ClientConfigInput}).
     * @returns A configured {@link AssinafyClient}.
     * @throws {ValidationError} If `config` is not an object or contains an
     * invalid timeout, retry count, or base URL.
     *
     * @example
     * ```ts
     * const client = AssinafyClient.fromConfig({
     *   api_key: process.env.ASSINAFY_API_KEY,
     *   account_id: process.env.ASSINAFY_ACCOUNT_ID,
     * });
     * ```
     */
    static fromConfig(config: ClientConfigInput): AssinafyClient {
        assertRecord(config, 'client config');
        const opts: AssinafyClientOptions = {};
        const apiKey = config.api_key ?? config.apiKey;
        const token = config.token ?? config.access_token ?? config.accessToken;
        const accountId = config.account_id ?? config.accountId;
        const baseUrl = config.base_url ?? config.baseUrl;
        const webhookSecret = config.webhook_secret ?? config.webhookSecret;
        if (apiKey !== undefined) opts.apiKey = apiKey;
        if (token !== undefined) opts.token = token;
        if (accountId !== undefined) opts.accountId = accountId;
        if (baseUrl !== undefined) opts.baseUrl = baseUrl;
        if (webhookSecret !== undefined) opts.webhookSecret = webhookSecret;
        if (config.timeout !== undefined) opts.timeout = config.timeout;
        const maxRetries = config.max_retries ?? config.maxRetries;
        if (maxRetries !== undefined) opts.maxRetries = maxRetries;
        if (config.logger !== undefined) opts.logger = config.logger;
        return new AssinafyClient(opts);
    }

    /**
     * Flagship helper: upload a document (PDF, DOC, DOCX or ODT), ensure each
     * signer exists, and open a
     * **virtual** signature assignment — the whole "send this
     * document for signature" flow in a single call.
     *
     * Sequence of API calls:
     * 1. `POST /accounts/{accountId}/documents` — upload the file
     *    ({@link DocumentResource.upload}).
     * 2. For each signer, reuse an existing signer by email or
     *    `POST /accounts/{accountId}/signers` to create one
     *    ({@link SignerResource.create} — idempotent by email).
     * 3. `POST /documents/{id}/assignments` with `method: 'virtual'` and the
     *    collected signer IDs ({@link AssignmentResource.create}).
     * 4. When `waitForReady` is not `false`, poll `GET /documents/{id}` until
     *    processing finishes; otherwise return the upload response immediately.
     *
     * @param options - Workflow options.
     * @param options.source - The PDF, DOC, DOCX or ODT file to upload, as a file path or in-memory
     * buffer (see {@link DocumentUploadSource}).
     * @param options.signers - Signers to request signatures from — at least one
     * is required. Each is `{ name, email?, whatsapp_phone_number? | phone?,
     * cpf? }`; a signer needs an email or a WhatsApp number to be
     * notified. Phone-only signers automatically use WhatsApp for verification
     * and notification, which requires a paid plan and incurs the channel cost;
     * signers with e-mail default to the e-mail channel.
     * @param options.message - Optional invitation message attached to the
     * assignment.
     * @param options.reminder - `daily` or `weekly` automatic e-mail reminders,
     * or `null`/omitted for none; see {@link AssignmentResource.create} for
     * timing, plan, cost, and stopping rules.
     * @param options.waitForReady - Wait for document processing before
     * returning. Defaults to `true`. Virtual assignments are created directly
     * from `uploaded`, `metadata_processing`, or `metadata_ready`, as allowed by
     * the API; only `collect` assignments require pre-rendered pages.
     * @param options.waitOptions - Optional `maxWaitMs` / `pollIntervalMs`
     * forwarded to {@link DocumentResource.waitUntilReady}.
     * @param options.expiresAt - Optional ISO-8601 assignment expiry. A date
     * ends at 23:59 UTC; a date-time without an offset is interpreted as UTC;
     * an explicit offset is honored.
     * @param options.copyReceivers - Optional existing signer IDs (not email
     * addresses) that receive a copy of the signed document.
     * @param options.accountId - Override the client's default account ID.
     * @returns `{ document, assignment, signer_ids }`. `document` is the
     * re-fetched {@link IDocumentDetailsResponse} when `waitForReady` (the
     * default), otherwise the {@link IDocumentUploadResponse} upload response;
     * `signer_ids` are the created/reused signer IDs in signer order:
     * ```jsonc
     * {
     *   "document": {
     *     "resource": "document",
     *     "id": "1000000000000000000000000001",
     *     "name": "contract.pdf",
     *     "status": "pending_signature",   // re-fetched after assignment when waitForReady is true
     *     "artifacts": { "original": "https://…", "thumbnail": "https://…" },
     *     "assignment": { "id": "1000000000000000000000000002" },  // the just-created assignment (same as the top-level `assignment` below)
     *     "pages": [
     *       { "id": "1000000000000000000000000003", "number": 1, "height": 1651, "width": 1275, "download_url": "https://…" }
     *     ]
     *   },
     *   "assignment": {
     *     "id": "1000000000000000000000000002",
     *     "method": "virtual",
     *     "sender_email": "sender@example.com",
     *     "message": "Please sign the attached agreement.",
     *     "expires_at": null,
     *     "signers": [
     *       { "id": "1000000000000000000000000004", "step": 1, "email": "ana@example.com", "full_name": "Ana Souza", "notified": true, "completed": false }
     *     ],
     *     "signing_urls": [
     *       { "signer_id": "1000000000000000000000000004", "url": "https://app.assinafy.com.br/sign/1000000000000000000000000001?email=ana%40example.com" }
     *     ]
     *   },
     *   "signer_ids": ["1000000000000000000000000004"]
     * }
     * ```
     * This workflow is not transactional. If any post-upload step fails, its
     * {@link AssinafyError} includes the uploaded `documentId`, accumulated
     * `signerIds`, and `assignmentId` (once created) in `context`; a
     * {@link ValidationError} also exposes them in `errors`. Inspect those IDs
     * before retrying. The SDK does not auto-delete successfully created data.
     *
     * @throws {ValidationError} If the workflow/options or a signer is invalid,
     * the upload is empty, an unsupported or mismatched file type, larger than
     * 25 MB, or `waitForReady` is
     * enabled and processing exceeds the {@link DocumentResource.waitUntilReady}
     * timeout.
     * @throws {ApiError} If any underlying API call is rejected — see the
     * `@throws` of {@link DocumentResource.upload}, {@link SignerResource.create},
     * {@link AssignmentResource.create}, and
     * {@link DocumentResource.waitUntilReady} for the per-step statuses.
     *
     * @example
     * ```ts
     * const { document, assignment, signer_ids } = await client.uploadAndRequestSignatures({
     *   source: { filePath: './contract.pdf' },
     *   signers: [
     *     { name: 'Ana Souza', email: 'ana@example.com' },
     *     { name: 'Bruno Lima', whatsapp_phone_number: '+5511999999999' },
     *   ],
     *   message: 'Please sign the attached agreement.',
     *   reminder: 'weekly',
     * });
     * console.log(document.status);          // usually 'pending_signature'
     * console.log(signer_ids.length);        // 2
     * console.log(assignment.signing_urls?.length); // one entry per notified signer; url is null for embedded or WhatsApp-only signers
     * ```
     */
    async uploadAndRequestSignatures(options: {
        source: DocumentUploadSource;
        signers: IUploadAndRequestSignaturesSigner[];
        message?: string;
        reminder?: AutomaticReminderFrequency | null;
        waitForReady?: boolean;
        waitOptions?: { maxWaitMs?: number; pollIntervalMs?: number };
        expiresAt?: string;
        copyReceivers?: string[];
        accountId?: string;
    }): Promise<IUploadAndRequestSignaturesResult> {
        assertRecord(options, 'upload and signature options');
        if (!Array.isArray(options.signers) || options.signers.length === 0) {
            throw new ValidationError('At least one signer is required');
        }
        if (options.waitOptions !== undefined) {
            validateDocumentWaitOptions(options.waitOptions);
        }
        if (options.waitForReady !== undefined && typeof options.waitForReady !== 'boolean') {
            throw new ValidationError('waitForReady must be a boolean');
        }
        if (options.message !== undefined && typeof options.message !== 'string') {
            throw new ValidationError('message must be a string');
        }
        assertAutomaticReminder(options.reminder);
        if (options.expiresAt !== undefined) assertExpirationDate(options.expiresAt, 'expiresAt');
        const copyReceivers = options.copyReceivers === undefined
            ? undefined
            : requireIdList(options.copyReceivers, 'copyReceivers');

        // Validate the complete workflow input before the document upload. A
        // bad later signer must not leave an otherwise avoidable orphaned
        // document (or a prefix of created signers) behind.
        const signerPayloads = Array.from(options.signers, toCreateSignerPayload);
        for (const payload of signerPayloads) {
            validateCreateSignerPayload(payload);
            validateWorkflowSignerContact(payload);
        }
        validateUniqueWorkflowSignerContacts(signerPayloads);

        this.logger.info('Starting upload + signature workflow', {
            signerCount: options.signers.length,
        });

        const uploadOpts: { accountId?: string } = {};
        if (options.accountId !== undefined) uploadOpts.accountId = options.accountId;

        const document = await this.documents.upload(options.source, uploadOpts);
        const waitForReady = options.waitForReady !== false;

        const signerIds: string[] = [];
        let assignmentId: string | undefined;
        try {
            const assignmentSigners: NonNullable<ICreateAssignmentPayload['signers']> = [];
            for (const payload of signerPayloads) {
                const created = await this.signers.create(payload, options.accountId);
                signerIds.push(created.id);
                assignmentSigners.push(
                    payload.email
                        ? { id: created.id }
                        : {
                            id: created.id,
                            verification_method: 'Whatsapp',
                            notification_methods: ['Whatsapp'],
                        },
                );
            }

            const assignmentPayload: ICreateAssignmentPayload = {
                method: 'virtual',
                signers: assignmentSigners,
            };
            if (options.message !== undefined) assignmentPayload.message = options.message;
            if (options.reminder !== undefined) assignmentPayload.reminder = options.reminder;
            if (options.expiresAt !== undefined) assignmentPayload.expires_at = options.expiresAt;
            if (copyReceivers !== undefined) assignmentPayload.copy_receivers = copyReceivers;

            const assignment = await this.assignments.create(document.id, assignmentPayload);
            assignmentId = assignment.id;

            // Virtual assignments are accepted while metadata is processing. Wait
            // only when the caller wants the rendered/current document back.
            let finalDocument: IUploadAndRequestSignaturesResult['document'] = document;
            if (waitForReady) {
                finalDocument = await this.documents.waitUntilReady(
                    document.id,
                    options.waitOptions,
                );
            }

            this.logger.info('Upload + signature workflow completed');

            return { document: finalDocument, assignment, signer_ids: signerIds };
        } catch (error) {
            const createdIds: Record<string, unknown> = {
                documentId: document.id,
                signerIds,
            };
            if (assignmentId !== undefined) createdIds['assignmentId'] = assignmentId;
            if (error instanceof ValidationError) Object.assign(error.errors, createdIds);
            if (error instanceof AssinafyError) Object.assign(error.context, createdIds);
            throw error;
        }
    }

    /**
     * Expose the underlying axios instance for advanced use cases: adding
     * interceptors, inspecting defaults, or calling endpoints not yet wrapped by
     * a resource.
     *
     * @returns The configured `AxiosInstance` — auth headers, base URL, timeout,
     * and the HTTP 429 retry interceptor are already applied. Automatic retries
     * are limited to read-safe `GET`, `HEAD`, `OPTIONS`, and `DELETE` requests;
     * `GET /sign` is excluded because it records that the assignment was viewed.
     * An `Idempotency-Key` opts a custom `POST` (never a `PUT` or `PATCH`) into SDK replay
     * only after the caller confirms that the target route deduplicates it.
     * Same-origin absolute URLs are supported; cross-origin requests are
     * rejected before dispatch, and credentials are removed from cross-origin
     * redirects. These checks run after your interceptors under axios's default
     * interceptor ordering (the other ordering is refused). Only axios's `http`
     * adapter follows redirects automatically; any other adapter gets
     * `maxRedirects: 0`. An adapter function, a `transformRequest` function or an
     * interceptor that undoes an SDK refusal is your own transport code. Use a
     * separate axios client for unrelated hosts.
     *
     * @example
     * ```ts
     * client.getAxiosInstance().interceptors.request.use((cfg) => {
     *   cfg.headers['X-Trace-Id'] = crypto.randomUUID();
     *   return cfg;
     * });
     * ```
     */
    getAxiosInstance(): AxiosInstance {
        return this.axiosInstance;
    }
}

function assertOptionalNonEmptyString(value: unknown, name: string): void {
    if (value !== undefined && (typeof value !== 'string' || !value.trim())) {
        throw new ValidationError(`${name} must be a non-empty string when provided`);
    }
}

function toCreateSignerPayload(signer: IUploadAndRequestSignaturesSigner): ICreateSignerPayload {
    assertRecord(signer, 'signer');
    const payload: ICreateSignerPayload = { full_name: signer.name };
    if (signer.email !== undefined) payload.email = signer.email;
    const phone = signer.whatsapp_phone_number ?? signer.phone;
    if (phone !== undefined) payload.whatsapp_phone_number = phone;
    if (signer.cpf !== undefined) payload.cpf = signer.cpf;
    return payload;
}

function validateWorkflowSignerContact(payload: ICreateSignerPayload): void {
    const phone = payload.whatsapp_phone_number;
    const hasEmail = typeof payload.email === 'string' && payload.email.trim().length > 0;
    const hasPhone = typeof phone === 'string' && phone.trim().length > 0;
    if (!hasEmail && !hasPhone) {
        throw new ValidationError(
            'uploadAndRequestSignatures requires each signer to have an email or WhatsApp number',
        );
    }
}

function validateUniqueWorkflowSignerContacts(payloads: ICreateSignerPayload[]): void {
    const emails = new Set<string>();
    const phones = new Set<string>();
    for (const payload of payloads) {
        if (payload.email != null) {
            const email = payload.email.toLowerCase();
            if (emails.has(email)) {
                throw new ValidationError('Signer email addresses must be unique');
            }
            emails.add(email);
        }
        // The number identifies only a signer without an email; others may share one.
        if (payload.email == null && payload.whatsapp_phone_number != null) {
            if (phones.has(payload.whatsapp_phone_number)) {
                throw new ValidationError('Signer WhatsApp numbers must be unique');
            }
            phones.add(payload.whatsapp_phone_number);
        }
    }
}

function normaliseBaseUrl(raw: string): string {
    if (typeof raw !== 'string' || raw.trim().length === 0) {
        throw new ValidationError('baseUrl must be a valid absolute URL');
    }
    let url: URL;
    try {
        url = new URL(raw);
    } catch {
        throw new ValidationError('baseUrl must be a valid absolute URL');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new ValidationError('baseUrl must use http or https');
    }
    // Every request on this transport carries the caller's `X-Api-Key` or
    // Bearer token, so plaintext HTTP to a remote host would put a
    // long-lived credential on the wire. Loopback stays allowed because that
    // is how local mock servers and the packed-consumer smoke test are driven.
    if (url.protocol === 'http:' && !isLoopbackHost(url.hostname)) {
        throw new ValidationError(
            'baseUrl must use https for a remote host; http is only allowed for localhost',
        );
    }
    if (url.username || url.password || raw.includes('?') || raw.includes('#')) {
        throw new ValidationError('baseUrl must not contain credentials, a query, or a fragment');
    }
    return url.href.replace(/\/+$/, '');
}

function isLoopbackHost(hostname: string): boolean {
    // `URL` keeps IPv6 hosts bracketed and lowercases the host already.
    const host = hostname.replace(/^\[|\]$/gu, '');
    return (
        host === 'localhost'
        || host === '::1'
        // The whole 127.0.0.0/8 block is loopback, not just 127.0.0.1.
        || /^127(?:\.\d{1,3}){3}$/u.test(host)
    );
}

type RetryableConfig = InternalAxiosRequestConfig & { _retryCount?: number };

function installCredentialOriginGuard(http: AxiosInstance, baseURL: string): void {
    const allowedOrigin = new URL(baseURL).origin;
    http.interceptors.request.use((config) => {
        let requestedOrigin: string;
        try {
            requestedOrigin = new URL(config.url ?? '', config.baseURL ?? baseURL).origin;
        } catch {
            throw new ValidationError('Request URL must be a valid HTTP(S) URL');
        }
        if (requestedOrigin !== allowedOrigin) {
            throw new ValidationError('Credentialed requests must use the configured API origin');
        }
        // Each of these sends the request to another socket while the URL's
        // origin still looks right.
        const routed = SOCKET_OVERRIDES.find((key) => config[key] != null);
        if (routed !== undefined) {
            throw new ValidationError(`Credentialed requests cannot set ${routed}`);
        }
        if (authorityOf(config.headers as unknown as Record<string, unknown>) !== '[]') {
            throw new ValidationError('Credentialed requests cannot set a Host or :authority header');
        }
        return config;
    });
}

const SOCKET_OVERRIDES = ['socketPath', 'transport', 'lookup'] as const;

/**
 * Retry HTTP 429 (Too Many Requests) responses a bounded number of times,
 * waiting for the server-provided `Retry-After` / `X-Rate-Limit-Reset` delay.
 * PUT is excluded even though HTTP defines it as idempotent: Assinafy also uses
 * PUT for actions that mutate credentials, record legal actions, and dispatch
 * notifications. `GET /sign` is also excluded because the operation records a
 * signer view. A caller can explicitly opt a `POST` into SDK retry with a
 * unique, non-empty `Idempotency-Key`, but must first confirm that the target
 * route deduplicates that key server-side. Otherwise a potentially
 * side-effecting 429 is returned immediately because the server may already
 * have accepted it. A wait longer than the retry cap is never shortened: the
 * 429 is returned at once, as is `FreePlanEmailLimitExceeded`, which no wait lifts.
 */
function installRateLimitRetry(http: AxiosInstance, maxRetries: number, logger: Logger): void {
    http.interceptors.response.use(
        (response) => response,
        async (error: unknown) => {
            if (!axios.isAxiosError(error) || error.response?.status !== 429 || !error.config) {
                throw error;
            }
            const config = error.config as RetryableConfig;
            if (!isRetryableRequest(config)) throw error;
            if ((error.response.data as { code?: unknown } | null)?.code === 'FreePlanEmailLimitExceeded') throw error;
            const attempt = (config._retryCount ?? 0) + 1;
            if (attempt > maxRetries) throw error;
            config._retryCount = attempt;

            const delayMs = nextRetryDelayMs(
                error.response.headers as Record<string, unknown>,
                attempt,
            );
            if (delayMs === undefined) throw error;
            logger.warn('Rate limited (429); retrying after delay', { attempt, maxRetries, delayMs });
            await delay(delayMs, undefined, { signal: config.signal as AbortSignal | undefined });
            return http(config);
        },
    );
}

function isRetryableRequest(config: InternalAxiosRequestConfig): boolean {
    const method = (config.method ?? 'GET').toUpperCase();
    if (method === 'GET') {
        if (!config.url) return false;
        try {
            const path = new URL(config.url, 'https://sdk.invalid').pathname.replace(/\/+$/u, '');
            return path !== '/sign' && path !== '/v1/sign';
        } catch {
            // An unparseable URL cannot be ruled out as a signer view.
            return false;
        }
    }
    // Only POST routes deduplicate an Idempotency-Key; PUT and PATCH change credentials, legal state and
    // notifications, so a key never opts them in.
    if (method === 'POST') {
        return Boolean(readHeader(config.headers as unknown as Record<string, unknown>, 'idempotency-key')?.trim());
    }
    return method === 'HEAD' || method === 'OPTIONS' || method === 'DELETE';
}
