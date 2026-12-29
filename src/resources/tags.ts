import type { ICreateTagPayload, IDeleteTagResponse, IIdempotencyOptions, ITag, IUpdateTagPayload } from '../types';
import { ValidationError } from '../errors';
import { assertNonEmptyString, assertRecord, cleanListParams, expandParam, idempotencyConfig } from '../utils';
import { BaseResource } from './base';

/** Usage details that tag lists can include. */
export type TagExpansion = 'in_use' | 'documents_count' | 'templates_count' | 'default_for_templates_count';

export const TAG_EXPANSIONS: ReadonlySet<string> = new Set<TagExpansion>([
    'in_use', 'documents_count', 'templates_count', 'default_for_templates_count',
]);

/**
 * Workspace-scoped tags used to label documents and templates.
 *
 * Covers the full Tag section of the API docs:
 *  - `GET    /accounts/{id}/tags`            → {@link list}
 *  - `POST   /accounts/{id}/tags`            → {@link create}
 *  - `PUT    /accounts/{id}/tags/{tag_id}`   → {@link update}
 *  - `DELETE /accounts/{id}/tags/{tag_id}`   → {@link delete}
 *
 * Document-level attach/detach lives on {@link DocumentResource} (`listTags`,
 * `replaceTags`, `addTags`, `detachTag`).
 */
