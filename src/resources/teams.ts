import type {
    ICreateTeamPayload,
    IEnvelope,
    IIdempotencyOptions,
    IRenameDocumentResponse,
    ITemplateDetailsResponse,
    ITeam,
    ITeamCredentialReach,
    ITeamMembersResult,
    ITeamMoveResult,
    IUpdateCredentialReachPayload,
    IUpdateTeamPayload,
    TeamVisibility,
} from '../types';
import { ValidationError } from '../errors';
import { assertBooleanMap, assertNonEmptyString, assertRecord, cleanParams, idempotencyConfig, requireIdList } from '../utils';
import { BaseResource } from './base';

/**
 * Teams split a workspace's documents, envelopes and templates: an item filed under a
 * team is seen by its members (or only by its sender, per the team's
 * `visibility`) and by owners; an item under no team is seen by everyone.
 * `sender` visibility covers documents and envelopes: every member of the team
 * sees its templates.
 *
 * Creating teams, adding members and filing into a team need the Teams plan
 * feature (`403 PlanRestricted`); listing, removing and taking items out of a
 * team do not. Team management is owners-only. OAuth applications need
 * `teams:read` to list and `teams:write` to change teams; credential reach is
 * for an API key or user token only.
 */
export class TeamResource extends BaseResource {
    /**
     * List the workspace's teams, by name (`GET /accounts/{accountId}/teams`).
     *
     * @param accountId - Override the client's default account ID.
     * @returns Every team:
     * ```jsonc
     * [{
     *   "id": "1000000000000000000000000001",
     *   "name": "Legal",
     *   "visibility": "team",                   // or "sender": each document or envelope seen by its sender (and owners)
     *   "member_ids": ["1000000000000000000000000002"],
     *   "created_at": "2026-12-10T12:00:00Z",
     *   "updated_at": "2026-12-10T12:00:00Z"
     * }]
     * ```
     * @throws {ValidationError} If no account ID is available.
     * @throws {ApiError} `403` for a non-member or a token without `teams:read`.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * const teams = await client.teams.list();
     * ```
     */
    async list(accountId?: string): Promise<ITeam[]> {
        return this.call('Failed to list teams', () => this.http.get(this.teamsPath(accountId)));
    }

    /**
     * Create a team (`POST /accounts/{accountId}/teams`). Owners only.
     *
     * Request body: `{ "name": "Legal", "visibility": "team" }`.
     *
     * @param payload - `name` (up to 64 characters) and optional `visibility`
     * (`team`, the default also for null, or `sender`).
     * @param accountId - Override the client's default account ID.
     * @param options - `idempotencyKey`: new for each team you mean to create, sent as
     * `Idempotency-Key`. A retry with the same key returns the first team instead of
     * creating another, and lets the SDK replay a `429`.
     * @returns The created {@link ITeam}, with an empty `member_ids`:
     * ```jsonc
     * {
     *   "id": "1000000000000000000000000001",
     *   "name": "Legal",
     *   "visibility": "team",
     *   "member_ids": [],
     *   "created_at": "2026-12-10T12:00:00Z",
     *   "updated_at": "2026-12-10T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If `name` or the idempotency key is blank.
     * @throws {ApiError} `400` for an invalid name or visibility; `403` for a
     * non-owner or without the Teams feature (`PlanRestricted`); `409` with
     * `code` `IdempotencyKeyInUse` while the first request with that key runs.
     * An unknown workspace returns `404`, as does a key whose team was deleted.
     *
     * @example
     * ```ts
     * const team = await client.teams.create({ name: 'Legal', visibility: 'sender' });
     * ```
     */
    async create(
        payload: ICreateTeamPayload,
        accountId?: string,
        options: IIdempotencyOptions = {},
    ): Promise<ITeam> {
        assertRecord(payload, 'team payload');
        assertRecord(options, 'team options');
        const config = idempotencyConfig(options.idempotencyKey);
        const { name, visibility } = payload;
        // Null means the default, which only creation has.
        const body = teamBody({ name, visibility: visibility ?? undefined });
        assertNonEmptyString(body['name'], 'name');
        return this.call('Failed to create team', () => this.http.post(this.teamsPath(accountId), body, config));
    }

