import { ValidationError } from '../errors';
import type {
    DocumentRetentionPeriod,
    IDocumentRetention,
    IDocumentRetentionSetting,
    IHiddenDocument,
    IListParams,
    PaginatedResult,
} from '../types';
import { cleanListParams } from '../utils';
import { BaseResource } from './base';

const PERIODS = new Set<DocumentRetentionPeriod>(['P3M', 'P6M', 'P12M', 'P24M', 'P60M']);

/**
 * Owner-only document retention. Use an API key or user token. OAuth applications
 * cannot use these routes. Listing and restoring hidden documents work on any plan.
 * The other operations require Pro, Enterprise or an eligible Enterprise contract.
 */
export class RetentionResource extends BaseResource {
    /**
     * Read the retention period (`GET /accounts/{accountId}/document-retention`).
     * @param accountId - Override the client's default workspace.
     * @returns The current setting. A null period disables new hidings.
     * ```jsonc
     * { "period": "P12M" }
     * ```
     * @throws {ValidationError} For a missing or invalid workspace ID.
     * @throws {ApiError} `401` for invalid credentials, `403` for role, token or plan restrictions, `404` for an unknown workspace.
     * @example
     * ```ts
     * const { period } = await client.retention.getPeriod();
     * ```
     */
    async getPeriod(accountId?: string): Promise<IDocumentRetentionSetting> {
        return this.call('Failed to read retention period', () => this.http.get(this.workspacePath(accountId)));
    }

    /**
     * Set the retention period (`PUT /accounts/{accountId}/document-retention`).
     *
     * Sends `{ "period": "P12M" }` or `{ "period": null }`. Applies retroactively
     * to eligible finished documents. Owners receive seven days' notice before
     * hiding. Erasure follows 30 days later. Changing the setting withdraws
     * pending notices but does not rescue documents already hidden.
     * @param period - P3M, P6M, P12M, P24M, P60M or explicit null to turn off.
     * @param accountId - Override the client's default workspace.
     * @returns The saved setting.
     * ```jsonc
     * { "period": "P12M" }
     * ```
     * @throws {ValidationError} For an invalid period or workspace ID.
     * @throws {ApiError} `400` for a refused period, `401`, `403` for role, token or plan restrictions, `404` for an unknown workspace.
     * @example
     * ```ts
     * await client.retention.setPeriod('P12M');
     * ```
     */
    async setPeriod(period: DocumentRetentionPeriod | null, accountId?: string): Promise<IDocumentRetentionSetting> {
        if (period !== null && !PERIODS.has(period)) {
            throw new ValidationError('period must be P3M, P6M, P12M, P24M, P60M or null');
        }
        return this.call('Failed to set retention period', () =>
            this.http.put(this.workspacePath(accountId), { period }),
        );
    }

    /**
     * Read a document's retention state (`GET /documents/{documentId}/retention`).
     * @param documentId - Workspace document ID.
     * @returns The announced hiding date (null if none) and permanent exemption.
     * ```jsonc
     * { "deletes_on": "2027-01-08", "kept": false }
     * ```
     * @throws {ValidationError} For a missing or invalid ID.
     * @throws {ApiError} `401`, `403` for role, token or plan restrictions, `404` for an unknown document.
     * @example
     * ```ts
     * const state = await client.retention.get(documentId);
     * ```
     */
    async get(documentId: string): Promise<IDocumentRetention> {
        return this.call('Failed to read document retention', () => this.http.get(this.documentPath(documentId)));
    }

    /**
     * Permanently exempt a document (`PUT /documents/{documentId}/retention/keep`).
     * Takes no body. Cancels any announced hiding. Repeating it has no effect.
     * @param documentId - Workspace document ID.
     * @returns The updated state.
     * ```jsonc
     * { "deletes_on": null, "kept": true }
     * ```
     * @throws {ValidationError} For a missing or invalid ID.
     * @throws {ApiError} `401`, `403` for role, token or plan restrictions, `404` for an unknown
     * document or one already hidden (use `restore()`).
     * @example
     * ```ts
     * await client.retention.keep(documentId);
     * ```
     */
    async keep(documentId: string): Promise<IDocumentRetention> {
        return this.call('Failed to keep document', () => this.http.put(`${this.documentPath(documentId)}/keep`));
    }

    /**
     * List restorable documents (`GET /accounts/{accountId}/document-retention/hidden`).
     * @param params - Pagination query.
     * @param params.page - One-based page number.
     * @param params.per-page - Rows per page, default 20, maximum 100.
     * @param params.per_page - Alias for `per-page`.
     * @param accountId - Override the client's default workspace.
     * @returns Most recently hidden first. Erasure waits while the plan is ineligible.
     * ```jsonc
     * { "data": [{ "id": "doc-1", "name": "Contract.pdf", "hidden_on": "2027-01-08", "erases_on": "2027-02-07" }],
     *   "meta": { "current_page": 1, "per_page": 20, "total": 1, "last_page": 1 } }
     * ```
     * @throws {ValidationError} For invalid params or workspace ID.
     * @throws {ApiError} `401`, `403` for role or token restrictions, `404` for an unknown workspace.
     * @example
     * ```ts
     * const page = await client.retention.listHidden({ page: 1, per_page: 100 });
     * ```
     */
    async listHidden(
        params: Pick<IListParams, 'page' | 'per-page' | 'per_page'> = {},
        accountId?: string,
    ): Promise<PaginatedResult<IHiddenDocument>> {
        return this.callList('Failed to list hidden documents', () =>
            this.http.get(`${this.workspacePath(accountId)}/hidden`, { params: cleanListParams(params) }),
        );
    }

    /**
     * Restore a hidden document (`PUT /accounts/{accountId}/document-retention/hidden/{documentId}/restore`).
     * Takes no body. Keeps the team the document is filed under now and permanently exempts the
     * document. An already visible document stays unchanged.
     * @param documentId - Document ID from listHidden().
     * @param accountId - Override the client's default workspace.
     * @returns Retention state after restoration.
     * ```jsonc
     * { "deletes_on": null, "kept": true }
     * ```
     * @throws {ValidationError} For a missing or invalid ID.
     * @throws {ApiError} `401`, `403` for role or token restrictions, `404` for a missing or manually deleted document, `410` once erasure starts.
     * @example
     * ```ts
     * await client.retention.restore(documentId);
     * ```
     */
    async restore(documentId: string, accountId?: string): Promise<IDocumentRetention> {
        const id = this.pathSegment(documentId, 'Document ID');
        return this.call('Failed to restore document', () =>
            this.http.put(`${this.workspacePath(accountId)}/hidden/${id}/restore`),
        );
    }

    private workspacePath(accountId?: string): string {
        return `/accounts/${this.pathSegment(this.accountId(accountId), 'Account ID')}/document-retention`;
    }

    private documentPath(documentId: string): string {
        return `/documents/${this.pathSegment(documentId, 'Document ID')}/retention`;
    }
}