export class TagResource extends BaseResource {
    /**
     * List the workspace's tags (`GET /accounts/{accountId}/tags`).
     *
     * Tags come back ordered by name unless `sort` is given, 20 per page by default
     * (at most 50 with `per-page`). Pass an optional case-insensitive `search`
     * substring to filter by name. Only the requested page is returned: ask
     * for `page: 2`, `page: 3`, … until a page holds fewer tags than the page
     * size.
     *
     * @param params - Optional filters and paging.
     * @param params.search - Optional case-insensitive tag-name substring.
     * @param params.sort - `name` (default), `created_at` or `updated_at`; prefix with `-` for descending.
     * @param params.expand - Usage details to include. Document counts and `in_use` reflect team visibility.
     * @param params.page - Page number, starting at 1.
     * @param params.per-page - Tags per page (default 20; a larger value than
     * 50 answers 50).
     * @param accountId - Override the client's default account ID.
     * @returns The matching tags (list items carry no `resource` field):
     * ```jsonc
     * [
     *   {
     *     "id": "1000000000000000000000000015",
     *     "name": "Contracts",
     *     "in_use": true,                // when requested in expand
     *     "color": "ff8800",              // 6-char hex, no leading '#'
     *     "created_at": "2026-07-18T19:03:45Z",
     *     "updated_at": "2026-07-18T19:03:45Z"
     *   },
     *   {
     *     "id": "100000000000000000000000000c",
     *     "name": "Invoices",
     *     "color": null,                  // no color set
     *     "created_at": "2026-07-18T19:09:03Z",
     *     "updated_at": "2026-07-18T19:09:03Z"
     *   }
     * ]
     * ```
     * @throws {ValidationError} For a missing workspace ID or malformed filters.
     * @throws {ApiError} `400` for invalid filters, `404` for an unknown workspace.
     *
     * @example
     * ```ts
     * const firstPage = await client.tags.list();
     * const contracts = await client.tags.list({ search: 'contract', expand: ['in_use'] });
     *
     * const all: ITag[] = [];
     * for (let page = 1; ; page++) {
     *   const tags = await client.tags.list({ page, 'per-page': 50 });
     *   all.push(...tags);
     *   if (tags.length < 50) break;
     * }
     * ```
     */
    async list(
        params: {
            search?: string;
            page?: number;
            'per-page'?: number;
            sort?: 'name' | '-name' | 'created_at' | '-created_at' | 'updated_at' | '-updated_at';
            expand?: TagExpansion[];
        } = {},
        accountId?: string,
    ): Promise<ITag[]> {
        assertRecord(params, 'tag list parameters');
        if (params.search !== undefined && typeof params.search !== 'string') {
            throw new ValidationError('search must be a string');
        }
        const id = this.accountId(accountId);
        return this.call('Failed to list tags', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/tags`, {
                params: cleanListParams({
                    ...expandParam(params.expand, TAG_EXPANSIONS),
                    search: params.search,
                    sort: params.sort,
                    page: params.page,
                    'per-page': params['per-page'],
                }),
            }),
        );
    }

    /**
     * Create a tag (`POST /accounts/{accountId}/tags`).
     *
     * `color` is an optional 6-char hex string; the API accepts it **with or
     * without** a leading `#` and always stores it **without** — `'#ff8800'`
     * and `'ff8800'` both persist as `'ff8800'`. Omit `color`
     * (or pass `null`) for no color.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "name": "Contracts",
     *   "color": "ff8800"
     * }
     * ```
     *
     * @param payload - `name` (required, max 64 characters; trimmed with
     * internal whitespace collapsed) and optional `color`.
     * @param accountId - Override the client's default account ID.
     * @param options - `idempotencyKey`: new for each tag you mean to create, sent as
     * `Idempotency-Key`. A retry with the same key returns the first tag instead of
     * creating another, and lets the SDK replay a `429`.
     * @returns The created tag:
     * ```jsonc
     * {
     *   "resource": "tag",
     *   "id": "1000000000000000000000000016",
     *   "name": "Contracts",
     *   "color": "ff8800",
     *   "created_at": "2026-07-19T17:24:46Z",
     *   "updated_at": "2026-07-19T17:24:46Z"
     * }
     * ```
     * @throws {ValidationError} If `payload` is not an object, `name` or the
     * idempotency key is empty, or no account ID is available.
     * @throws {ApiError} `409` if a tag with the same name already exists,
     * ignoring case and accents, or with `code` `IdempotencyKeyInUse` while the
     * first request with that key runs. An unknown workspace returns `404`, as
     * does a key whose tag was deleted.
     *
     * @example
     * ```ts
     * const tag = await client.tags.create({ name: 'Contracts', color: '#ff8800' });
     * // → tag.color === 'ff8800'  (the leading '#' is stripped by the API)
     * ```
     */
    async create(
        payload: ICreateTagPayload,
        accountId?: string,
        options: IIdempotencyOptions = {},
    ): Promise<ITag> {
        assertRecord(payload, 'tag payload');
        assertRecord(options, 'tag options');
        const config = idempotencyConfig(options.idempotencyKey);
        assertNonEmptyString(payload.name, 'Tag name');
        validateTagColor(payload.color);
        const id = this.accountId(accountId);
        const body: ICreateTagPayload = { name: payload.name };
        if (payload.color !== undefined) body.color = payload.color;
        return this.call('Failed to create tag', () =>
            this.http.post(
                `/accounts/${this.pathSegment(id, 'Account ID')}/tags`,
                body,
                config,
            ),
        );
    }

    /**
     * Update a tag's name and/or color (`PUT /accounts/{accountId}/tags/{tagId}`).
     *
     * Omit a field to leave it unchanged. Pass `color: null` to clear the color
     * — that `null` is sent in the request body as the documented "clear color"
     * signal (an omitted `color` is not sent at all). As with {@link create}, a
     * leading `#` on `color` is accepted and stripped by the API
     * (`'#112233'` → `'112233'`).
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "name": "Signed contracts",
     *   "color": null
     * }
     * ```
     *
     * @param tagId - The tag to update.
     * @param payload - `name` and/or `color`. `color: null` clears the color;
     * omit a field to leave it unchanged.
     * @param accountId - Override the client's default account ID.
     * @returns The updated tag:
     * ```jsonc
     * {
     *   "resource": "tag",
     *   "id": "1000000000000000000000000016",
     *   "name": "Contracts",
     *   "color": "112233",
     *   "created_at": "2026-07-19T17:24:46Z",
     *   "updated_at": "2026-07-19T17:24:47Z"
     * }
     * ```
     * @throws {ValidationError} If `payload` is not an object, `tagId` is
     * missing, or no account ID is available.
     * @throws {ApiError} `403` unless the member is an owner or organizer; `404` if
     * the tag does not exist; `409` if another tag already uses the new name,
     * ignoring case and accents.
     *
     * @example
     * ```ts
     * // rename + recolor
     * await client.tags.update('1000000000000000000000000016', {
     *   name: 'Signed contracts',
     *   color: '112233',
     * });
     * // clear the color, keep the name
     * await client.tags.update('1000000000000000000000000016', { color: null });
     * ```
     */
    async update(tagId: string, payload: IUpdateTagPayload, accountId?: string): Promise<ITag> {
        assertRecord(payload, 'tag payload');
        if (payload.name !== undefined) assertNonEmptyString(payload.name, 'Tag name');
        // An empty string clears the color too.
        const color = payload.color === '' ? null : payload.color;
        validateTagColor(color);
        const id = this.accountId(accountId);
        const tid = this.requireId(tagId, 'Tag ID');
        // Don't strip `color: null` — null is the documented "clear color" signal.
        const body: Record<string, unknown> = {};
        if (payload.name !== undefined) body['name'] = payload.name;
        if (color !== undefined) body['color'] = color;
        return this.call('Failed to update tag', () =>
            this.http.put(
                `/accounts/${this.pathSegment(id, 'Account ID')}/tags/${this.pathSegment(tid, 'Tag ID')}`,
                body,
            ),
        );
    }

    /**
     * Delete a tag (`DELETE /accounts/{accountId}/tags/{tagId}`).
     *
     * By default the API returns `409` with `code` `TagInUse` if the tag is
     * still attached to any document or template. Pass `{ force: true }` to
     * detach it everywhere first — that adds a `?force=true` query param.
     *
     * @param tagId - The tag to delete.
     * @param options - `force` to detach-and-delete when the tag is still in
     * use, and `accountId` to override the client's default account ID.
     * @param options.force - Detach the tag from documents before deletion.
     * @param options.accountId - Override the client's default workspace.
     * @returns `{ deleted: true }` when the tag was deleted.
     * @throws {ValidationError} If `tagId` is missing, or no account ID is available.
     * @throws {ApiError} `403` in a workspace with teams for a member who does
     * not see every team, or when a role refuses it; `404` if the tag does not exist; `409` with `code`
     * `TagInUse` if the tag is still in use and `force` was not set (retry with
     * `{ force: true }` to detach and delete).
     *
     * @example
     * ```ts
     * const { deleted } = await client.tags.delete('1000000000000000000000000016');
     * // detach from every document/template, then delete
     * await client.tags.delete('1000000000000000000000000016', { force: true });
     * ```
     */
    async delete(
        tagId: string,
        options: { force?: boolean; accountId?: string } = {},
    ): Promise<IDeleteTagResponse> {
        assertRecord(options, 'tag delete options');
        if (options.force !== undefined && typeof options.force !== 'boolean') {
            throw new ValidationError('force must be a boolean');
        }
        const id = this.accountId(options.accountId);
        const tid = this.requireId(tagId, 'Tag ID');
        const params = options.force ? { force: 'true' } : undefined;
        return this.call('Failed to delete tag', () =>
            this.http.delete(
                `/accounts/${this.pathSegment(id, 'Account ID')}/tags/${this.pathSegment(tid, 'Tag ID')}`,
                { params },
            ),
        );
    }
}

function validateTagColor(value: unknown): void {
    if (
        value !== undefined
        && value !== null
        && (typeof value !== 'string' || !/^#?[0-9a-fA-F]{6}$/.test(value))
    ) {
        throw new ValidationError(
            'color must be six hexadecimal characters with an optional leading #, or null',
        );
    }
}