    /**
     * Rename a team or change its visibility
     * (`PUT /accounts/{accountId}/teams/{teamId}`). Owners only.
     *
     * @param teamId - Team ID.
     * @param payload - Only the fields that change: `name`, `visibility`.
     * @param accountId - Override the client's default account ID.
     * @returns The updated {@link ITeam}:
     * ```jsonc
     * {
     *   "id": "1000000000000000000000000001",
     *   "name": "Legal and compliance",
     *   "visibility": "team",
     *   "member_ids": ["1000000000000000000000000002"],
     *   "created_at": "2026-12-10T12:00:00Z",
     *   "updated_at": "2026-12-10T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If `teamId` is missing or the payload is not an object.
     * @throws {ApiError} `400` for an invalid value; `403` for a non-owner or
     * without the Teams feature (`PlanRestricted`); `404` for an unknown team.
     *
     * @example
     * ```ts
     * await client.teams.update(teamId, { name: 'Legal and compliance' });
     * ```
     */
    async update(teamId: string, payload: IUpdateTeamPayload, accountId?: string): Promise<ITeam> {
        assertRecord(payload, 'team payload');
        return this.call('Failed to update team', () =>
            this.http.put(this.teamPath(teamId, accountId), teamBody(payload)),
        );
    }

    /**
     * Delete a team (`DELETE /accounts/{accountId}/teams/{teamId}`). Owners only.
     *
     * A team that still holds documents, envelopes or templates answers `409` unless
     * `team_id` says where they go: another team's ID, or `null` for none
     * (the whole workspace sees them; sent as an empty `team_id=`).
     *
     * @param teamId - Team to delete.
     * @param options - `team_id`: where its documents, envelopes and templates go first.
     * @param accountId - Override the client's default account ID.
     * @returns Nothing; the API's `{ "deleted": true }` is discarded.
     * @throws {ValidationError} If `teamId` is missing or `team_id` is blank.
     * @throws {ApiError} `400` when `team_id` names no team of the workspace or
     * this team; `403` for a non-owner, or `PlanRestricted` when moving into a
     * team without the Teams feature; `404`; `409` when the team still holds items
     * and no `team_id` was given.
     *
     * @example
     * ```ts
     * await client.teams.delete(teamId, { team_id: null }); // its items go to no team
     * ```
     */
    async delete(teamId: string, options: { team_id?: string | null } = {}, accountId?: string): Promise<void> {
        assertRecord(options, 'team delete options');
        const config = options.team_id === undefined
            ? {}
            // `null` must still reach the API as a present-but-empty parameter.
            : { params: { team_id: targetTeam(options.team_id) ?? '' } };
        return this.callVoid('Failed to delete team', () => this.http.delete(this.teamPath(teamId, accountId), config));
    }

    /**
     * Add members to a team (`POST /accounts/{accountId}/teams/{teamId}/members`).
     * Owners only.
     *
     * Request body: `{ "user_ids": ["1000000000000000000000000002"] }`.
     * The answer lists the credentials of each member requested, already in the
     * team or not (none for an OAuth application), so their reach can be widened or narrowed with {@link TeamResource.setCredentialReach}.
     *
     * @param teamId - Team ID.
     * @param userIds - Workspace member user IDs (at least one).
     * @param accountId - Override the client's default account ID.
     * @returns The team and the added members' credentials:
     * ```jsonc
     * {
     *   "team": { "id": "1000000000000000000000000001", "name": "Legal", "visibility": "team",
     *             "member_ids": ["1000000000000000000000000002"], "created_at": "…", "updated_at": "…" },
     *   "credentials": [{
     *     "user_id": "1000000000000000000000000002",
     *     "api_key": false,                    // their API key sees only what they see
     *     "oauth_grants": [{ "id": "1000000000000000000000000003", "client": "Example CRM", "workspace_wide": false }]
     *   }]                                     // empty for an OAuth application
     * }
     * ```
     * @throws {ValidationError} If `teamId` is missing or `userIds` is empty or malformed.
     * @throws {ApiError} `400` for a user who is not a member; `403` for a non-owner
     * or without the Teams feature (`PlanRestricted`); `404` for an unknown team.
     *
     * @example
     * ```ts
     * const { team, credentials } = await client.teams.addMembers(teamId, [userId]);
     * ```
     */
    async addMembers(teamId: string, userIds: string[], accountId?: string): Promise<ITeamMembersResult> {
        const ids = requireIdList(userIds, 'userIds');
        if (ids.length === 0) throw new ValidationError('userIds must list at least one member');
        return this.call('Failed to add team members', () =>
            this.http.post(`${this.teamPath(teamId, accountId)}/members`, { user_ids: ids }),
        );
    }

