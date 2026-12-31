import type { AxiosInstance } from 'axios';
import type {
    DocumentArtifactName,
    DocumentStatus,
    ICostEstimate,
    ICreateDocumentFromTemplateOptions,
    IHiddenSignersOptions,
    IDetachDocumentTagResponse,
    IDocumentActivity,
    IDocumentDetailsOptions,
    IDocumentDetailsResponse,
    IDocumentRenderOptions,
    IDocumentListItem,
    IDocumentListParams,
    IDocumentSearchParams,
    IDocumentListResponse,
    IDocumentStatusInfo,
    IDocumentUploadResponse,
    IDocumentVerification,
    IListParams,
    IPublicDocumentInfo,
    IRenameDocumentResponse,
    ISigningProgress,
    ISigner,
    ITag,
    ITemplateCostSigner,
    ITemplateSigner,
    Logger,
    PaginatedResult,
    ISendTokenResult,
} from '../types';
import { ApiError, ValidationError } from '../errors';
import {
    assertCreditCeiling,
    assertDocumentArtifactName,
    assertTimestamp,
    assertNonEmptyString,
    assertRecord,
    cleanListParams,
    expandParam,
    idempotencyConfig,
    optIns,
    isEmail,
    isPhoneNumber,
    requireIdList,
} from '../utils';
import { BaseResource } from './base';
import type { DocumentUploadSource } from './upload';
import { withoutCredentials } from '../support/transport';
import { hiddenSigners, projectSignerOptions } from './assignments';
import { TAG_EXPANSIONS, type TagExpansion } from './tags';

export type { DocumentUploadSource } from './upload';

/** Check polling limits before the combined workflow uploads a file. */
export function validateDocumentWaitOptions(
    options: { maxWaitMs?: number; pollIntervalMs?: number },
): void {
    assertRecord(options, 'wait options');
    if (options.maxWaitMs !== undefined) validateWaitOption(options.maxWaitMs, 'maxWaitMs');
    if (options.pollIntervalMs !== undefined) {
        validateWaitOption(options.pollIntervalMs, 'pollIntervalMs');
    }
}

const READY_STATUSES: ReadonlySet<DocumentStatus | string> = new Set([
    'metadata_ready',
    'pending_signature',
    'pending_identity_review',
    'certificating',
    'certificated',
]);

const FAILED_STATUSES: ReadonlySet<DocumentStatus | string> = new Set([
    'failed',
    'rejected_by_signer',
    'rejected_by_user',
    'expired',
]);

/** Options accepted by {@link DocumentResource.upload}. */
export interface IDocumentUploadOptions {
    /**
     * Display name for the document. Defaults to the uploaded file's own name.
     *
     * The source file's extension is appended when absent, so `'Service
     * agreement'` for `contract.pdf` is stored as `'Service agreement.pdf'`.
     * Accents are transliterated by the API (`'Contrato de Serviço'` →
     * `'Contrato de Servico.pdf'`).
     */
    name?: string;
    /**
     * File the document under a team: one the caller belongs to (an owner: any
     * team). Omitted or `null`: no team, visible to the whole workspace.
     */
    team_id?: string | null;
    /** Override the default account ID configured on the client. */
    accountId?: string;
    /** New per upload; a retry with the same key returns the first document instead of storing another. */
    idempotencyKey?: string;
}

export class DocumentResource extends BaseResource {
    private readonly publicHttp: AxiosInstance;

    constructor(
        http: AxiosInstance,
        defaultAccountId?: string,
        logger?: Logger,
        publicHttp?: AxiosInstance,
    ) {
        super(http, defaultAccountId, logger);
        this.publicHttp = withoutCredentials(publicHttp ?? http);
    }

    /**
     * Upload a file to the workspace (`POST /accounts/{accountId}/documents`).
     *
     * Accepts a PDF, or a Word or OpenDocument text file (`.doc`, `.docx`,
     * `.odt`), which the API converts to PDF; the stored name then ends in
     * `.pdf`. The SDK checks the extension and the content's leading bytes
     * before sending, and keeps the real extension in the multipart filename
     * because the API recognises a DOCX only by its `.docx` suffix.
     *
     * The document is created in `uploaded` status and progresses through the
     * lifecycle `uploading` → `uploaded` → `metadata_processing` →
     * `metadata_ready`, becoming usable once it reaches `metadata_ready`; use
     * {@link DocumentResource.waitUntilReady} to await that transition. Note
     * that {@link DocumentResource.rename} and {@link DocumentResource.delete}
     * return `400` while the document is still processing.
     *
     * @param source - The file to upload, as a file path or an in-memory buffer.
     * @param options - Display name, team and account override.
     * @param options.name - Multipart filename override; the API derives the
     * display name from it. The source file's extension is appended when absent.
     * @param options.team_id - Team to file the document under (sent as a
     * multipart field); `403 PlanRestricted` without the Teams feature.
     * @param options.accountId - Override the client's default workspace.
     * @param options.idempotencyKey - New for each document you mean to upload, sent as
     * `Idempotency-Key`. A retry with the same key returns the first document, and
     * lets the SDK replay a `429`.
     * @returns The created document, freshly uploaded (`status: 'uploaded'`,
     * empty `pages` until `metadata_ready`). Response shape:
     * ```jsonc
     * {
     *   "resource": "document",
     *   "id": "1000000000000000000000000001",
     *   "account_id": "acc_example",
     *   "template_id": null,
     *   "name": "Service agreement.pdf",
     *   "status": "uploaded",               // NOT metadata_processing yet
     *   "artifacts": { "original": "https://…/documents/10000000…/download/original" },
     *   "is_closed": false,
     *   "signing_url": "https://app.assinafy.com.br/sign/10000000…",
     *   "decline_reason": null,
     *   "declined_by": null,
     *   "tags": [],
     *   "team_id": null,                     // team the document is filed under
     *   "pages": [],                          // populated once metadata_ready
     *   "created_at": "2026-07-19T17:24:43Z",
     *   "updated_at": "2026-07-19T17:24:44Z"
     * }
     * ```
     * @throws {ValidationError} If the file is empty, its name does not end in
     * `.pdf`, `.doc`, `.docx` or `.odt`, its content does not start with that
     * format's signature, it exceeds 25 MB, `name` is blank, no account ID is
     * available, or the API returns no document ID.
     * @throws {ApiError} `400` for a password-protected PDF or one over 2,000
     * pages; `415` for content the API does not recognise as one of the
     * accepted formats; `409` with `code` `IdempotencyKeyInUse` while the first
     * upload with that key runs.
     * An unknown workspace returns `404`, as does a key whose document was deleted.
     *
     * @example
     * ```ts
     * await client.documents.upload({ filePath: './contract.pdf' });
     * await client.documents.upload({ filePath: './proposal.docx' });
     * await client.documents.upload(
     *   { buffer, fileName: 'contract.pdf' },
     *   { name: 'Service agreement' },
     * );
     * // → name is stored as 'Service agreement.pdf'
     * ```
     */
    async upload(
        source: DocumentUploadSource,
        options: IDocumentUploadOptions = {},
    ): Promise<IDocumentUploadResponse> {
        assertRecord(options, 'document upload options');
        const accountId = this.accountId(options.accountId);
        const config = idempotencyConfig(options.idempotencyKey);
        const document = await this.uploadFile<IDocumentUploadResponse>(
            `/accounts/${this.pathSegment(accountId, 'Account ID')}/documents`,
            source,
            options,
            {
                errorLabel: 'Document upload failed',
                missingId: 'Upload succeeded but no document ID was returned',
            },
            config,
        );

        this.logger.info('Document uploaded', { documentId: document.id });
        return document;
    }

