import type {
    ITemplateListParams,
    ITemplateDetailsResponse,
    ITemplateListResponse,
    ITemplateListItem,
    IUpdateTemplatePayload,
} from '../types';
import { ValidationError } from '../errors';
import { assertNonEmptyString, assertRecord, cleanListParams, cleanParams } from '../utils';
import { BaseResource } from './base';
import type { IDocumentUploadOptions } from './documents';
import type { DocumentUploadSource } from './upload';

/**
 * Manage reusable templates.
 *
 * Provides template listing plus compatibility methods for upload,
 * single-template get/update/delete, and page download. Confirm compatibility
 * method availability on the configured host.
 */
export class TemplateResource extends BaseResource {
    /**
     * Create a template by uploading a file (`POST /accounts/{id}/templates`).
     *
     * Compatibility endpoint; confirm availability on the configured host.
     *
     * Accepts a PDF, or a Word or OpenDocument text file (`.doc`, `.docx`,
     * `.odt`), which the API converts to PDF; the filename must carry one of
     * those extensions. The template is created in `Uploaded` status and
     * transitions to `Ready` once the platform finishes processing its pages
     * (`pages` stays empty until then). Configure roles/fields afterwards in the
     * Assinafy editor. As with document uploads, the API derives the display
     * name from the file part's filename, so `options.name` is applied as the
     * filename, with the source file's extension appended when absent, rather
     * than a separate form field.
     *
     * @param source - The file to upload, as a file path or an in-memory buffer.
     * @param options - `name` (display name) and an optional `accountId` override.
     * @param options.name - Multipart filename override; the source file's
     * extension is appended when absent.
     * @param options.team_id - Optional team ID sent as a multipart field. Null leaves the template unfiled.
     * @param options.accountId - Override the client's default workspace.
     * @returns The created template (envelope unwrapped). Response shape:
     * ```jsonc
     * {
     *   "resource": "template",
     *   "team_id": null,
     *   "id": "1000000000000000000000000017",
     *   "name": "NDA template.pdf",
     *   "document_name": "NDA template.pdf",
     *   "message": null,
     *   "status": "Uploaded",
     *   "pages": [],
     *   "roles": [
     *     {
     *       "id": "100000000000000000000000a03",
     *       "name": "TemplateEditor",
     *       "assignment_type": "Editor",
     *       "created_at": "2026-07-19T17:24:48Z",
     *       "updated_at": "2026-07-19T17:24:48Z"
     *     }
     *   ],
     *   "tags": [],
     *   "created_at": "2026-07-19T17:24:47Z",
     *   "updated_at": "2026-07-19T17:24:48Z"
     * }
     * ```
     * @throws {ValidationError} If the file is empty, its name does not end in
     * `.pdf`, `.doc`, `.docx` or `.odt`, its content does not start with that
     * format's signature, it exceeds 25 MB, `name` is blank, no account ID is
     * available, or the API returns no template ID.
     * @throws {ApiError} `400` for a password-protected PDF or one over 2,000
     * pages; `415` for content the API does not recognise as one of the
     * accepted formats.
     *
     * @example
     * ```ts
     * const tmpl = await client.templates.create(
     *   { filePath: './nda.pdf' },
     *   { name: 'NDA template' },
     * );
     * // → status: 'Uploaded'; name stored as 'NDA template.pdf'
     * ```
     */
    async create(
        source: DocumentUploadSource,
        options: Omit<IDocumentUploadOptions, 'idempotencyKey'> = {},
    ): Promise<ITemplateDetailsResponse> {
        assertRecord(options, 'template upload options');
        const id = this.accountId(options.accountId);
        const template = await this.uploadFile<ITemplateDetailsResponse>(
            `/accounts/${this.pathSegment(id, 'Account ID')}/templates`,
            source,
            options,
            {
                errorLabel: 'Failed to create template',
                missingId: 'Template upload succeeded but no template ID was returned',
            },
        );

        this.logger.info('Template created', { templateId: template.id });
        return template;
    }

