import type {
    IAccountIdentity,
    IAccountUsage,
    IUpdateAccountIdentityPayload,
    INotificationPolicy,
    IUpdateNotificationPolicyPayload,
    IAccountTheme,
    ICreateWorkspacePayload,
    IIdempotencyOptions,
    IDocumentStatsParams,
    IDocumentStatsRow,
    IWorkspaceListItem,
    IWorkspaceListResponse,
    IWorkspaceResponse,
    IUpdateWorkspacePayload,
} from '../types';
import { ValidationError } from '../errors';
import { documentStatsParams } from '../support/stats';
import { assertBooleanMap, assertNonEmptyString, assertRecord, idempotencyConfig } from '../utils';
import { BaseResource } from './base';
import { buildFileForm, loadSource, validateFileNotEmpty } from './upload';

/** File accepted by the account-logo upload endpoint. */
export type AccountLogoUploadSource =
    | { filePath: string; fileName?: string; contentType?: string }
    | { buffer: Buffer; fileName: string; contentType?: string };

/**
 * Manage workspaces — the Assinafy _account_ objects that own every document,
 * signer, template, tag, field, and webhook. Each endpoint lives under
 * `/accounts`, and the `accountId` used elsewhere in the SDK is a workspace id.
 *
 * Requests accept `name`, `notification_sender_type`, `primary_color`, and
 * `secondary_color`. Colours are always modeled on responses. When
 * sent, they must be exactly six hex characters with no leading `#`.
 *
 * @example
 * ```ts
 * const ws = await client.workspaces.create({ name: 'Acme Legal' });
 * const { data } = await client.workspaces.list();
 * ```
 */
export class WorkspaceResource extends BaseResource {
    /**
     * Create a new workspace (`POST /accounts`).
     *
     * The caller becomes its owner. A user can own one free workspace; more
     * require owning a workspace with an active paid subscription, or an
     * active user contract.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "name": "Example Workspace",
     *   "notification_sender_type": "Account",
     *   "primary_color": "336699",
     *   "secondary_color": "ffffff"
     * }
     * ```
     *
     * @param payload - Official fields are workspace `name` (required) and
     * optional `notification_sender_type` (`User` or `Account`). Optional brand
     * colours use six hex characters without
     * a leading `#`.
     * @param options - `idempotencyKey`: new for each workspace you mean to create, sent as
     * `Idempotency-Key`. A retry with the same key returns the first workspace instead of
     * creating another, and lets the SDK replay a `429`.
     * @returns The created workspace. Read
     * `roles`, `is_delete_allowed` and `limits` with {@link WorkspaceResource.get}:
     * ```jsonc
     * {
     *   "id": "acc_example",
     *   "name": "Acme Legal",
     *   "primary_color": "ff0066",
     *   "secondary_color": "0066ff",
     *   "require_mfa": false,
     *   "notification_sender_type": "Account",
     *   "created_at": "2026-05-12T18:05:11Z"
     * }
     * ```
     * @throws {ValidationError} If `payload` is not an object.
     * @throws {ApiError} `400` when a colour is not exactly 6 hex characters
     * (or carries a leading `#`); `403` with `code` `FreeWorkspaceLimit` when
     * the user already owns a free workspace and neither owns a paid one nor
     * has a user contract; `409` with `code` `IdempotencyKeyInUse` while the first
     * request with that key runs; `404` when the workspace it created was deleted.
     *
     * @example
     * ```ts
     * const ws = await client.workspaces.create({
     *   name: 'Acme Legal',
     *   notification_sender_type: 'Account',
     *   primary_color: 'ff0066',
     *   secondary_color: '0066ff',
     * });
     * ```
     */
    async create(
        payload: ICreateWorkspacePayload,
        options: IIdempotencyOptions = {},
    ): Promise<IWorkspaceResponse> {
        assertRecord(payload, 'workspace payload');
        assertRecord(options, 'workspace options');
        const config = idempotencyConfig(options.idempotencyKey);
        assertNonEmptyString(payload.name, 'name');
        validateWorkspaceSender(payload.notification_sender_type);
        validateWorkspaceColor(payload.primary_color, 'primary_color');
        validateWorkspaceColor(payload.secondary_color, 'secondary_color');
        const body: ICreateWorkspacePayload = { name: payload.name };
        if (payload.notification_sender_type !== undefined) {
            body.notification_sender_type = payload.notification_sender_type;
        }
        if (payload.primary_color !== undefined) body.primary_color = payload.primary_color;
        if (payload.secondary_color !== undefined) body.secondary_color = payload.secondary_color;
        return this.call('Failed to create workspace', () => this.http.post('/accounts', body, config));
    }