    /**
     * List workspace documents
     * (`GET /accounts/{accountId}/documents`).
     *
     * The full listing: unlike {@link DocumentResource.search}, each item also
     * carries the expanded `assignment` (or `null`) and the rendered `pages`,
     * so prefer it when you need signing state or page geometry. Pagination
     * info (if any) is attached in `meta`.
     *
     * @param params - Filters and pagination: `status`; `envelope_id` (only
     * the documents of that envelope); `method` (`virtual` or `collect`);
     * `tags` (comma-separated IDs, all of which must match); `search`
     * (document name, signer name, or signer email); `sort` (`name` or
     * `updated_at`, ascending; prefix `-` for descending, `-updated_at` being
     * the default); `page`; and `per-page` (the server clamps this to 50
     * rather than rejecting a larger value).
     * @param accountId - Override the client's default account ID.
     * @returns Matching documents, with pagination in `meta`. Each item:
     * ```jsonc
     * {
     *   "id": "1000000000000000000000000008",
     *   "account_id": "acc_example",
     *   "template_id": null,
     *   "name": "sdk-smoke-rename-7b006e52.pdf",
     *   "status": "metadata_ready",
     *   "artifacts": {
     *     "original": "https://…/documents/10000000…/download/original",
     *     "thumbnail": "https://…/documents/10000000…/thumbnail"
     *   },
     *   "is_closed": false,
     *   "signing_url": "https://app.assinafy.com.br/sign/10000000…",
     *   "decline_reason": null,
     *   "declined_by": null,
     *   "tags": [],
     *   "team_id": null,                     // team the document is filed under
     *   "assignment": null,                  // an IAssignment once signatures are requested
     *   "pages": [
     *     {
     *       "id": "1000000000000000000000000009",
     *       "number": 1,
     *       "height": 1651,
     *       "width": 1275,
     *       "download_url": "https://…/documents/10000000…/pages/10000000…/download"
     *     }
     *   ],
     *   "created_at": "2026-07-19T14:56:54Z",
     *   "updated_at": "2026-07-19T14:56:56Z"
     * }
     * ```
     * @throws {ValidationError} For a missing workspace ID or malformed filters.
     * @throws {ApiError} `400` for invalid filters, `403` when a
     * role or OAuth scope refuses it; `404` if the workspace does not exist.
     *
     * @example
     * ```ts
     * const { data, meta } = await client.documents.list({
     *   status: 'pending_signature',
     *   method: 'virtual',
     *   'per-page': 50,
     * });
     * console.log(data[0]?.pages?.length, meta?.total);
     * ```
     */
    async list(params: IDocumentListParams = {}, accountId?: string): Promise<IDocumentListResponse> {
        const id = this.accountId(accountId);
        return this.callList<IDocumentListItem>('Failed to list documents', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/documents`, {
                params: cleanListParams(params),
            }),
        );
    }

    /**
     * Search workspace documents
     * (`GET /accounts/{accountId}/documents/search`).
     *
     * A lighter-weight alternative to {@link DocumentResource.list}: it returns
     * a compact representation with no expanded `assignment` or `pages`, so
     * prefer it for name lookups and pickers. With `expand: 'awaiting_certification'`,
     * a true flag means everyone signed but certification has yet to start.
     * The status is still `pending_signature` during that interval.
     *
     * @param params - `search`, `status` (several, comma-separated, match any),
     * `method`, `tags` (comma-separated IDs; documents having all of them),
     * `envelope_id` (only the documents of that envelope), `page`, `per-page`, and `sort` (`name` or `updated_at`,
     * ascending; prefix `-` for descending, `-updated_at` being the default).
     * @param params.expand - Pass `awaiting_certification` to include the flag.
     * @param accountId - Override the client's default account ID.
     * @returns Matching documents, with pagination in `meta`. Each item:
     * ```jsonc
     * {
     *   "id": "100000000000000000000000000a",
     *   "account_id": "100000000000000000000000000b",
     *   "template_id": null,
     *   "name": "Service agreement.pdf",
     *   "status": "pending_signature",
     *   "awaiting_certification": true,
     *   "artifacts": { "original": "https://…" },
     *   "is_closed": false,
     *   "signing_url": "https://…",
     *   "decline_reason": null,
     *   "declined_by": null,
     *   "tags": [],
     *   "team_id": null,                     // team the document is filed under
     *   "created_at": "2026-07-15T16:15:33Z",
     *   "updated_at": "2026-07-15T16:15:40Z"
     * }
     * ```
     * @throws {ValidationError} For a missing workspace ID or malformed filters.
     * @throws {ApiError} `400` for invalid filters, `403` when a
     * role or OAuth scope refuses it; `404` if the workspace does not exist.
     *
     * @example
     * ```ts
     * const { data, meta } = await client.documents.search({
     *   search: 'agreement',
     *   expand: 'awaiting_certification',
     *   status: 'pending_signature',
     *   'per-page': 20,
     * });
     * ```
     */
    async search(
        params: IDocumentSearchParams = {},
        accountId?: string,
    ): Promise<IDocumentListResponse> {
        const id = this.accountId(accountId);
        return this.callList<IDocumentListItem>('Failed to search documents', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/documents/search`, {
                params: cleanListParams(params),
            }),
        );
    }

    /**
     * Rename a document (`PATCH /documents/{documentId}`).
     *
     * Only valid while the document is still renameable: the API returns `400`
     * ("Document cannot be renamed after the signature process has started")
     * both once signing has begun **and** while the document is still in
     * `metadata_processing` immediately after upload. Await
     * {@link DocumentResource.waitUntilReady} before renaming a fresh upload.
     *
     * To set a name at upload time instead, pass `name` to
     * {@link DocumentResource.upload} — that avoids the extra round-trip and
     * the processing race entirely.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "name": "Service agreement.pdf"
     * }
     * ```
     *
     * @param documentId - The document to rename.
     * @param name - The new display name (max 255 chars), e.g.
     * `'Service agreement.pdf'`. The API removes diacritics and replaces
     * unsupported characters with dashes.
     * @returns The updated document. `pages` and `assignment` are optional on
     * this response; call {@link DocumentResource.details} when they are
     * required:
     * ```jsonc
     * {
     *   "resource": "document",
     *   "id": "1000000000000000000000000001",
     *   "account_id": "acc_example",
     *   "template_id": null,
     *   "name": "Service agreement.pdf",
     *   "status": "metadata_ready",
     *   "artifacts": { "original": "https://…/download/original" },
     *   "signing_url": "https://…/sign/10000000…",
     *   "is_closed": false,
     *   "decline_reason": null,
     *   "declined_by": null,
     *   "tags": [],
     *   "team_id": null,                     // team the document is filed under
     *   "created_at": "2026-07-19T17:24:43Z",
     *   "updated_at": "2026-07-19T17:24:46Z"
     * }
     * ```
     * @throws {ValidationError} If `documentId` or `name` is missing.
     * @throws {ApiError} `400` if the document is processing or already in
     * signing; `404` if it does not exist.
     *
     * @example
     * ```ts
     * const doc = await client.documents.upload({ filePath: './c.pdf' });
     * await client.documents.waitUntilReady(doc.id);   // else 400
     * await client.documents.rename(doc.id, 'Service agreement.pdf');
     * ```
     */
    async rename(documentId: string, name: string): Promise<IRenameDocumentResponse> {
        const id = this.requireId(documentId, 'Document ID');
        const newName = this.requireId(name, 'Name');
        if ([...newName].length > 255) {
            throw new ValidationError('Name must not exceed 255 characters');
        }
        this.logger.info('Renaming document', { documentId: id });
        return this.call('Failed to rename document', () =>
            this.http.patch(`/documents/${this.pathSegment(id, 'Document ID')}`, {
                name: newName,
            }),
        );
    }

    /**
     * Get document details (`GET /documents/{documentId}`).
     *
     * The full single-document view, including the embedded `assignment` (or
     * `null`), rendered `pages`, and `artifacts`. `decline_reason` is returned
     * only when the access token belongs to the document creator.
     *
     * `expand: ['envelope_id']` adds the envelope the document is in and
     * `expand: ['envelope']` its `{ id, name }` (each `null` outside one).
     *
     * @param documentId - The document to fetch.
     * @param options - `expand`: `envelope_id` and/or `envelope`.
     * @returns The document. Response shape (once `metadata_ready`):
     * ```jsonc
     * {
     *   "resource": "document",
     *   "id": "1000000000000000000000000001",
     *   "account_id": "acc_example",
     *   "template_id": null,
     *   "name": "service-agreement.pdf",
     *   "status": "metadata_ready",
     *   "artifacts": {
     *     "original": "https://…/documents/10000000…/download/original",
     *     "thumbnail": "https://…/documents/10000000…/thumbnail"
     *   },
     *   "is_closed": false,
     *   "signing_url": "https://app.assinafy.com.br/sign/10000000…",
     *   "decline_reason": null,
     *   "declined_by": null,
     *   "tags": [],
     *   "team_id": null,                     // team the document is filed under
     *   "assignment": null,
     *   "pages": [
     *     {
     *       "id": "1000000000000000000000000003",
     *       "number": 1,
     *       "height": 1651,
     *       "width": 1275,
     *       "download_url": "https://…/documents/10000000…/pages/10000000…/download"
     *     }
     *   ],
     *   "has_contract": false,
     *   "envelope_id": null,                          // with expand: ['envelope_id']
     *   "envelope": null,                             // with expand: ['envelope']
     *   "created_at": "2026-07-19T17:24:43Z",
     *   "updated_at": "2026-07-19T17:24:46Z"
     * }
     * ```
     * @throws {ValidationError} If `documentId` is missing or `expand` is unknown.
     * @throws {ApiError} `403` when a role or OAuth scope refuses it, `404` if the
     * document does not exist.
     *
     * @example
     * ```ts
     * const doc = await client.documents.details('1000000000000000000000000001', {
     *   expand: ['envelope'],
     * });
     * console.log(doc.status, doc.envelope?.name);
     * ```
     */
    async details(
        documentId: string,
        options: IDocumentDetailsOptions = {},
    ): Promise<IDocumentDetailsResponse> {
        const id = this.requireId(documentId, 'Document ID');
        return this.fetchDetails(id, undefined, options);
    }

    private fetchDetails(
        id: string,
        signal?: AbortSignal,
        options: IDocumentDetailsOptions = {},
    ): Promise<IDocumentDetailsResponse> {
        assertRecord(options, 'document details options');
        const params = expandParam(options.expand, DETAIL_EXPANSIONS);
        const config: { signal?: AbortSignal; params?: { expand?: string } } = {};
        if (signal) config.signal = signal;
        if (params.expand) config.params = params;
        return this.call('Failed to fetch document details', () =>
            this.http.get(`/documents/${this.pathSegment(id, 'Document ID')}`, config),
        );
    }

    /**
     * Alias for {@link DocumentResource.details}
     * (`GET /documents/{documentId}`).
     *
     * @param documentId - The document to fetch.
     * @param options - `expand`, as on {@link DocumentResource.details}.
     * @returns The document details (see {@link DocumentResource.details} for
     * the response shape).
     * @throws {ValidationError} If `documentId` is missing.
     * @throws {ApiError} `403` or `404`, as on {@link DocumentResource.details}.
     *
     * @example
     * ```ts
     * const doc = await client.documents.get('1000000000000000000000000001');
     * ```
     */
    async get(documentId: string, options: IDocumentDetailsOptions = {}): Promise<IDocumentDetailsResponse> {
        return this.details(documentId, options);
    }

    /**
     * Poll {@link DocumentResource.details} until the document reaches a ready
     * status (`metadata_ready`, `pending_signature`, `pending_identity_review`,
     * `certificating` or `certificated`),
     * throwing on a terminal failure status or timeout.
     *
     * Transient errors are tolerated — a `5xx` or `429` is retried on the next
     * poll — but a non-retryable `4xx` (bad key, wrong account, deleted
     * document) is surfaced immediately rather than masked as a timeout.
     *
     * @param documentId - The document to wait on.
     * @param options - `maxWaitMs` (default `30_000`) and `pollIntervalMs`
     * (default `2_000`).
     * @param options.maxWaitMs - Finite non-negative wait budget in milliseconds; default `30_000`.
     * @param options.pollIntervalMs - Finite positive polling interval in milliseconds; default `2_000`.
     * @returns The document details once it reaches a ready status (see
     * {@link DocumentResource.details} for the shape).
     * @throws {ValidationError} If `documentId` is missing, the document enters
     * a terminal failure status (`failed`, `rejected_by_signer`,
     * `rejected_by_user`, `expired` — message
     * `Document processing failed with status: <status>`), or the wait times
     * out (`Timeout waiting for document to be ready`).
     * @throws {ApiError} On a non-retryable `4xx`, or a `429` whose `Retry-After`
     * passes the deadline.
     *
     * @example
     * ```ts
     * const doc = await client.documents.upload({ filePath: './c.pdf' });
     * const ready = await client.documents.waitUntilReady(doc.id, {
     *   maxWaitMs: 60_000,
     *   pollIntervalMs: 3_000,
     * });
     * console.log(ready.status); // 'metadata_ready'
     * ```
     */
    async waitUntilReady(
        documentId: string,
        options: { maxWaitMs?: number; pollIntervalMs?: number } = {},
    ): Promise<IDocumentDetailsResponse> {
        validateDocumentWaitOptions(options);
        const id = this.requireId(documentId, 'Document ID');
        const maxWaitMs = options.maxWaitMs ?? 30_000;
        const pollIntervalMs = options.pollIntervalMs ?? 2_000;
        const start = Date.now();
        let attempts = 0;

        this.logger.info('Waiting for document to be ready', { documentId: id, maxWaitMs });

        while (Date.now() - start < maxWaitMs) {
            attempts++;
            let waitMs = pollIntervalMs;
            try {
                const remainingMs = maxWaitMs - (Date.now() - start);
                const requestTimeoutMs = Math.min(Math.max(Math.ceil(remainingMs), 1), 2_147_483_647);
                const details = await this.fetchDetails(id, AbortSignal.timeout(requestTimeoutMs));
                const status = details.status ?? 'unknown';
                this.logger.debug('Document status check', { attempts, status });

                if (READY_STATUSES.has(status)) return details;
                if (FAILED_STATUSES.has(status)) {
                    throw new ValidationError(`Document processing failed with status: ${status}`, {
                        status,
                    });
                }
            } catch (err) {
                if (err instanceof ValidationError) throw err;
                // Only transient failures are worth another poll. A 4xx (bad key,
                // wrong account, deleted document) will never resolve by waiting,
                // so surface it now instead of masking it as a timeout. A 429 is
                // transient: poll again after the wait it asks for, or surface it
                // when that wait passes the deadline.
                if (err instanceof ApiError && err.statusCode < 500) {
                    const hintMs = (err.rateLimit?.retryAfter ?? 0) * 1000;
                    if (err.statusCode !== 429 || hintMs > maxWaitMs - (Date.now() - start)) throw err;
                    waitMs = Math.max(waitMs, hintMs);
                }
                this.logger.warn('Error checking document status', {
                    error: err instanceof Error ? err.message : String(err),
                });
            }
            const remainingAfterRequestMs = maxWaitMs - (Date.now() - start);
            if (remainingAfterRequestMs <= 0) break;
            await sleep(Math.min(waitMs, remainingAfterRequestMs));
        }

        throw new ValidationError('Timeout waiting for document to be ready', {
            documentId: id,
            attempts,
        });
    }

    /**
     * Download a document artifact as raw bytes
     * (`GET /documents/{documentId}/download/{artifactName}`).
     *
     * @param documentId - The document to download from.
     * @param artifactName - Which artifact to fetch: `original`,
     * `certificated` (the default — the signed PDF), `certificate-page`,
     * `pades`, or `bundle` (ZIP). `pades` exists only when the document had a
     * Digital Certificate signer. `bundle` contains the original, certificated,
     * and certificate-page artifacts, plus PAdES when present.
     * @returns A {@link Buffer} containing the raw PDF or ZIP bytes.
     * @throws {ValidationError} If `documentId` is missing.
     * @throws {ApiError} `404` if the document or artifact does not exist (e.g.
     * requesting `certificated` before signing completes).
     *
     * @example
     * ```ts
     * const pdf = await client.documents.download('doc-1'); // signed PDF
     * const original = await client.documents.download('doc-1', 'original');
     * const pades = await client.documents.download('doc-1', 'pades');
     * await fs.promises.writeFile('signed.pdf', pdf);
     * ```
     */
    async download(
        documentId: string,
        artifactName: DocumentArtifactName = 'certificated',
    ): Promise<Buffer> {
        const id = this.requireId(documentId, 'Document ID');
        assertDocumentArtifactName(artifactName);
        return this.callBinary('Failed to download document', () =>
            this.http.get<ArrayBuffer>(
                `/documents/${this.pathSegment(id, 'Document ID')}/download/${this.pathSegment(artifactName, 'Artifact name')}`,
                { responseType: 'arraybuffer' },
            ),
        );
    }

    /**
     * Download the document thumbnail image
     * (`GET /documents/{documentId}/thumbnail`).
     *
     * `artifact: 'certificated'` renders it as it is in the signed document.
     *
     * @param documentId - The document whose thumbnail to fetch.
     * @param options - `artifact: 'certificated'` for the signed render.
     * @returns A {@link Buffer} of the thumbnail image bytes (`image/*`).
     * @throws {ValidationError} If `documentId` is missing or `artifact` is unknown.
     * @throws {ApiError} `404` if the document, its thumbnail, or (with
     * `certificated`) its certification does not exist; `503` while the signed
     * render is still being produced — wait `rateLimit.retryAfter` seconds.
     *
     * @example
     * ```ts
     * const thumb = await client.documents.thumbnail('doc-1');
     * await fs.promises.writeFile('thumb.jpg', thumb);
     * ```
     */
    async thumbnail(documentId: string, options: IDocumentRenderOptions = {}): Promise<Buffer> {
        const id = this.requireId(documentId, 'Document ID');
        const config = renderConfig(options);
        return this.callBinary('Failed to download document thumbnail', () =>
            this.http.get<ArrayBuffer>(`/documents/${this.pathSegment(id, 'Document ID')}/thumbnail`, config),
        );
    }

    /**
     * Download a single rendered page image
     * (`GET /documents/{documentId}/pages/{pageId}/download`).
     *
     * The `pageId` comes from a page's `id` in {@link DocumentResource.details}
     * or {@link DocumentResource.list} (`pages[].id`). `artifact: 'certificated'`
     * renders the page as it is in the signed document.
     *
     * @param documentId - The document the page belongs to.
     * @param pageId - The page to download.
     * @param options - `artifact: 'certificated'` for the signed render.
     * @returns A {@link Buffer} of the page image bytes (`image/*`).
     * @throws {ValidationError} If `documentId` or `pageId` is missing, or `artifact` is unknown.
     * @throws {ApiError} `404` if the document or page does not exist (or, with
     * `certificated`, is not certified); `503` while the signed render is pending.
     *
     * @example
     * ```ts
     * const doc = await client.documents.details('doc-1');
     * const page = await client.documents.downloadPage('doc-1', doc.pages[0].id);
     * await fs.promises.writeFile('page-1.jpg', page);
     * ```
     */
    async downloadPage(
        documentId: string,
        pageId: string,
        options: IDocumentRenderOptions = {},
    ): Promise<Buffer> {
        const docId = this.requireId(documentId, 'Document ID');
        const pid = this.requireId(pageId, 'Page ID');
        const config = renderConfig(options);
        return this.callBinary('Failed to download page', () =>
            this.http.get<ArrayBuffer>(
                `/documents/${this.pathSegment(docId, 'Document ID')}/pages/${this.pathSegment(pid, 'Page ID')}/download`,
                config,
            ),
        );
    }

    /**
     * Fetch a page of the document activity log
     * (`GET /documents/{documentId}/activities`).
     *
     * Production returns 20 entries per page by default, newest first. Request
     * later pages explicitly; a page past the end returns `[]`. A response
     * without pagination is the full log. This method
     * preserves its array return type; use {@link DocumentResource.listActivities}
     * for pagination metadata. Normalises an absent body to `[]`.
     *
     * @param documentId - The document whose activity log to fetch.
     * @param params - Optional pagination and sorting parameters.
     * @param params.page - Page number, starting at 1.
     * @param params.per-page - Entries per page (default 20, at most 50; a larger value answers 50).
     * @param params.per_page - Alias for `per-page`; explicit `per-page` wins.
     * @param params.sort - `-id` (default, newest first) or `id` (oldest first).
     * @returns The requested page of activity entries, or `[]`:
     * ```jsonc
     * [
     *   {
     *     "id": 15272,
     *     "event": "document_metadata_ready",
     *     "message": "Documento processado.",
     *     "payload": [],
     *     "origin": null,                    // system event
     *     "created_at": "2026-07-19T14:56:56Z"
     *   },
     *   {
     *     "id": 15271,
     *     "event": "document_uploaded",
     *     "message": "Documento criado.",
     *     "payload": [],
     *     "origin": { "ip": "192.0.2.10", "user-agent": "assinafy-webforms-java-client-sdk" },
     *     "created_at": "2026-07-19T14:56:55Z"
     *   }
     * ]
     * ```
     * @throws {ValidationError} If `documentId` is missing or invalid, or `params` is not an object.
     * @throws {ApiError} `401` for invalid credentials; `403` when a role or
     * OAuth scope refuses it; `404` if the document is not in the workspace;
     * `500` for a server error.
     *
     * @example
     * ```ts
     * const events = await client.documents.activities('doc-1', {
     *   page: 2, 'per-page': 50, sort: 'id',
     * });
     * console.log(events.map((e) => e.event));
     * ```
     */
    async activities(documentId: string, params: IListParams = {}): Promise<IDocumentActivity[]> {
        return (await this.listActivities(documentId, params)).data;
    }

    /**
     * Fetch document activities with pagination metadata
     * (`GET /documents/{documentId}/activities`).
     *
     * Production defaults to 20 entries, newest first. `meta` comes from the
     * `X-Pagination-*` headers; use `last_page` to request the remaining pages.
     * A response without pagination headers is the full log, without `meta`:
     * process it once.
     * Normalises an absent body to an empty list. Makes exactly one request.
     *
     * @param documentId - The document whose activity log to fetch.
     * @param params - Optional pagination and sorting parameters.
     * @param params.page - Page number, starting at 1.
     * @param params.per-page - Entries per page (default 20, at most 50; a larger value answers 50).
     * @param params.per_page - Alias for `per-page`; explicit `per-page` wins.
     * @param params.sort - `-id` (default, newest first) or `id` (oldest first).
     * @returns Activity entries and pagination metadata when the server supplies it:
     * ```jsonc
     * {
     *   "data": [{
     *     "id": 15271,
     *     "event": "document_uploaded",
     *     "message": "Documento criado.",
     *     "payload": [],
     *     "origin": null,
     *     "created_at": "2026-07-19T14:56:55Z"
     *   }],
     *   "meta": { "current_page": 2, "per_page": 20, "total": 21, "last_page": 2 }
     * }
     * ```
     * @throws {ValidationError} If `documentId` is missing or invalid, or `params` is not an object.
     * @throws {ApiError} `401` for invalid credentials; `403` when a role or
     * OAuth scope refuses it; `404` if the document is not in the workspace;
     * `500` for a server error.
     * @example
     * ```ts
     * const { data, meta } = await client.documents.listActivities('doc-1', { page: 2 });
     * console.log(data, meta?.total);
     * ```
     */
    async listActivities(
        documentId: string,
        params: IListParams = {},
    ): Promise<PaginatedResult<IDocumentActivity>> {
        const id = this.requireId(documentId, 'Document ID');
        return this.callList<IDocumentActivity>(
            'Failed to fetch document activities',
            () => this.http.get(`/documents/${this.pathSegment(id, 'Document ID')}/activities`, {
                params: cleanListParams(params),
            }),
            true,
        );
    }

    /**
     * Delete a document (`DELETE /documents/{documentId}`).
     *
     * Only documents in a deletable status can be removed — the API returns
     * `400` while the document is still `uploading` / `metadata_processing`
     * (await {@link DocumentResource.waitUntilReady} first) or once it has been
     * certificated, or once everyone has signed and it awaits its certificate.
     * Deleting a `pending_signature` or `pending_identity_review`
     * document first cancels it exactly as {@link DocumentResource.cancel}
     * does — signers, copy receivers, watchers and owner are told — then deletes it; use `cancel()` to
     * keep the document. A document of an envelope with an open document
     * cannot be deleted on its own: cancel the envelope.
     *
     * @param documentId - The document to delete.
     * @param options - Optional deletion guard.
     * @param options.unassigned_only - Set true to refuse deletion if an assignment exists.
     * A pending scheduled send does not count as an assignment. Cancel it separately first.
     * @returns Nothing. The SDK discards the acknowledgement (`data: []`).
     * @throws {ValidationError} If the ID is missing or the guard is not a boolean.
     * @throws {ApiError} `400` if the document is not in a deletable status;
     * `403` when a role or OAuth scope refuses it; `404` if it does not exist;
     * `409` for `EnvelopeOpen` or `DocumentAssigned` when the guard prevents deletion.
     *
     * @example
     * ```ts
     * await client.documents.delete('doc-1', { unassigned_only: true });
     * ```
     */
    async delete(documentId: string, options: { unassigned_only?: boolean } = {}): Promise<void> {
        assertRecord(options, 'document delete options');
        const { unassigned_only } = options;
        if (unassigned_only !== undefined && typeof unassigned_only !== 'boolean') {
            throw new ValidationError('unassigned_only must be a boolean');
        }
        const config = unassigned_only === undefined ? undefined : { params: { unassigned_only } };
        return this.callVoid('Failed to delete document', () =>
            this.http.delete(`/documents/${this.pathSegment(documentId, 'Document ID')}`, config),
        );
    }

    /**
     * Cancel a document and keep it (`PUT /documents/{documentId}/cancel`).
     *
     * Only a document out for signature (`pending_signature`) or held for an
     * identity review (`pending_identity_review`) can be cancelled. It moves to
     * `rejected_by_user`; its signers and owner are told and the cancellation
     * is recorded, while the document, its files and its history stay. Once
     * every signer has signed it can be cancelled only while an identity review
     * is pending. A document of an open envelope is cancelled with
     * {@link EnvelopeResource.cancel} or taken out with
     * {@link EnvelopeResource.removeDocument}, which also keeps it.
     *
     * Not retried automatically: it notifies people.
     *
     * @param documentId - The document to cancel.
     * @returns The cancelled document, without `pages` or `assignment` (read them
     * with {@link DocumentResource.details}):
     * ```jsonc
     * {
     *   "resource": "document",
     *   "id": "1000000000000000000000000001",
     *   "account_id": "acc_example",
     *   "template_id": null,
     *   "name": "Service agreement.pdf",
     *   "status": "rejected_by_user",
     *   "artifacts": { "original": "https://…/download/original" },
     *   "is_closed": true,
     *   "decline_reason": null,
     *   "declined_by": null,
     *   "tags": [],
     *   "team_id": null,                     // team the document is filed under
     *   "created_at": "2026-07-19T17:24:43Z",
     *   "updated_at": "2026-07-20T09:02:11Z"
     * }
     * ```
     * @throws {ValidationError} If `documentId` is missing or not a single path
     * segment.
     * @throws {ApiError} `400` when the document is not `pending_signature` or
     * `pending_identity_review`; `403` when a role or OAuth scope
     * (`documents:write`) refuses it; `404` if it does not exist; `409` with
     * `code` `EnvelopeOpen` for a document of an open envelope, or
     * `DocumentClosed` once every signer has signed and no identity review is pending.
     *
     * @example
     * ```ts
     * const cancelled = await client.documents.cancel('1000000000000000000000000001');
     * console.log(cancelled.status); // 'rejected_by_user'
     * ```
     */
    async cancel(documentId: string): Promise<IRenameDocumentResponse> {
        const id = this.requireId(documentId, 'Document ID');
        this.logger.info('Cancelling document');
        return this.call('Failed to cancel document', () =>
            this.http.put(`/documents/${this.pathSegment(id, 'Document ID')}/cancel`),
        );
    }

    /**
     * List the tags attached to a document
     * (`GET /accounts/{accountId}/documents/{documentId}/tags`).
     *
     * @param documentId - The document whose tags to list.
     * @param accountId - Override the client's default account ID.
     * @param options - `expand`: usage details to include, as in `tags.list()`
     * (`in_use`, `documents_count`, `templates_count`, `default_for_templates_count`).
     * @returns The attached tags:
     * ```jsonc
     * [
     *   {
     *     "resource": "tag",
     *     "id": "100000000000000000000000000c",
     *     "name": "urgent",
     *     "color": "ff8800",
     *     "created_at": "2026-07-18T19:09:03Z",
     *     "updated_at": "2026-07-18T19:09:03Z"
     *   }
     * ]
     * ```
     * @throws {ValidationError} If `documentId` is missing, `expand` names another
     * detail, or no account ID is available.
     * @throws {ApiError} `404` for an unknown workspace or document.
     *
     * @example
     * ```ts
     * const tags = await client.documents.listTags('doc-1');
     * const counted = await client.documents.listTags('doc-1', undefined, { expand: ['documents_count'] });
     * ```
     */
    async listTags(
        documentId: string,
        accountId?: string,
        options: { expand?: TagExpansion[] } = {},
    ): Promise<ITag[]> {
        assertRecord(options, 'document tag options');
        const params = expandParam(options.expand, TAG_EXPANSIONS);
        const accId = this.accountId(accountId);
        const docId = this.requireId(documentId, 'Document ID');
        return this.call('Failed to list document tags', () =>
            this.http.get(
                `/accounts/${this.pathSegment(accId, 'Account ID')}/documents/${this.pathSegment(docId, 'Document ID')}/tags`,
                { params },
            ),
        );
    }

    /**
     * Replace the document's tag set
     * (`PUT /accounts/{accountId}/documents/{documentId}/tags`).
     *
     * `tags` is an array of tag **names**. Each finds the workspace tag of that
     * name, ignoring case, accents and extra spaces, or creates it. An ID is read
     * as a name too, so sending one creates a tag called after it. An empty array
     * detaches all tags. This overwrites the existing set: use
     * {@link DocumentResource.addTags} to append.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "tags": [
     *     "Contracts"
     *   ]
     * }
     * ```
     *
     * @param documentId - The document to retag.
     * @param tags - The complete desired set of tag names, up to 64 characters each (`[]` clears all).
     * @param accountId - Override the client's default account ID.
     * @returns The document's tags after the replace:
     * ```jsonc
     * [
     *   { "resource": "tag", "id": "10000000…", "name": "signed", "color": null,
     *     "created_at": "2026-07-18T19:09:03Z", "updated_at": "2026-07-18T19:09:03Z" }
     * ]
     * ```
     * @throws {ValidationError} If `tags` is not an array, `documentId` is
     * missing, or no account ID is available.
     * @throws {ApiError} `400` for an invalid name or more than 1,000 names, `404` for an unknown workspace
     * or document, `409` while another request changes the document's tags.
     *
     * @example
     * ```ts
     * await client.documents.replaceTags('doc-1', ['Signed', 'Archived']);
     * await client.documents.replaceTags('doc-1', []); // detach all
     * ```
     */
    async replaceTags(documentId: string, tags: string[], accountId?: string): Promise<ITag[]> {
        const accId = this.accountId(accountId);
        const docId = this.requireId(documentId, 'Document ID');
        const names = requireIdList(tags, 'tags');
        return this.call('Failed to replace document tags', () =>
            this.http.put(
                `/accounts/${this.pathSegment(accId, 'Account ID')}/documents/${this.pathSegment(docId, 'Document ID')}/tags`,
                { tags: names },
            ),
        );
    }

    /**
     * Attach additional tags without removing existing ones
     * (`POST /accounts/{accountId}/documents/{documentId}/tags`).
     *
     * `tags` is a non-empty array of tag **names**, resolved or created as in
     * {@link DocumentResource.replaceTags}, which replaces the whole set
     * instead. Attaching a tag already present changes nothing.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "tags": [
     *     "Contracts"
     *   ]
     * }
     * ```
     *
     * @param documentId - The document to tag.
     * @param tags - Tag names to attach (must be non-empty).
     * @param accountId - Override the client's default account ID.
     * @returns The document's tags after the attach:
     * ```jsonc
     * [
     *   { "resource": "tag", "id": "10000000…", "name": "urgent", "color": null,
     *     "created_at": "2026-07-18T19:09:03Z", "updated_at": "2026-07-18T19:09:03Z" }
     * ]
     * ```
     * @throws {ValidationError} If `tags` is empty or not an array,
     * `documentId` is missing, or no account ID is available.
     * @throws {ApiError} `400` for an invalid name or more than 1,000 names, `404` for an unknown workspace
     * or document, `409` while another request changes the document's tags.
     *
     * @example
     * ```ts
     * await client.documents.addTags('doc-1', ['Urgent']);
     * ```
     */
    async addTags(documentId: string, tags: string[], accountId?: string): Promise<ITag[]> {
        const accId = this.accountId(accountId);
        const docId = this.requireId(documentId, 'Document ID');
        const names = requireIdList(tags, 'tags');
        if (!names.length) throw new ValidationError('tags must not be empty');
        return this.call('Failed to add document tags', () =>
            this.http.post(
                `/accounts/${this.pathSegment(accId, 'Account ID')}/documents/${this.pathSegment(docId, 'Document ID')}/tags`,
                { tags: names },
            ),
        );
    }

    /**
     * Detach a single tag from a document
     * (`DELETE /accounts/{accountId}/documents/{documentId}/tags/{tagId}`).
     *
     * Removes the association only — the workspace tag itself is not deleted.
     * Unlike {@link DocumentResource.addTags} and
     * {@link DocumentResource.replaceTags}, this takes the tag's **ID**, which
     * they return.
     *
     * @param documentId - The document to detach from.
     * @param tagId - The ID of the tag to detach.
     * @param accountId - Override the client's default account ID.
     * @returns `{ detached: true }`, also when the tag was not attached.
     * @throws {ValidationError} If `documentId` or `tagId` is missing, or no
     * account ID is available.
     * @throws {ApiError} If the API rejects the request.
     *
     * @example
     * ```ts
     * const { detached } = await client.documents.detachTag('doc-1', 'tag-1');
     * ```
     */
    async detachTag(
        documentId: string,
        tagId: string,
        accountId?: string,
    ): Promise<IDetachDocumentTagResponse> {
        const accId = this.accountId(accountId);
        const docId = this.requireId(documentId, 'Document ID');
        const tid = this.requireId(tagId, 'Tag ID');
        return this.call('Failed to detach document tag', () =>
            this.http.delete(
                `/accounts/${this.pathSegment(accId, 'Account ID')}/documents/${this.pathSegment(docId, 'Document ID')}/tags/${this.pathSegment(tid, 'Tag ID')}`,
            ),
        );
    }

    /**
     * Create a document from a template
     * (`POST /accounts/{accountId}/templates/{templateId}/documents`).
     *
     * Instantiates the template, binding each role to a signer, and returns the
     * new document. The request body is `{ signers, ...options }` — `signers`
     * maps every template `role_id` to an existing signer `id` or an `email`.
     * An email entry needs a non-blank `name`, even when the email matches an
     * existing account signer (the API answers `400 "Name is required."`
     * otherwise). The API can create a separate contact if the signer supplied
     * the address during data confirmation. A reused contact keeps its own
     * WhatsApp number. Assign a different contact to each signing role, even
     * for distinct capacities. A signer can also receive a copy.
     * `id` wins when both are present. Options may add `name`, `message`, `expires_at`,
     * `editor_fields`, tag names in `tags` (unknown names are created
     * automatically), and a `max_total_credits` ceiling.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "signers": [
     *     {
     *       "role_id": "signing_role_example",
     *       "email": "signer@example.com",
     *       "name": "Example Signer",
     *       "whatsapp_phone_number": "+15555550100",
     *       "verification_method": "Email",
     *       "notification_methods": [
     *         "Email"
     *       ],
     *       "step": 1
     *     }
     *   ],
     *   "name": "Service agreement.pdf",
     *   "message": "Please sign this document.",
     *   "expires_at": "2027-12-31T23:59:59Z",
     *   "editor_fields": [
     *     {
     *       "field_id": "editor_field_example",
     *       "value": "Example Company"
     *     }
     *   ],
     *   "tags": [
     *     "Contracts"
     *   ],
     *   "require_signature_image": true,
     *   "hide_signers": true,
     *   "hide_signer_count": true,
     *   "max_total_credits": 5
     * }
     * ```
     *
     * @param templateId - The template to instantiate.
     * @param signers - Role-to-signer bindings (each with `role_id` and either
     * an existing `id` or an `email` with a non-blank `name`; email creation
     * also accepts `whatsapp_phone_number`). `verification_method`,
     * `notification_methods`, `embedded`, `sign_as` and `step` are optional.
     * A signer role can specify one capacity. Copy receiver capacities are ignored.
     * Only one notification method is allowed per signer; when only one of the
     * verification/notification fields is supplied, the API infers the other.
     * `DigitalCertificate` requires the feature plus a signer `government_id`,
     * and that signer must be alone in its step; estimate the current fee with
     * `estimateCostFromTemplate()`. The
     * server derives the assignment method from placed template fields and
     * rejects certificate signers when those fields produce a `collect`
     * assignment. Use a template without placed signer fields for certificate
     * signing.
     * `IdDocumentFaceMatchBasic` needs the ID Document + Face Match feature
     * and a valid CPF in `government_id`; estimate the per-signer fee first.
     * @param options - Optional `name`, `message`, `expires_at`,
     * `editor_fields`, `tags`, `team_id`, `require_signature_image`,
     * `hide_signers`, `hide_signer_count`, `max_total_credits`, `idempotencyKey`.
     * @param options.name - Generated document display name, or null for the template's.
     * @param options.message - Signing invitation message; null or omission sends none (the
     * template's message is not used).
     * @param options.expires_at - ISO-8601 deadline: date-only (ends at 23:59
     * UTC), date-time without an offset (treated as UTC), or an offset-aware
     * date-time. Unix seconds are also accepted. Null, zero or empty text sets no deadline.
     * @param options.editor_fields - Template editor values as `{ field_id, value }` entries.
     * A value is non-empty text, a number or `true`.
     * @param options.tags - Up to 1,000 tag names attached to the generated document.
     * @param options.team_id - A team template always files documents in its own team.
     * Otherwise choose a team or use null for none.
     * @param options.require_signature_image - Refuse a signature with
     * `400 SignatureMissing` until the signer has a stored signature image.
     * Certificate signers need none. False, null or omission leaves it off.
     * @param options.hide_signers - Paid plans. Hide the signers from each other, as in
     * `assignments.create()`. Not with a `DigitalCertificate` signer.
     * @param options.hide_signer_count - Only with `hide_signers: true`: do not tell signers how many they are.
     * @param options.max_total_credits - Credit ceiling (null for none): the API refuses with
     * `409 CreditCeilingExceeded` when the document would cost more. A cost
     * that rises after acceptance ends the document `failed` instead.
     * @param options.idempotencyKey - Sent as the `Idempotency-Key` header; a
     * retry with the same key returns the first document without charging
     * again. Use a new key per document.
     * @param accountId - Override the client's default account ID.
     * @returns The uploaded document. Assignment creation continues in the
     * background; follow `GET /documents/{documentId}` or webhooks until the
     * document becomes `pending_signature` or `failed`:
     * ```jsonc
     * {
     *   "resource": "document",
     *   "id": "100000000000000000000000a04",
     *   "account_id": "acc_example",
     *   "template_id": "100000000000000000000000000d",
     *   "name": "Service agreement from template",
     *   "status": "uploaded",
     *   "artifacts": { "original": "https://…/download/original" },
     *   "is_closed": false,
     *   "signing_url": "https://app.assinafy.com.br/sign/10000000…",
     *   "tags": [{ "id": "10000000…", "name": "agreements", "color": null }],
     *   "assignment": null,
     *   "pages": [],
     *   "created_at": "2026-07-15T19:57:55Z",
     *   "updated_at": "2026-07-15T19:59:33Z"
     * }
     * ```
     * @throws {ValidationError} If `templateId`, an account ID, signer identity
     * (including an email entry without a non-blank `name`), channel, order,
     * deadline, editor field, tag, credit ceiling, or idempotency key is
     * invalid.
     * @throws {ApiError} `400` if the signers/roles are invalid, the template
     * is not ready or its file could not be processed, or placed signer fields conflict with `DigitalCertificate`;
     * `403` with `code` `FreePlanSignerLimit` (a free workspace above three
     * signers), `PlanRestricted` (a verification or notification method the
     * plan lacks), or `InsufficientScope` (an OAuth token without
     * `documents:write`); `404` if the template does not exist; `409` with
     * `code` `CreditCeilingExceeded` (above `max_total_credits`) or
     * `IdempotencyKeyInUse` (a request with the same key is still running);
     * `429` with `code` `FreePlanEmailLimit` (wait `Retry-After`, often hours) or
     * `FreePlanEmailLimitExceeded` (more invitations than a whole day allows: do
     * not retry); `503` when that limit could not be checked. Nothing is kept or charged.
     *
     * @example
     * ```ts
     * await client.documents.createFromTemplate('tmpl_id', [
     *   { role_id: 'role_id', id: 'signer_id', verification_method: 'Email' },
     * ], { name: 'My Contract' });
     * ```
     */
    async createFromTemplate(
        templateId: string,
        signers: ITemplateSigner[],
        options: ICreateDocumentFromTemplateOptions = {},
        accountId?: string,
    ): Promise<IDocumentDetailsResponse> {
        assertRecord(options, 'template document options');
        const {
            name, message, expires_at, editor_fields, tags: tagNames, team_id, max_total_credits,
            idempotencyKey,
        } = options;
        if (name != null && typeof name !== 'string') {
            throw new ValidationError('name must be a string or null');
        }
        if (message != null && typeof message !== 'string') {
            throw new ValidationError('message must be a string or null');
        }
        if (expires_at != null && expires_at !== '') assertTimestamp(expires_at, 'expires_at');
        const editorFields = editor_fields === undefined
            ? undefined
            : normaliseTemplateEditorFields(editor_fields);
        const tags = tagNames === undefined ? undefined : requireIdList(tagNames, 'tags');
        if (team_id !== undefined && team_id !== null) assertNonEmptyString(team_id, 'team_id');
        assertCreditCeiling(max_total_credits);
        // Only the API knows which roles sign, so it judges a hidden certificate signer.
        const flags = { ...optIns(options, 'require_signature_image'), ...hiddenSigners(options) };
        const config = idempotencyConfig(idempotencyKey);
        const tmplId = this.requireId(templateId, 'Template ID');
        const accId = this.accountId(accountId);
        const body: Record<string, unknown> = {
            signers: normaliseTemplateSigners(signers),
            ...flags,
        };
        if (name !== undefined) body['name'] = name;
        if (message !== undefined) body['message'] = message;
        if (expires_at !== undefined) body['expires_at'] = expires_at;
        if (editorFields !== undefined) body['editor_fields'] = editorFields;
        if (tags !== undefined) body['tags'] = tags;
        if (team_id !== undefined) body['team_id'] = team_id;
        if (max_total_credits !== undefined) body['max_total_credits'] = max_total_credits;
        this.logger.info('Creating document from template', { templateId: tmplId, accountId: accId });
        return this.call('Failed to create document from template', () =>
            this.http.post(
                `/accounts/${this.pathSegment(accId, 'Account ID')}/templates/${this.pathSegment(tmplId, 'Template ID')}/documents`,
                body,
                config,
            ),
        );
    }

    /**
     * Estimate the credit cost of creating a document from a template
     * (`POST /accounts/{accountId}/templates/{templateId}/documents/estimate-cost`).
     *
     * A dry run that consumes nothing. Use it to check balances before calling
     * {@link DocumentResource.createFromTemplate}. Pass the same `embedded` and
     * hiding options as on creation: they do not change the price, but the API
     * refuses them here for the same reasons.
     * Estimate the current `DigitalCertificate` fee here; the API returns `400`
     * for a certificate signer when the template has placed signer fields.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "signers": [
     *     {
     *       "role_id": "signing_role_example",
     *       "verification_method": "Email",
     *       "notification_methods": [
     *         "Email"
     *       ]
     *     }
     *   ]
     * }
     * ```
     *
     * @param templateId - The template that would be instantiated.
     * @param signers - One channel descriptor per template role. Cost requests
     * use `role_id`, `verification_method`, `notification_methods`, optional `embedded` and `sign_as`, and the
     * role's creation `step`, which the API reads to keep each
     * `DigitalCertificate` signer alone in its step; they send no signer ID,
     * and editor roles are ignored by the cost calculation.
     * @param accountId - Override the client's default account ID.
     * @param options - `hide_signers` and `hide_signer_count`, as on creation.
     * @returns An {@link ICostEstimate}: `total_credits`, balances, and a
     * per-line `breakdown` of what the operation would consume:
     * ```jsonc
     * {
     *   "documents": 1,
     *   "credits": 1,
     *   "needs_extra_document": false,
     *   "extra_document_cost": 0,
     *   "total_credits": 1,
     *   "breakdown": [
     *     { "code": "signature", "name": "Assinatura", "cost": 1, "quantity": 1, "unit_cost": 1 }
     *   ],
     *   "document_balance": 10,
     *   "credit_balance": 250,
     *   "has_sufficient_resources": true,
     *   "blocking_reason": null,
     *   "message": null
     * }
     * ```
     * @throws {ValidationError} If `templateId`, an account ID, role, or
     * channel is invalid.
     * @throws {ApiError} `400` if the role is invalid or placed signer fields
     * conflict with `DigitalCertificate`; `403` with `code`
     * `FreePlanSignerLimit` (a free workspace above three signers),
     * `PlanRestricted` (a verification or notification method the plan lacks),
     * or `InsufficientScope` (an OAuth token without `documents:write`);
     * `404` if the template or workspace does not exist.
     *
     * @example
     * ```ts
     * const estimate = await client.documents.estimateCostFromTemplate('tmpl_id', [
     *   { role_id: 'role_id', verification_method: 'Email' },
     * ], undefined, { hide_signers: true });
     * if (!estimate.has_sufficient_resources) throw new Error(estimate.blocking_reason ?? 'insufficient');
     * ```
     */
    async estimateCostFromTemplate(
        templateId: string,
        signers: ITemplateCostSigner[],
        accountId?: string,
        options: IHiddenSignersOptions = {},
    ): Promise<ICostEstimate> {
        assertRecord(options, 'template estimate options');
        const flags = hiddenSigners(options);
        const tmplId = this.requireId(templateId, 'Template ID');
        const accId = this.accountId(accountId);
        const costSigners = normaliseTemplateCostSigners(signers);
        return this.call('Failed to estimate cost from template', () =>
            this.http.post(
                `/accounts/${this.pathSegment(accId, 'Account ID')}/templates/${this.pathSegment(tmplId, 'Template ID')}/documents/estimate-cost`,
                { signers: costSigners, ...flags },
            ),
        );
    }

    /**
     * Verify a signed document by its signature hash
     * (`GET /documents/{documentSignatureHash}/verify`).
     *
     * Public authenticity check: given the hash embedded in a certificated
     * document, returns the API's typed verification record for it. Unknown
     * hashes still return HTTP 200 with `is_valid: false`.
     *
     * @param hash - The document's signature hash (the
     * `documentSignatureHash` path segment).
     * @returns The verification record:
     * ```jsonc
     * {
     *   "hash": "0123456789ABCDEF0123456789ABCDEF01234567",
     *   "id": "0a1b2c3d4e5f60718293a4b5",
     *   "agreement_code": "550E8400-E29B-41D4-A716-446655440000", // printed on the certificate
     *   "status": "certificated",
     *   "page_count": "1",
     *   "signer_count": "1",      // null, as completed_count, when sent with hide_signer_count
     *   "completed_count": 1,
     *   "completed_at": "2023-01-27T19:27:44Z",
     *   "certificated_at": "2023-01-27T19:27:45Z",
     *   "erased_at": null, // retention can erase files while the hash still verifies
     *   "verified_at": "2023-01-27T19:27:46Z",
     *   "is_valid": true,
     *   "message": ""
     * }
     * ```
     * @throws {ValidationError} If `hash` is missing.
     * @throws {ApiError} If the API rejects the request.
     *
     * @example
     * ```ts
     * const result = await client.documents.verify('a7b8c9d0e1f2…');
     * ```
     */
    async verify(hash: string): Promise<IDocumentVerification> {
        const h = this.requireId(hash, 'Signature hash');
        return this.call('Failed to verify document', () =>
            this.publicHttp.get(`/documents/${this.pathSegment(h, 'Signature hash')}/verify`),
        );
    }

    /**
     * List the server's document-status catalog (`GET /documents/statuses`).
     *
     * A server-controlled catalog of each status `code` and whether documents
     * in that status can be deleted (`deletable`). New statuses may be added,
     * so callers should not depend on a fixed count or order. This catalog
     * requires the same API-key or Bearer authentication as workspace calls.
     *
     * @returns The status catalog:
     * ```jsonc
     * [
     *   { "code": "uploading", "deletable": false },
     *   { "code": "uploaded", "deletable": false },
     *   { "code": "metadata_processing", "deletable": false },
     *   { "code": "metadata_ready", "deletable": true },
     *   { "code": "expired", "deletable": true },
     *   { "code": "certificating", "deletable": false },
     *   { "code": "certificated", "deletable": false },
     *   { "code": "rejected_by_signer", "deletable": true },
     *   { "code": "pending_signature", "deletable": true },
     *   { "code": "pending_identity_review", "deletable": true },   // deleting cancels and notifies signers
     *   { "code": "rejected_by_user", "deletable": true },
     *   { "code": "failed", "deletable": true }
     * ]
     * ```
     * @throws {ApiError} If the API rejects the request.
     *
     * @example
     * ```ts
     * const statuses = await client.documents.statuses();
     * const deletable = statuses.filter((s) => s.deletable).map((s) => s.code);
     * ```
     */
    async statuses(): Promise<IDocumentStatusInfo[]> {
        return this.call('Failed to list document statuses', () =>
            this.http.get('/documents/statuses'),
        );
    }

    /**
     * Public, unauthenticated lookup of a document
     * (`GET /public/documents/{documentId}`).
     *
     * Returns what anyone holding the ID may see: its name, page count and who
     * sent it. Use {@link DocumentResource.details} for its status and signers.
     *
     * @param documentId - The document to look up.
     * @returns The public summary:
     * ```jsonc
     * {
     *   "resource": "document",
     *   "id": "1000000000000000000000000001",
     *   "name": "Service agreement.pdf",
     *   "page_count": "3",
     *   "created_by": "Example Sender"       // who sent it, or the workspace
     * }
     * ```
     * @throws {ValidationError} If `documentId` is missing.
     * @throws {ApiError} `404` if the document does not exist.
     *
     * @example
     * ```ts
     * const info = await client.documents.getPublic('1000000000000000000000000001');
     * ```
     */
    async getPublic(documentId: string): Promise<IPublicDocumentInfo> {
        const id = this.requireId(documentId, 'Document ID');
        return this.call('Failed to fetch public document info', () =>
            this.publicHttp.get(`/public/documents/${this.pathSegment(id, 'Document ID')}`),
        );
    }

    /**
     * Email the signer the document's signature request again
     * (`PUT /public/documents/{documentId}/send-token`).
     *
     * Part of the public signing flow: re-sends the signature request with its
     * existing link, plus the verification code when the signer's verification
     * method uses one; nothing is renewed. A `200` means the request was
     * accepted, not that the email was delivered. The document must be pending
     * signature and within its deadline, and `recipient` must be a signer who
     * has not signed yet and whose turn has come. A signer gets it at most once
     * every two minutes, whoever asks; an envelope's documents share that
     * interval. Runs on the credential-free transport. The contract accepts
     * only the `email` channel, and both body fields are required.
     *
     * The SDK never replays this `PUT` automatically, so a `429` reaches the
     * caller; wait `error.rateLimit?.retryAfter` seconds before asking again.
     *
     * Request body (`application/json`):
     * ```jsonc
     * { "channel": "email", "recipient": "signer@example.com" }
     * ```
     *
     * @param documentId - The document to send the token for.
     * @param recipient - The signer's email address.
     * @returns The delivery confirmation (`data` of the envelope):
     * ```jsonc
     * {
     *   "document": {
     *     "resource": "document",
     *     "id": "a1b2c3d4e5f6a7b8c9d0",
     *     "name": "Contract.pdf",
     *     "page_count": "3",
     *     "created_by": "Jane Doe"
     *   },
     *   "channel": "email",
     *   "recipient": "signer@example.com"
     * }
     * ```
     * @throws {ValidationError} If `documentId` is missing, `recipient` is not
     * a valid email address.
     * @throws {ApiError} `400` if the document is not pending signature or its
     * deadline has passed, or the signer already signed, has not reached their
     * step, or is not notified by email; `404` if the document does not exist
     * or `recipient` is not one of its signers; `429` when the signer was sent
     * it less than two minutes ago (`Retry-After` gives the seconds left).
     *
     * @example
     * ```ts
     * try {
     *   const sent = await client.documents.sendToken('doc-1', 'signer@example.com');
     *   console.log(sent.recipient);
     * } catch (error) {
     *   if (error instanceof ApiError && error.statusCode === 429) {
     *     console.log(`retry in ${error.rateLimit?.retryAfter ?? 120}s`);
     *   }
     * }
     * ```
     */
    async sendToken(documentId: string, recipient: string): Promise<ISendTokenResult> {
        const id = this.requireId(documentId, 'Document ID');
        if (!isEmail(recipient)) {
            throw new ValidationError('recipient must be a valid email address');
        }
        return this.call('Failed to send signing token', () =>
            this.publicHttp.put(
                `/public/documents/${this.pathSegment(id, 'Document ID')}/send-token`,
                { channel: 'email', recipient },
            ),
        );
    }

    /**
     * Quick boolean check (`GET /documents/{documentId}`): has every signer
     * completed their assignment?
     *
     * A computed convenience over {@link DocumentResource.details} (one `GET
     * /documents/{documentId}`). Returns `true` when the document status is
     * `certificated`, or when the assignment summary reports at least one signer
     * and `signer_count === completed_count`. Returns `false` when there is no
     * assignment summary (nothing to sign yet) or counts disagree.
     *
     * @param documentId - The document to check.
     * @returns `true` if fully signed, otherwise `false`.
     * @throws {ValidationError} If `documentId` is missing.
     * @throws {ApiError} `404` if the document does not exist.
     *
     * @example
     * ```ts
     * const signed = await client.documents.isFullySigned('doc-1');
     * // Wait for document_ready and confirm certificated status before downloading.
     * ```
     */
    async isFullySigned(documentId: string): Promise<boolean> {
        const details = await this.details(documentId);
        if (details.status === 'certificated') return true;
        const summary = details.assignment?.summary;
        if (summary && typeof summary.signer_count === 'number') {
            return summary.signer_count > 0 && summary.signer_count === summary.completed_count;
        }
        return false;
    }

    /**
     * Summarise signing progress for UI display
     * (`GET /documents/{documentId}`).
     *
     * A computed convenience over {@link DocumentResource.details} (one `GET
     * /documents/{documentId}`). `total` and `signed` come from the assignment
     * summary's `signer_count` / `completed_count`; when the summary is absent
     * `total` falls back to `assignment.signers.length` (and `signed` to `0`).
     * `percentage` is `signed / total` rounded to two decimals (`0` when
     * `total` is `0`).
     *
     * @param documentId - The document to summarise.
     * @returns An {@link ISigningProgress}, e.g. one of three signed:
     * ```jsonc
     * { "signed": 1, "total": 3, "pending": 2, "percentage": 33.33 }
     * ```
     * @throws {ValidationError} If `documentId` is missing.
     * @throws {ApiError} `404` if the document does not exist.
     *
     * @example
     * ```ts
     * const { signed, total, percentage } = await client.documents.getSigningProgress('doc-1');
     * console.log(`${signed}/${total} (${percentage}%)`);
     * ```
     */
    async getSigningProgress(documentId: string): Promise<ISigningProgress> {
        const details = await this.details(documentId);
        const summary = details.assignment?.summary;
        const total = summary?.signer_count ?? details.assignment?.signers?.length ?? 0;
        const signed = summary?.completed_count ?? 0;
        const pending = Math.max(total - signed, 0);
        const percentage = total > 0 ? Math.round((signed / total) * 10_000) / 100 : 0;
        return { signed, total, pending, percentage };
    }

    /**
     * List contacts watching a document (`GET /documents/{documentId}/watchers`).
     *
     * Returns contacts in the order set, omitting deleted
     * contacts. API key or user token only; OAuth application tokens are refused.
     * @param documentId - Workspace document ID.
     * @returns Watcher contacts:
     * ```jsonc
     * [{ "resource": "signer", "id": "signer-1", "full_name": "Example Watcher",
     *    "email": "watcher@example.com", "whatsapp_phone_number": null,
     *    "government_id": null, "has_accepted_terms": false }]
     * ```
     * @throws {ValidationError} If the document ID is invalid.
     * @throws {ApiError} `401`, `403`, or `404` for an unknown document.
     * @example
     * ```ts
     * const watchers = await client.documents.listWatchers(document.id);
     * ```
     */
    async listWatchers(documentId: string): Promise<ISigner[]> {
        return this.call('Failed to list document watchers', () =>
            this.http.get(`/documents/${this.pathSegment(documentId, 'Document ID')}/watchers`),
        );
    }

    /**
     * Replace a document's watchers (`PUT /documents/{documentId}/watchers`).
     *
     * Each contact must belong to the workspace and have an
     * email. Watchers get one queued email when the document ends, without a
     * document link or file. Workspace notification preferences do not suppress
     * it. Set before sending or while open; `[]` removes every watcher.
     * API key or user token only; OAuth application tokens are refused.
     * @param documentId - Workspace document ID.
     * @param watcherIds - At most 10 entries; duplicates count toward the
     * limit and are stored once.
     * @returns The stored contacts:
     * ```jsonc
     * [{ "resource": "signer", "id": "signer-1", "full_name": "Example Watcher",
     *    "email": "watcher@example.com", "whatsapp_phone_number": null,
     *    "government_id": null, "has_accepted_terms": false }]
     * ```
     * @throws {ValidationError} If an ID is invalid or more than 10 entries are supplied.
     * @throws {ApiError} `400` for a closed document or invalid contact; `401`, `403`, `404`.
     * @example
     * ```ts
     * await client.documents.setWatchers(document.id, [contact.id]);
     * // body: { watcher_ids: [contact.id] }
     * ```
     */
    async setWatchers(documentId: string, watcherIds: string[]): Promise<ISigner[]> {
        const ids = requireIdList(watcherIds, 'watcherIds');
        if (ids.length > 10) {
            throw new ValidationError('watcherIds must contain at most 10 contact IDs');
        }
        return this.call('Failed to set document watchers', () =>
            this.http.put(`/documents/${this.pathSegment(documentId, 'Document ID')}/watchers`, {
                watcher_ids: ids,
            }),
        );
    }
}