    /**
     * List templates for the workspace (`GET /accounts/{id}/templates`).
     *
     * Pagination lives in the response **headers** and is surfaced on `meta`.
     * Each item is an {@link ITemplateListItem} carrying `pages[]` (each with an
     * API-key-authenticated `download_url`), so there is no need to `get()` a
     * template again just to read its rendered pages. Prefer
     * {@link TemplateResource.downloadPage} to download the image bytes.
     *
     * @param params - `search`, comma-separated `status` or `tags`, `sort` by
     * `name` or `updated_at` (prefix with `-` for descending order),
     * `expand: 'default_document_tags'` to include those tags,
     * `page`, and `per-page` (the SDK normalizes
     * `per_page` → `per-page`, the only spelling the API honors).
     * @param accountId - Override the client's default account ID.
     * @returns Matching templates, with pagination in `meta`. Each item:
     * ```jsonc
     * {
     *   "team_id": null,
     *   "id": "1000000000000000000000000017",
     *   "name": "NDA template.pdf",
     *   "document_name": "nda.pdf",
     *   "message": null,
     *   "status": "Ready",
     *   "pages": [
     *     {
     *       "id": "1000000000000000000000000018",
     *       "number": 1,
     *       "height": 1651,
     *       "width": 1275,
     *       "download_url": "https://api.assinafy.com.br/v1/accounts/…/templates/…/pages/…/download",
     *       "fields": []
     *     }
     *   ],
     *   "roles": [
     *     { "id": "100000000000000000000000a03", "name": "TemplateEditor", "assignment_type": "Editor" }
     *   ],
     *   "tags": [],
     *   "created_at": "2026-07-19T17:24:47Z",
     *   "updated_at": "2026-07-19T17:24:51Z"
     * }
     * ```
     * @throws {ValidationError} For a missing workspace ID or malformed filters.
     * @throws {ApiError} `400` for invalid filters, `404` for an unknown workspace.
     *
     * @example
     * ```ts
     * const { data, meta } = await client.templates.list({ search: 'nda', 'per-page': 20 });
     * ```
     */
    async list(params: ITemplateListParams = {}, accountId?: string): Promise<ITemplateListResponse> {
        const id = this.accountId(accountId);
        return this.callList<ITemplateListItem>('Failed to list templates', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/templates`, {
                params: cleanListParams(params),
            }),
        );
    }

    /**
     * Get a template by ID (`GET /accounts/{id}/templates/{template_id}`).
     *
     * Compatibility endpoint; confirm availability on the configured host.
     *
     * Returns the same shape as {@link TemplateResource.list} plus
     * `default_document_tags` (the tags auto-applied to every document created
     * from this template) and `resource`. Both endpoints return `pages` with
     * per-page API-key-authenticated `download_url`, so fetching a template
     * again purely to read its pages is unnecessary. Prefer
     * {@link TemplateResource.downloadPage} to download the image bytes.
     *
     * @param templateId - The template to fetch.
     * @param accountId - Override the client's default account ID.
     * @returns The full template. Response shape (`status: 'Ready'`):
     * ```jsonc
     * {
     *   "resource": "template",
     *   "team_id": null,
     *   "id": "1000000000000000000000000017",
     *   "name": "NDA template.pdf",
     *   "document_name": "nda.pdf",
     *   "message": null,
     *   "status": "Ready",
     *   "pages": [
     *     {
     *       "id": "1000000000000000000000000018",
     *       "number": 1,
     *       "height": 1651,
     *       "width": 1275,
     *       "download_url": "https://api.assinafy.com.br/v1/accounts/…/templates/…/pages/…/download",
     *       "fields": []
     *     }
     *   ],
     *   "roles": [
     *     {
     *       "id": "100000000000000000000000a03",
     *       "name": "TemplateEditor",
     *       "assignment_type": "Editor",
     *       "created_at": "2026-07-19T17:24:48Z",
     *       "updated_at": "2026-07-19T17:24:48Z"
     *     }
     *   ],
     *   "tags": [],
     *   "created_at": "2026-07-19T17:24:47Z",
     *   "updated_at": "2026-07-19T17:24:51Z",
     *   "default_document_tags": []
     * }
     * ```
     * @throws {ValidationError} If `templateId` is missing or no account ID is available.
     * @throws {ApiError} `404` if the template does not exist.
     *
     * @example
     * ```ts
     * const tmpl = await client.templates.get('1000000000000000000000000017');
     * if (tmpl.status === 'Ready') console.log(tmpl.pages?.length ?? 0);
     * ```
     */
    async get(templateId: string, accountId?: string): Promise<ITemplateDetailsResponse> {
        const id = this.accountId(accountId);
        const tmplId = this.requireId(templateId, 'Template ID');
        return this.call('Failed to fetch template', () =>
            this.http.get(
                `/accounts/${this.pathSegment(id, 'Account ID')}/templates/${this.pathSegment(tmplId, 'Template ID')}`,
            ),
        );
    }

    /**
     * Update a template's `name` and/or default `message`
     * (`PUT /accounts/{id}/templates/{template_id}`).
     *
     * Compatibility endpoint; confirm availability on the configured host.
     *
     * `message` is the default invitation message applied to documents created
     * from this template. Omit a field to leave it unchanged — the SDK strips
     * `undefined` keys before sending. Unlike uploads, `name` here is a plain
     * display name and is **not** forced to end in `.pdf`.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "name": "Service agreement.pdf",
     *   "message": "Please sign this document."
     * }
     * ```
     *
     * @param templateId - The template to update.
     * @param payload - `name` and/or `message`; both optional.
     * @param accountId - Override the client's default account ID.
     * @returns The updated template, as {@link TemplateResource.get} without
     * `default_document_tags`. Response shape:
     * ```jsonc
     * {
     *   "resource": "template",
     *   "team_id": null,
     *   "id": "1000000000000000000000000017",
     *   "name": "NDA v2",
     *   "document_name": "nda.pdf",
     *   "message": "Please sign",
     *   "status": "Ready",
     *   "pages": [
     *     { "id": "1000000000000000000000000018", "number": 1, "height": 1651, "width": 1275, "download_url": "https://api.assinafy.com.br/v1/…/download", "fields": [] }
     *   ],
     *   "roles": [
     *     { "id": "100000000000000000000000a03", "name": "TemplateEditor", "assignment_type": "Editor" }
     *   ],
     *   "tags": [],
     *   "created_at": "2026-07-19T17:24:47Z",
     *   "updated_at": "2026-07-19T17:24:52Z"
     * }
     * ```
     * @throws {ValidationError} If `templateId` is missing or no account ID is available.
     * @throws {ApiError} `404` if the template does not exist; `400` on an invalid payload.
     *
     * @example
     * ```ts
     * await client.templates.update(templateId, { name: 'NDA v2', message: 'Please sign' });
     * ```
     */
    async update(
        templateId: string,
        payload: IUpdateTemplatePayload,
        accountId?: string,
    ): Promise<ITemplateDetailsResponse> {
        assertRecord(payload, 'template update payload');
        if (payload.name !== undefined) assertNonEmptyString(payload.name, 'name');
        if (payload.message !== undefined && typeof payload.message !== 'string') {
            throw new ValidationError('message must be a string');
        }
        const id = this.accountId(accountId);
        const tmplId = this.requireId(templateId, 'Template ID');
        const body = cleanParams({
            name: payload.name,
            message: payload.message,
        });
        return this.call('Failed to update template', () =>
            this.http.put(
                `/accounts/${this.pathSegment(id, 'Account ID')}/templates/${this.pathSegment(tmplId, 'Template ID')}`,
                body,
            ),
        );
    }

    /**
     * Delete a template (`DELETE /accounts/{id}/templates/{template_id}`).
     *
     * Compatibility endpoint; confirm availability on the configured host.
     *
     * The API responds with an empty `data` payload; this method resolves to
     * `void`.
     *
     * @param templateId - The template to delete.
     * @param accountId - Override the client's default account ID.
     * @returns Nothing (`Promise<void>`) on success.
     * @throws {ValidationError} If `templateId` is missing or no account ID is available.
     * @throws {ApiError} `400` unless the template status is `Ready` or
     * `Failed`; `403` when the member's role refuses it; `404` if the template
     * does not exist.
     *
     * @example
     * ```ts
     * await client.templates.delete('1000000000000000000000000017');
     * ```
     */
    async delete(templateId: string, accountId?: string): Promise<void> {
        const id = this.accountId(accountId);
        const tmplId = this.requireId(templateId, 'Template ID');
        return this.callVoid('Failed to delete template', () =>
            this.http.delete(
                `/accounts/${this.pathSegment(id, 'Account ID')}/templates/${this.pathSegment(tmplId, 'Template ID')}`,
            ),
        );
    }

    /**
     * Download a template page as a JPEG
     * (`GET /accounts/{id}/templates/{template_id}/pages/{page_id}/download`).
     *
     * Compatibility endpoint; confirm availability on the configured host.
     *
     * Used by template editors to render page thumbnails on the client. The
     * matching API-key-authenticated `download_url` is also returned on each
     * `template.pages[]` entry; this wrapper supplies the required credentials.
     *
     * @param templateId - The template that owns the page.
     * @param pageId - The page to download (`pages[].id` from `get()`/`list()`).
     * @param accountId - Override the client's default account ID.
     * @returns The page rendering as a {@link Buffer} of JPEG bytes.
     * @throws {ValidationError} If `templateId` or `pageId` is missing, or no
     * account ID is available.
     * @throws {ApiError} `404` if the template or page does not exist.
     *
     * @example
     * ```ts
     * const tmpl = await client.templates.get('1000000000000000000000000017');
     * const jpeg = await client.templates.downloadPage(tmpl.id, tmpl.pages[0].id);
     * await fs.promises.writeFile('page-1.jpg', jpeg);
     * ```
     */
    async downloadPage(templateId: string, pageId: string, accountId?: string): Promise<Buffer> {
        const id = this.accountId(accountId);
        const tmplId = this.requireId(templateId, 'Template ID');
        const pid = this.requireId(pageId, 'Page ID');
        return this.callBinary('Failed to download template page', () =>
            this.http.get<ArrayBuffer>(
                `/accounts/${this.pathSegment(id, 'Account ID')}/templates/${this.pathSegment(tmplId, 'Template ID')}/pages/${this.pathSegment(pid, 'Page ID')}/download`,
                { responseType: 'arraybuffer' },
            ),
        );
    }
}