    /**
     * Remove a member from a team
     * (`DELETE /accounts/{accountId}/teams/{teamId}/members/{userId}`). Owners only.
     *
     * @param teamId - Team ID.
     * @param userId - Member user ID.
     * @param accountId - Override the client's default account ID.
     * @returns The team without the member:
     * ```jsonc
     * {
     *   "id": "1000000000000000000000000001",
     *   "name": "Legal",
     *   "visibility": "team",
     *   "member_ids": [],
     *   "created_at": "2026-12-10T12:00:00Z",
     *   "updated_at": "2026-12-10T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If an ID is missing or invalid.
     * @throws {ApiError} `403` for a non-owner, `404` for an unknown team or member.
     *
     * @example
     * ```ts
     * await client.teams.removeMember(teamId, userId);
     * ```
     */
    async removeMember(teamId: string, userId: string, accountId?: string): Promise<ITeam> {
        return this.call('Failed to remove team member', () =>
            this.http.delete(`${this.teamPath(teamId, accountId)}/members/${this.pathSegment(userId, 'User ID')}`),
        );
    }

    /**
     * Move everything a team holds (`PUT /accounts/{accountId}/teams/{teamId}/move`).
     * Owners only.
     *
     * Request body: `{ "team_id": "1000000000000000000000000004" }`, or
     * `{ "team_id": null }` for no team. Moving into a team needs the Teams
     * feature; taking items out does not. Documents hidden by retention move too:
     * with `null`, restoring one shows it to the whole workspace. Scheduled sends of the moved
     * documents still go at their time.
     *
     * @param teamId - Team whose documents, envelopes and templates move.
     * @param targetTeamId - Destination team ID, or `null` for none.
     * @param accountId - Override the client's default account ID.
     * @returns How many moved: `{ "documents": 12, "envelopes": 2, "templates": 3 }`.
     * @throws {ValidationError} If `teamId` is missing or `targetTeamId` is blank.
     * @throws {ApiError} `400` when the target is no team of the workspace or this
     * team; `403` for a non-owner, or `PlanRestricted` when moving into a team
     * without the Teams feature; `404` for an unknown team.
     *
     * @example
     * ```ts
     * const { documents } = await client.teams.moveAll(teamId, null);
     * ```
     */
    async moveAll(teamId: string, targetTeamId: string | null, accountId?: string): Promise<ITeamMoveResult> {
        const body = { team_id: targetTeam(targetTeamId) };
        return this.call('Failed to move team items', () =>
            this.http.put(`${this.teamPath(teamId, accountId)}/move`, body),
        );
    }

    /**
     * File a document under a team, or under none (`PUT /documents/{documentId}/team`).
     *
     * An owner moves any document; its sender moves it into a team they
     * belong to. Only an owner can take it out of every team (`null`). A
     * document of an envelope moves with its envelope: use
     * {@link TeamResource.moveEnvelope}.
     *
     * @param documentId - Document ID.
     * @param teamId - Team ID, or `null` for none.
     * @returns The document (unexpanded: no `pages` or `assignment`), with its new `team_id`:
     * ```jsonc
     * {
     *   "id": "1000000000000000000000000004",
     *   "name": "nda.pdf",
     *   "status": "pending_signature",
     *   "team_id": "1000000000000000000000000001", // null: no team
     *   "tags": [],
     *   "created_at": "2026-12-10T12:00:00Z",
     *   "updated_at": "2026-12-10T12:05:00Z"
     *   // … the remaining Document fields
     * }
     * ```
     * @throws {ValidationError} If `documentId` is missing or `teamId` is blank.
     * @throws {ApiError} `400` for an unknown team; `403` for a caller who may not
     * move it (or `PlanRestricted`); `404` for an unknown document.
     *
     * @example
     * ```ts
     * await client.teams.moveDocument(document.id, team.id);
     * ```
     */
    async moveDocument(documentId: string, teamId: string | null): Promise<IRenameDocumentResponse> {
        const body = { team_id: targetTeam(teamId) };
        return this.call('Failed to move document to team', () =>
            this.http.put(`/documents/${this.pathSegment(documentId, 'Document ID')}/team`, body),
        );
    }