function normaliseTemplateSigners(signers: ITemplateSigner[]): ITemplateSigner[] {
    if (!Array.isArray(signers) || signers.length === 0) {
        throw new ValidationError('At least one template signer is required');
    }
    return Array.from(signers, (signer, index) => {
        const projected = templateRole(signer, index);
        if (signer.id !== undefined) {
            if (typeof signer.id !== 'string' || !signer.id.trim()) {
                throw new ValidationError(`Template signer ${index + 1} id must be non-empty`);
            }
            projected.id = signer.id;
        } else {
            if (!isEmail(signer.email)) {
                throw new ValidationError(`Template signer ${index + 1} requires a valid id or email`);
            }
            // The API refuses an email entry without a name even when the email
            // matches an existing signer.
            if (typeof signer.name !== 'string' || !signer.name.trim()) {
                throw new ValidationError(`Template signer ${index + 1} requires a non-blank name with email`);
            }
            projected.email = signer.email;
            projected.name = signer.name;
            if (signer.whatsapp_phone_number !== undefined) {
                if (!isPhoneNumber(signer.whatsapp_phone_number)) {
                    throw new ValidationError(
                        `Template signer ${index + 1} whatsapp_phone_number must be a phone number`,
                    );
                }
                projected.whatsapp_phone_number = signer.whatsapp_phone_number;
            }
        }
        return projected;
    });
}