    /**
     * List workspaces the authenticated user can access (`GET /accounts`).
     *
     * @returns The workspaces, with any pagination in `meta`. Each item exposes
     * the caller's `roles` and whether it may be deleted:
     * ```jsonc
     * {
     *   "data": [
     *     {
     *       "resource": "account",
     *       "id": "acc_example",
     *       "name": "MT",
     *       "primary_color": null,
     *       "secondary_color": null,
     *       "notification_sender_type": "User",
     *       "require_mfa": false,
     *       "roles": ["owner"],
     *       "is_delete_allowed": true,
     *       "created_at": "2026-05-12T18:05:11Z"
     *     }
     *   ]
     * }
     * ```
     * @throws {ApiError} If the API rejects the request.
     *
     * @example
     * ```ts
     * const { data } = await client.workspaces.list();
     * const owned = data.filter((w) => w.roles.includes('owner'));
     * ```
     */
    async list(): Promise<IWorkspaceListResponse> {
        return this.callList<IWorkspaceListItem>('Failed to list workspaces', () =>
            this.http.get('/accounts'),
        );
    }

    /**
     * Fetch a single workspace (`GET /accounts/{accountId}`).
     *
     * `expand: 'signing_features'` adds which signing methods the plan allows
     * (OAuth: `account:read`). A `false` feature makes creating or estimating an
     * assignment, template document or envelope with that method answer `403`
     * (`PlanRestricted`); check it before offering the method.
     *
     * @param accountId - The workspace to fetch.
     * @param options - `expand: 'signing_features'`.
     * @returns The workspace. `primary_color` / `secondary_color` are `null`
     * until brand colours are set (6-char hex, no `#`, when present):
     * ```jsonc
     * {
     *   "resource": "account",
     *   "id": "acc_example",
     *   "name": "MT",
     *   "primary_color": null,
     *   "secondary_color": null,
     *   "notification_sender_type": "User",
     *   "roles": ["owner"],
     *   "is_delete_allowed": true,
     *   "limits": { "webhook_endpoints": 3 },
     *   "require_mfa": false,
     *   "signing_features": {            // only with expand: 'signing_features'
     *     "DigitalCertificate": true,
     *     "VerificationIdDocumentFaceMatchBasic": true,
     *     "WhatsappNotification": true,
     *     "VerificationBypass": false,
     *     "Teams": true,
     *     "Embed": true
     *   },
     *   "created_at": "2026-05-12T18:05:11Z"
     * }
     * ```
     * @throws {ValidationError} If `accountId` is missing or `expand` is unknown.
     * @throws {ApiError} `403` for another workspace's token, `404` if the
     * workspace does not exist.
     *
     * @example
     * ```ts
     * const ws = await client.workspaces.get('acc_example', { expand: 'signing_features' });
     * if (ws.signing_features?.Embed) await client.embed.listOrigins();
     * ```
     */
    async get(accountId: string, options: { expand?: 'signing_features' } = {}): Promise<IWorkspaceResponse> {
        const id = this.requireId(accountId, 'Account ID');
        assertRecord(options, 'workspace options');
        if (options.expand !== undefined && options.expand !== 'signing_features') {
            throw new ValidationError('expand must be signing_features');
        }
        const config = options.expand === undefined ? {} : { params: { expand: options.expand } };
        return this.call('Failed to fetch workspace', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}`, config),
        );
    }

    /**
     * Read the workspace's plan and balances (`GET /accounts/{accountId}/usage`).
     *
     * For a plan and credit meter; prices and payments are not included. Not
     * available to third-party OAuth applications (`403`), whatever their scopes.
     *
     * @param accountId - The workspace to read.
     * @returns The plan meter:
     * ```jsonc
     * {
     *   "plan": "Pro",                         // null without a current plan
     *   "type": "plan",                        // or "custom_contract"
     *   "documents_renewal_date": "2026-12-11",
     *   "balances": {
     *     "documents": { "balance": 97, "limit": 100, "spent": 3 },
     *     "credits": { "balance": 12.5, "limit": null, "spent": 0.9 }   // null: unlimited / not cycle-limited
     *   },
     *   "features": [{ "id": "1000000000000000000000000006", "code": "Envelopes", "name": "Envelopes" }]
     * }
     * ```
     * @throws {ValidationError} If `accountId` is missing.
     * @throws {ApiError} `403` for an OAuth application token, `404` for an unknown workspace.
     *
     * @example
     * ```ts
     * const { balances } = await client.workspaces.getUsage('acc_example');
     * ```
     */
    async getUsage(accountId: string): Promise<IAccountUsage> {
        return this.call('Failed to fetch account usage', () =>
            this.http.get(`/accounts/${this.pathSegment(accountId, 'Account ID')}/usage`),
        );
    }

    /**
     * Read the person or company behind the workspace
     * (`GET /accounts/{accountId}/customer`).
     *
     * Owners only, with an API key or user token; other members and OAuth
     * applications get `403`.
     *
     * @param accountId - The workspace to read.
     * @returns The identity; before one is saved every field, and every field
     * of `address`, is `null`:
     * ```jsonc
     * {
     *   "id": "1000000000000000000000000005",
     *   "name": "Clínica Exemplo",            // the person, or the company's trading name
     *   "taxpayer_id": "12345678000195",      // CPF or CNPJ
     *   "phone_number": "48999999999",
     *   "email": "contato@exemplo.com.br",
     *   "municipal_inscription": null,
     *   "state_inscription": "ISENTO",
     *   "company": "Clínica Exemplo LTDA",    // legal name
     *   "address": {
     *     "line1": "Rua das Flores", "line2": "Sala 2", "house_number": "123",
     *     "neighborhood": "Centro", "city": "Criciúma", "state": "SC", "postal_code": "88800-000"
     *   },
     *   "created_at": "2026-12-10T12:00:00Z",
     *   "updated_at": "2026-12-10T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If `accountId` is missing.
     * @throws {ApiError} `403` for a non-owner or an OAuth application token.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * const identity = await client.workspaces.getIdentity('acc_example');
     * ```
     */
    async getIdentity(accountId: string): Promise<IAccountIdentity> {
        return this.call('Failed to fetch account identity', () =>
            this.http.get(`/accounts/${this.pathSegment(accountId, 'Account ID')}/customer`),
        );
    }

    /**
     * Save the person or company behind the workspace
     * (`PUT /accounts/{accountId}/customer`).
     *
     * The first save needs `name`, `taxpayer_id`, `phone_number`, `email` and
     * `address` (`line1`, `house_number`, `neighborhood`, `postal_code`); later
     * saves send only the fields that change. Owners only, with an API key or
     * user token.
     *
     * Request body:
     * ```jsonc
     * {
     *   "name": "Clínica Exemplo",
     *   "taxpayer_id": "12.345.678/0001-95",  // CPF (11 digits) or CNPJ (14, may be alphanumeric)
     *   "phone_number": "48999999999",
     *   "email": "contato@exemplo.com.br",
     *   "company": "Clínica Exemplo LTDA",
     *   "address": { "line1": "Rua das Flores", "house_number": "123", "neighborhood": "Centro", "postal_code": "88800-000" }
     * }
     * ```
     *
     * @param accountId - The workspace to update.
     * @param payload - Identity fields; see {@link IUpdateAccountIdentityPayload}.
     * Only those documented fields are sent; any other key is left out.
     * @returns The saved {@link IAccountIdentity}, shaped as `getIdentity()` returns it:
     * ```jsonc
     * {
     *   "id": "1000000000000000000000000005",
     *   "name": "Clínica Exemplo",
     *   "taxpayer_id": "12345678000195",
     *   "phone_number": "48999999999",
     *   "email": "contato@exemplo.com.br",
     *   "municipal_inscription": null, "state_inscription": null,
     *   "company": "Clínica Exemplo LTDA",
     *   "address": {
     *     "line1": "Rua das Flores", "line2": null, "house_number": "123",
     *     "neighborhood": "Centro", "city": "Criciúma", "state": "SC", "postal_code": "88800-000"
     *   },
     *   "created_at": "2026-12-10T12:00:00Z",
     *   "updated_at": "2026-12-11T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If `accountId` is missing or the payload is not an object.
     * @throws {ApiError} `400` for a missing or invalid field; `403` for a
     * non-owner or an OAuth application token.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * await client.workspaces.updateIdentity('acc_example', { phone_number: '48999999999' });
     * ```
     */
    async updateIdentity(accountId: string, payload: IUpdateAccountIdentityPayload): Promise<IAccountIdentity> {
        assertRecord(payload, 'account identity payload');
        // Only the documented fields: the API forwards a saved identity to the
        // payment gateway, so a stray form field must not ride along.
        const body = pickDefined(payload, IDENTITY_FIELDS);
        if (payload.address !== undefined) {
            assertRecord(payload.address, 'address');
            body['address'] = pickDefined(payload.address, ADDRESS_FIELDS);
        }
        return this.call('Failed to update account identity', () =>
            this.http.put(`/accounts/${this.pathSegment(accountId, 'Account ID')}/customer`, body),
        );
    }

    /**
     * Read which document alerts the workspace sends
     * (`GET /accounts/{accountId}/notification-policy`).
     *
     * Every member can read it; `editable` says whether the caller (an owner)
     * can change it. Not available to third-party OAuth applications.
     *
     * @param accountId - The workspace to read.
     * @returns The policy; every event key is present:
     * ```jsonc
     * {
     *   "editable": true,
     *   "owners_receive_all": false,      // owners also get push alerts for members' documents
     *   "events": {
     *     "DocumentCompleted": true, "SignerDeclined": true, "DocumentCancelled": true,
     *     "DocumentAboutToExpire": true, "DocumentExpired": true, "DocumentExpirationReset": true,
     *     "DocumentProcessingFailed": true, "TemplateProcessingFailed": true, "SignerWhatsappFailed": true,
     *     "SignerEmailFailed": true, "ContractRenewalNotice": true, "ContractExpiring": true, "ContractExpired": true,
     *     "ContractRenewed": true, "SignerViewed": true, "SignerSigned": true,
     *     "SignerIdentityReviewRequired": true
     *   }
     * }
     * ```
     * @throws {ValidationError} If `accountId` is missing.
     * @throws {ApiError} `403` for an OAuth application token.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * const policy = await client.workspaces.getNotificationPolicy('acc_example');
     * ```
     */
    async getNotificationPolicy(accountId: string): Promise<INotificationPolicy> {
        const id = this.requireId(accountId, 'Account ID');
        return this.call('Failed to fetch notification policy', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/notification-policy`),
        );
    }

    /**
     * Change which document alerts the workspace sends
     * (`PUT /accounts/{accountId}/notification-policy`).
     *
     * Owners only. Merges what is sent: an event set to `false` reaches nobody
     * in the workspace on any channel, whatever each member's preferences. The
     * identity-review e-mail is always sent, because the signer cannot continue
     * without it.
     *
     * @param accountId - The workspace to change.
     * @param payload - `events` keys to change and/or `owners_receive_all`.
     * @returns The full policy, as {@link WorkspaceResource.getNotificationPolicy} returns.
     * @throws {ValidationError} If nothing would change or a value is not a boolean.
     * @throws {ApiError} `400` for an unknown event code, `403` for a non-owner or
     * an OAuth application token.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * await client.workspaces.updateNotificationPolicy('acc_example', {
     *   events: { SignerViewed: false },
     *   owners_receive_all: true,
     * });
     * ```
     */
    async updateNotificationPolicy(
        accountId: string,
        payload: IUpdateNotificationPolicyPayload,
    ): Promise<INotificationPolicy> {
        const id = this.requireId(accountId, 'Account ID');
        assertRecord(payload, 'notification policy');
        const body: Record<string, unknown> = {};
        if (payload.events !== undefined) {
            assertBooleanMap(payload.events, 'events');
            body['events'] = { ...payload.events };
        }
        if (payload.owners_receive_all !== undefined) {
            if (typeof payload.owners_receive_all !== 'boolean') {
                throw new ValidationError('owners_receive_all must be a boolean');
            }
            body['owners_receive_all'] = payload.owners_receive_all;
        }
        if (Object.keys(body).length === 0) {
            throw new ValidationError('notification policy update must change events or owners_receive_all');
        }
        return this.call('Failed to update notification policy', () =>
            this.http.put(`/accounts/${this.pathSegment(id, 'Account ID')}/notification-policy`, body),
        );
    }

    /**
     * Fetch account branding (`GET /accounts/{accountId}/theme`).
     *
     * Request body/query: none.
     *
     * @param accountId - Account whose public branding should be returned.
     * @returns The unwrapped theme. Colours fall back to the platform default:
     * ```jsonc
     * {
     *   "account_name": "Acme Inc.",
     *   "primary_color": "aabbcc",      // button background
     *   "secondary_color": "112233",    // button text
     *   "logo": "https://api.assinafy.com.br/v1/accounts/account-id/logo"   // null without a logo
     * }
     * ```
     * @throws {ValidationError} If `accountId` is empty.
     * @throws {ApiError} `401` for invalid credentials or `500` on failure.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * const theme = await client.workspaces.getTheme('acc_example');
     * ```
     */
    async getTheme(accountId: string): Promise<IAccountTheme> {
        const id = this.requireId(accountId, 'Account ID');
        return this.call('Failed to fetch account theme', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/theme`),
        );
    }

    /**
     * Download the account logo (`GET /accounts/{accountId}/logo`).
     *
     * @param accountId - Account whose current logo should be downloaded.
     * @returns Raw image bytes as a Node {@link Buffer}. The endpoint's response
     * content type is `image/*` and depends on the uploaded file.
     * @throws {ValidationError} If `accountId` is empty.
     * @throws {ApiError} `404` when no logo exists.
     *
     * @example
     * ```ts
     * const logo = await client.workspaces.downloadLogo('acc_example');
     * ```
     */
    async downloadLogo(accountId: string): Promise<Buffer> {
        const id = this.requireId(accountId, 'Account ID');
        return this.callBinary('Failed to download account logo', () =>
            this.http.get<ArrayBuffer>(`/accounts/${this.pathSegment(id, 'Account ID')}/logo`, {
                responseType: 'arraybuffer',
            }),
        );
    }

    /**
     * Upload or replace the account logo (`POST /accounts/{accountId}/logo`).
     *
     * The request is `multipart/form-data` with exactly one `file` part. The
     * API accepts PNG, JPEG or WebP and detects the type from the file's bytes,
     * not from its name or the part's content type. Unlike PDF uploads, the
     * logo operation defines no 25 MB cap, so the SDK does not impose the
     * document limit here. Owners only.
     *
     * @param accountId - Account whose logo will be replaced.
     * @param source - File path or `{ buffer, fileName }`; optionally set an
     * explicit MIME `contentType` for the part. Without one it is taken from
     * a `.png`, `.jpg`/`.jpeg` or `.webp` file name, else
     * `application/octet-stream`.
     * @returns Resolves when the API acknowledges the multipart upload.
     * @throws {ValidationError} If an id/file name is missing or the file is empty.
     * @throws {ApiError} `400` (`Wrong mime type.`) when the bytes are not a
     * PNG, JPEG or WebP image, or the `file` part is missing.
     *
     * @example
     * ```ts
     * await client.workspaces.uploadLogo('acc_example', {
     *   buffer: logoPng,
     *   fileName: 'logo.png',
     *   contentType: 'image/png',
     * });
     * ```
     */
    async uploadLogo(accountId: string, source: AccountLogoUploadSource): Promise<void> {
        const id = this.requireId(accountId, 'Account ID');
        const { buffer, fileName } = await loadSource(source);
        validateFileNotEmpty(buffer, fileName);
        const contentType = source.contentType ?? imageContentType(fileName);
        const form = buildFileForm(buffer, fileName, contentType);
        return this.callVoid('Failed to upload account logo', () =>
            this.http.post(`/accounts/${this.pathSegment(id, 'Account ID')}/logo`, form, {
                headers: { 'Content-Type': 'multipart/form-data' },
            }),
        );
    }

    /**
     * Delete the current account logo (`DELETE /accounts/{accountId}/logo`).
     *
     * Request/response data: none beyond the standard status/message envelope.
     *
     * @param accountId - Account whose logo should be removed.
     * @returns Resolves when the API acknowledges deletion.
     * @throws {ValidationError} If `accountId` is empty.
     * @throws {ApiError} If the API rejects the request. After a `500` the logo is still
     * there: retry later.
     * @example
     * ```ts
     * await client.workspaces.deleteLogo('acc_example');
     * ```
     */
    async deleteLogo(accountId: string): Promise<void> {
        const id = this.requireId(accountId, 'Account ID');
        return this.callVoid('Failed to delete account logo', () =>
            this.http.delete(`/accounts/${this.pathSegment(id, 'Account ID')}/logo`),
        );
    }

    /**
     * Return this account's document-funnel KPIs
     * (`GET /accounts/{accountId}/stats`).
     *
     * Monthly rows cover the last 12 months, most recent first; daily rows
     * cover the requested month. The `signature_requests_notification_*`
     * counters can overlap (a signer reached on two channels counts twice).
     * The four `signature_requests_verification_*` counters do not overlap and
     * sum to `signature_requests` minus the requests verified by ID document
     * and face match (`IdDocumentFaceMatchBasic`), which have no counter.
     * OAuth tokens need the `account:read` scope.
     *
     * @param accountId - Account to aggregate.
     * @param params - Omit for 12 monthly rows, or request daily rows with
     * `{ granularity: 'daily', month: '2026-06' }`.
     * @param params.granularity - `monthly` (default) or `daily`.
     * @param params.month - Month in `YYYY-MM` format; required for daily rows.
     * @returns Zero-filled KPI rows:
     * ```jsonc
     * [{
     *   "period": "2026-06",
     *   "documents_uploaded": 42,
     *   "documents_sent": 37,
     *   "signature_requests": 61,
     *   "signature_requests_notification_email": 55,
     *   "signature_requests_notification_whatsapp": 18,
     *   "signature_requests_notification_bypass": 3,
     *   "signature_requests_verification_email": 48,
     *   "signature_requests_verification_whatsapp": 6,
     *   "signature_requests_verification_bypass": 3,
     *   "signature_requests_verification_digital_certificate": 4,
     *   "signature_requests_viewed": 44,
     *   "signature_requests_completed": 52,
     *   "documents_certified": 30
     * }]
     * ```
     * @throws {ValidationError} For an empty account id, an unknown
     * `granularity`, a missing daily month, or a month not formatted as `YYYY-MM`.
     * @throws {ApiError} `400` for an invalid `granularity` or `month`; `401`
     * for invalid credentials; `403` when an OAuth token lacks `account:read`,
     * or, in a workspace with teams, for a member who does not see every team.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * const monthly = await client.workspaces.getStats('acc_example');
     * const daily = await client.workspaces.getStats('acc_example', {
     *   granularity: 'daily',
     *   month: '2026-06',
     * });
     * ```
     */
    async getStats(
        accountId: string,
        params: IDocumentStatsParams = {},
    ): Promise<IDocumentStatsRow[]> {
        const id = this.requireId(accountId, 'Account ID');
        return this.call('Failed to fetch account document statistics', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/stats`, {
                params: documentStatsParams(params),
            }),
        );
    }

    /**
     * Update a workspace (`PUT /accounts/{accountId}`).
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "name": "Example Workspace",
     *   "require_mfa": true,
     *   "notification_sender_type": "Account",
     *   "primary_color": "336699",
     *   "secondary_color": null
     * }
     * ```
     *
     * @param accountId - The workspace to update.
     * @param payload - Workspace settings including `name` and
     * `notification_sender_type` (`User` or `Account`). Brand colours use six
     * hex characters without a leading `#`;
     * pass `null` to clear one.
     * @param payload.require_mfa - Require two-factor authentication for member logins
     * to Assinafy. API keys and third-party OAuth grants are unaffected.
     * @returns The updated workspace, with the same fields as
     * {@link WorkspaceResource.create} returns:
     * ```jsonc
     * {
     *   "id": "acc_example",
     *   "name": "Acme Legal (Renamed)",
     *   "primary_color": "ff0066",
     *   "secondary_color": "0066ff",
     *   "require_mfa": true,
     *   "notification_sender_type": "Account",
     *   "created_at": "2026-05-12T18:05:11Z"
     * }
     * ```
     * @throws {ValidationError} If `accountId` is missing or `payload` is not
     * an object, or `require_mfa` is not a boolean.
     * @throws {ApiError} `400` for an invalid colour, `403` for insufficient permissions,
     * `404` for a missing workspace, `409 OwnerMfaRequired` if the owner tries to
     * enable the policy before enabling two-factor authentication on their own account.
     *
     * @example
     * ```ts
     * await client.workspaces.update('acc_example', {
     *   name: 'Acme Legal (Renamed)',
     *   notification_sender_type: 'Account',
     *   primary_color: 'ff0066',
     * });
     * ```
     */
    async update(accountId: string, payload: IUpdateWorkspacePayload): Promise<IWorkspaceResponse> {
        assertRecord(payload, 'workspace payload');
        if (payload.name !== undefined) assertNonEmptyString(payload.name, 'name');
        validateWorkspaceSender(payload.notification_sender_type);
        validateWorkspaceColor(payload.primary_color, 'primary_color');
        validateWorkspaceColor(payload.secondary_color, 'secondary_color');
        const id = this.requireId(accountId, 'Account ID');
        const body: IUpdateWorkspacePayload = {};
        const requireMfa = payload.require_mfa;
        if (requireMfa !== undefined) {
            if (typeof requireMfa !== 'boolean') throw new ValidationError('require_mfa must be a boolean');
            body.require_mfa = requireMfa;
        }
        if (payload.name !== undefined) body.name = payload.name;
        if (payload.notification_sender_type !== undefined) {
            body.notification_sender_type = payload.notification_sender_type;
        }
        if (payload.primary_color !== undefined) body.primary_color = payload.primary_color;
        if (payload.secondary_color !== undefined) body.secondary_color = payload.secondary_color;
        return this.call('Failed to update workspace', () =>
            this.http.put(`/accounts/${this.pathSegment(id, 'Account ID')}`, body),
        );
    }

    /**
     * Delete a workspace (`DELETE /accounts/{accountId}`).
     *
     * Owners only. A workspace with an active paid subscription is rejected
     * with `400` and a `restrictions` list (`ActivePaidSubscription`). Without a paid
     * subscription, pending documents do not block deletion.
     *
     * `{ force: true }` skips that check: it cancels the active subscription
     * and also cancels every pending document of the workspace, notifying its
     * signers, before deleting. Neither can be undone. The flag is sent in the
     * request body.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "force": true
     * }
     * ```
     *
     * @param accountId - The workspace to delete.
     * @param options - Deletion options.
     * @param options.force - Cancel the active paid subscription and every
     * pending document (signers are notified), then delete.
     * @returns Nothing on success (`200` with no meaningful body).
     * @throws {ValidationError} If `accountId` is missing or `force` is not a boolean.
     * @throws {ApiError} `400` (with a `restrictions` list) when the workspace
     * has an active paid subscription and `force` was not set; `403` for an
     * OAuth application token, a deactivated membership or a non-owner role;
     * `404` if it does not exist.
     *
     * @example
     * ```ts
     * await client.workspaces.delete('acc_example');
     * // cancel the paid subscription and pending documents, then delete:
     * await client.workspaces.delete('acc_example', { force: true });
     * ```
     */
    async delete(accountId: string, options: { force?: boolean } = {}): Promise<void> {
        assertRecord(options, 'workspace delete options');
        if (options.force !== undefined && typeof options.force !== 'boolean') {
            throw new ValidationError('force must be a boolean');
        }
        const id = this.requireId(accountId, 'Account ID');
        const config = options.force ? { data: { force: true } } : undefined;
        return this.callVoid('Failed to delete workspace', () =>
            this.http.delete(`/accounts/${this.pathSegment(id, 'Account ID')}`, config),
        );
    }
}

// Only the formats the API accepts; it sniffs the bytes, so the label is a courtesy.
function imageContentType(fileName: string): string {
    const name = fileName.toLowerCase();
    if (name.endsWith('.png')) return 'image/png';
    if (name.endsWith('.jpg') || name.endsWith('.jpeg')) return 'image/jpeg';
    if (name.endsWith('.webp')) return 'image/webp';
    return 'application/octet-stream';
}

function validateWorkspaceSender(value: unknown): void {
    if (value !== undefined && value !== 'User' && value !== 'Account') {
        throw new ValidationError('notification_sender_type must be User or Account');
    }
}

function validateWorkspaceColor(value: unknown, name: string): void {
    if (value == null) return;
    if (typeof value !== 'string' || !/^[0-9a-fA-F]{6}$/.test(value)) {
        throw new ValidationError(
            `${name} must be exactly six hexadecimal characters without a leading #, or null`,
        );
    }
}

const IDENTITY_FIELDS = [
    'name', 'taxpayer_id', 'phone_number', 'email', 'municipal_inscription', 'state_inscription', 'company',
] as const;
const ADDRESS_FIELDS = ['line1', 'line2', 'house_number', 'neighborhood', 'city', 'state', 'postal_code'] as const;

/** Copy the listed keys that are set, reading each once. */
function pickDefined(source: object, keys: readonly string[]): Record<string, unknown> {
    const out: Record<string, unknown> = {};
    for (const key of keys) {
        const value = (source as Record<string, unknown>)[key];
        if (value !== undefined) out[key] = value;
    }
    return out;
}