    /**
     * File an envelope and its documents under a team, or under none
     * (`PUT /accounts/{accountId}/envelopes/{envelopeId}/team`).
     *
     * An owner moves any envelope; its sender moves it into a team they belong
     * to when every document it has held is theirs. Only an owner can take it
     * out of every team (`null`).
     *
     * @param envelopeId - Envelope ID.
     * @param teamId - Team ID, or `null` for none.
     * @param accountId - Override the client's default account ID.
     * @returns The {@link IEnvelope}, with its new `team_id`:
     * ```jsonc
     * {
     *   "resource": "envelope",
     *   "id": "1000000000000000000000000006",
     *   "name": "Onboarding",
     *   "message": null,
     *   "documents": [{ "id": "1000000000000000000000000004", "name": "nda.pdf" }],
     *   "counts": { "pending_signature": 1 },
     *   "signing_urls": [],
     *   "team_id": null,                        // the team, or null: no team
     *   "created_at": "2026-12-10T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If `envelopeId` is missing or `teamId` is blank.
     * @throws {ApiError} `400` for an unknown team; `403` for a caller who may not
     * move it (or `PlanRestricted`); `404` for an unknown envelope.
     *
     * @example
     * ```ts
     * await client.teams.moveEnvelope(envelope.id, team.id);
     * ```
     */
    async moveEnvelope(envelopeId: string, teamId: string | null, accountId?: string): Promise<IEnvelope> {
        const body = { team_id: targetTeam(teamId) };
        return this.call('Failed to move envelope to team', () =>
            this.http.put(
                `${this.accountPath(accountId)}/envelopes/${this.pathSegment(envelopeId, 'Envelope ID')}/team`,
                body,
            ),
        );
    }

    /**
     * Move a template (`PUT /accounts/{accountId}/templates/{templateId}/team`).
     *
     * Send `{ "team_id": "team-1" }` or `{ "team_id": null }`. Future documents
     * inherit the team. Previously sent documents keep their filing.
     *
     * @param templateId - Template to move.
     * @param teamId - A team the creator belongs to. Owners can choose any team or null for none.
     * @param accountId - Override the client's default workspace.
     * @returns The updated template, with its pages, roles and tags.
     * ```jsonc
     * {
     *   "resource": "template", "id": "tpl-1", "team_id": "team-1",
     *   "name": "Agreement.pdf", "document_name": "Agreement.pdf", "message": null,
     *   "status": "Ready", "pages": [], "roles": [], "tags": [], "default_document_tags": [],
     *   "created_at": "2026-12-10T12:00:00Z", "updated_at": "2026-12-17T10:00:00Z"
     * }
     * ```
     * @throws {ValidationError} For missing IDs or a blank team ID.
     * @throws {ApiError} `400` for an invalid team, `401` without credentials,
     * `403` for permissions, plan or missing `templates:write`, `404` for an inaccessible template.
     * @example
     * ```ts
     * await client.teams.moveTemplate(template.id, team.id);
     * ```
     */
    async moveTemplate(templateId: string, teamId: string | null, accountId?: string): Promise<ITemplateDetailsResponse> {
        const body = { team_id: targetTeam(teamId) };
        return this.call('Failed to move template to team', () =>
            this.http.put(
                `${this.accountPath(accountId)}/templates/${this.pathSegment(templateId, 'Template ID')}/team`,
                body,
            ),
        );
    }

    /**
     * Read whether a member's credentials see every team
     * (`GET /accounts/{accountId}/members/{userId}/credentials`).
     *
     * Owners only, with an API key or user token; OAuth applications get `403`
     * whatever their scopes.
     *
     * @param userId - Member user ID.
     * @param accountId - Override the client's default account ID.
     * @returns The reach:
     * ```jsonc
     * {
     *   "api_key": true,                       // false: sees only what the member sees, or no key
     *   "oauth_grants": [{ "id": "1000000000000000000000000003", "client": "Example CRM", "workspace_wide": false }]
     * }
     * ```
     * @throws {ValidationError} If `userId` is missing.
     * @throws {ApiError} `403` for a non-owner or an OAuth application, `404` for
     * an unknown member.
     *
     * @example
     * ```ts
     * const reach = await client.teams.getCredentialReach(userId);
     * ```
     */
    async getCredentialReach(userId: string, accountId?: string): Promise<ITeamCredentialReach> {
        return this.call('Failed to fetch credential reach', () => this.http.get(this.credentialsPath(userId, accountId)));
    }