const DETAIL_EXPANSIONS = new Set<string>(['envelope_id', 'envelope']);

/** Binary render config; `artifact: 'certificated'` asks for the signed render. */
function renderConfig(options: IDocumentRenderOptions): {
    responseType: 'arraybuffer';
    params?: { artifact: 'certificated' };
} {
    assertRecord(options, 'render options');
    if (options.artifact === undefined) return { responseType: 'arraybuffer' };
    if (options.artifact !== 'certificated') {
        throw new ValidationError('artifact must be certificated when given');
    }
    return { responseType: 'arraybuffer', params: { artifact: options.artifact } };
}

function normaliseTemplateEditorFields(
    fields: ICreateDocumentFromTemplateOptions['editor_fields'],
): Array<{ field_id: string; value: string | number | true }> {
    if (!Array.isArray(fields)) {
        throw new ValidationError('editor_fields must be an array');
    }
    return Array.from(fields, (field, index) => {
        if (!field || typeof field !== 'object' || Array.isArray(field)) {
            throw new ValidationError(`Editor field ${index + 1} must be an object`);
        }
        const { field_id, value } = field;
        if (typeof field_id !== 'string' || !field_id.trim()) {
            throw new ValidationError(`Editor field ${index + 1} requires field_id`);
        }
        if ((typeof value !== 'string' || !value) && value !== true && !Number.isFinite(value)) {
            throw new ValidationError(`Editor field ${index + 1} value must be non-empty text, a finite number or true`);
        }
        return { field_id, value };
    });
}

function normaliseTemplateCostSigners(signers: ITemplateCostSigner[]): ITemplateCostSigner[] {
    if (!Array.isArray(signers) || signers.length === 0) {
        throw new ValidationError('At least one template role is required for cost estimation');
    }
    return Array.from(signers, (signer, index) => {
        return templateRole(signer, index);
    });
}

// Only the API knows which roles sign, edit or receive copies.
function templateRole(signer: ITemplateCostSigner, index: number): ITemplateSigner {
    const label = `Template signer ${index + 1}`;
    assertRecord(signer, label);
    const { role_id } = signer;
    assertNonEmptyString(role_id, `${label} role_id`);
    return { role_id, ...projectSignerOptions(signer, label) };
}

function validateWaitOption(value: number, name: 'maxWaitMs' | 'pollIntervalMs'): void {
    if (!Number.isFinite(value) || value < 0 || (name === 'pollIntervalMs' && value === 0)) {
        const requirement = name === 'pollIntervalMs' ? 'positive' : 'non-negative';
        throw new ValidationError(`${name} must be a finite, ${requirement} number`, {
            [name]: value,
        });
    }
}

function sleep(ms: number): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, ms));
}