    /**
     * Widen or narrow what a member's credentials see
     * (`PUT /accounts/{accountId}/members/{userId}/credentials`).
     *
     * Request body: `{ "api_key": false, "oauth_grants": { "1000000000000000000000000003": true } }`.
     * `true` lets the credential see every team and needs the Teams feature;
     * `false` narrows it to what the member sees and never does. An API key
     * keeps its reach when rotated. Owners only, with an API key or user token.
     *
     * @param userId - Member user ID.
     * @param payload - `api_key` and/or `oauth_grants` (grant ID → reach), booleans only.
     * @param accountId - Override the client's default account ID.
     * @returns The updated {@link ITeamCredentialReach}:
     * ```jsonc
     * {
     *   "api_key": false,                      // true: sees every team
     *   "oauth_grants": [{ "id": "1000000000000000000000000003", "client": "Example CRM", "workspace_wide": true }]
     * }
     * ```
     * @throws {ValidationError} If `userId` is missing or a reach is not a boolean.
     * @throws {ApiError} `400` for an unknown grant; `403` for a non-owner, an
     * OAuth application, or widening without the Teams feature (`PlanRestricted`);
     * `404` for an unknown member.
     *
     * @example
     * ```ts
     * await client.teams.setCredentialReach(userId, { api_key: false });
     * ```
     */
    async setCredentialReach(
        userId: string,
        payload: IUpdateCredentialReachPayload,
        accountId?: string,
    ): Promise<ITeamCredentialReach> {
        assertRecord(payload, 'credential reach payload');
        // The body is built from the values validated here, so a getter or a
        // Map cannot drop a narrowing on its way to the wire.
        const { api_key: apiKey, oauth_grants: grants } = payload;
        const body: IUpdateCredentialReachPayload = {};
        // A string such as "false" could read as truthy server-side and widen access.
        if (apiKey !== undefined) {
            if (typeof apiKey !== 'boolean') throw new ValidationError('api_key must be a boolean');
            body.api_key = apiKey;
        }
        if (grants !== undefined) {
            const prototype: unknown = grants === null || typeof grants !== 'object' ? undefined : Object.getPrototypeOf(grants);
            if (prototype !== Object.prototype && prototype !== null) {
                throw new ValidationError('oauth_grants must be a plain object of grant IDs');
            }
            // Read each grant once: what is validated is what is sent.
            const snapshot = { ...grants };
            // An empty map changes no grant, as the API allows.
            if (Object.keys(snapshot).length > 0) assertBooleanMap(snapshot, 'oauth_grants');
            body.oauth_grants = snapshot;
        }
        return this.call('Failed to update credential reach', () =>
            this.http.put(this.credentialsPath(userId, accountId), body),
        );
    }

    private accountPath(accountId?: string): string {
        return `/accounts/${this.pathSegment(this.accountId(accountId), 'Account ID')}`;
    }

    private teamsPath(accountId?: string): string {
        return `${this.accountPath(accountId)}/teams`;
    }

    private teamPath(teamId: string, accountId?: string): string {
        return `${this.teamsPath(accountId)}/${this.pathSegment(teamId, 'Team ID')}`;
    }

    private credentialsPath(userId: string, accountId?: string): string {
        return `${this.accountPath(accountId)}/members/${this.pathSegment(userId, 'User ID')}/credentials`;
    }
}

/**
 * Read each team field once, so a getter cannot drop `visibility` on its way to
 * the wire. A blank visibility would fall back to `team` server-side and widen
 * a sender-only team, so only the two values are accepted.
 */
function teamBody(payload: {
    name?: string | undefined;
    visibility?: TeamVisibility | undefined;
}): Record<string, unknown> {
    const { name, visibility } = payload;
    if (visibility !== undefined && visibility !== 'team' && visibility !== 'sender') {
        throw new ValidationError('visibility must be team or sender');
    }
    return cleanParams({ name, visibility });
}

/** A destination team: an ID, or `null` for none (never an empty string). */
function targetTeam(teamId: unknown): string | null {
    if (teamId === null) return null;
    assertNonEmptyString(teamId, 'team_id');
    return teamId;
}
