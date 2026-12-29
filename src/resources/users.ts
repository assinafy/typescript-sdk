import type {
    IAuthenticatedUser,
    IDocumentStatsParams,
    IDocumentStatsRow,
    INotificationPreferences,
    IPushPreferences,
    IUpdateNotificationPreferences,
    IUpdatePushPreferences,
} from '../types';
import { documentStatsParams } from '../support/stats';
import { assertBooleanMap } from '../utils';
import { BaseResource } from './base';

/** Operations for the authenticated Assinafy user. */
export class UserResource extends BaseResource {
    /**
     * Return the authenticated user's profile (`GET /users/self`).
     *
     * Request body: none. Authentication: `X-Api-Key` or Bearer token.
     *
     * @returns The `user` from `{ user, accounts }`. Use `workspaces.list()` for accounts.
     * ```jsonc
     * {
     *   "id": "usr_example",
     *   "name": "John Smith",
     *   "email": "john@example.com",
     *   "telephone": null,
     *   "government_id": null,
     *   "is_email_verified": true,
     *   "has_accepted_terms": true,
     *   "is_mfa_enabled": false,
     *   "is_password_set": true,
     *   "language": "pt-BR",                 // "en", or null until chosen
     *   "created_at": "2026-06-03T03:54:16Z",
     *   "to_be_deleted_at": null
     * }
     * ```
     * @throws {ApiError} `401` when credentials are missing/invalid; `403` for
     * an OAuth access token (read the user from `oauth.getUserInfo()`); `500`
     * when the API cannot load the user.
     *
     * @example
     * ```ts
     * const user = await client.users.getCurrent();
     * console.log(user.email);
     * ```
     */
    async getCurrent(): Promise<IAuthenticatedUser> {
        const result = await this.call<IAuthenticatedUser | { user: IAuthenticatedUser }>(
            'Failed to fetch current user',
            () => this.http.get('/users/self'),
        );
        // Preserve the bare-user return value for both response shapes.
        if (
            result
            && typeof result === 'object'
            && 'user' in result
            && result.user
            && typeof result.user === 'object'
        ) {
            return result.user;
        }
        return result as IAuthenticatedUser;
    }

    /**
     * Return document-funnel KPIs summed across the user's workspaces
     * (`GET /users/self/stats`), leaving out those where team visibility hides
     * documents from the user.
     *
     * @param params - Omit for the latest 12 monthly rows. For daily rows pass
     * `{ granularity: 'daily', month: '2026-06' }`.
     * @returns A zero-filled series: months from the most recent, days from the first:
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
     * @throws {ValidationError} If daily granularity has no month or `month`
     * does not use `YYYY-MM`.
     * @throws {ApiError} `400` for an invalid query, `401` for invalid auth, or
     * `403` for an OAuth access token (it is bound to one workspace: read
     * `workspaces.getStats()` instead).
     *
     * @example
     * ```ts
     * const monthly = await client.users.getStats();
     * const daily = await client.users.getStats({
     *   granularity: 'daily',
     *   month: '2026-06',
     * });
     * ```
     */
    async getStats(params: IDocumentStatsParams = {}): Promise<IDocumentStatsRow[]> {
        return this.call('Failed to fetch current-user document statistics', () =>
            this.http.get('/users/self/stats', { params: documentStatsParams(params) }),
        );
    }

    /**
     * Read the owner's e-mail preferences for documents and plan usage
     * (`GET /users/self/notification-preferences`).
     *
     * Request body: none. Authentication: `X-Api-Key` or Bearer token.
     *
     * @returns The complete sixteen-key preference map:
     * ```json
     * {
     *   "DocumentCompleted": true,
     *   "SignerDeclined": true,
     *   "DocumentCancelled": true,
     *   "DocumentAboutToExpire": true,
     *   "DocumentExpired": true,
     *   "DocumentExpirationReset": true,
     *   "DocumentProcessingFailed": true,
     *   "TemplateProcessingFailed": true,
     *   "SignerWhatsappFailed": true,
     *   "SignerEmailFailed": true,
     *   "ContractRenewalNotice": true,
     *   "ContractExpiring": true,
     *   "ContractExpired": true,
     *   "ContractRenewed": true,
     *   "PlanLimitNear": true,
     *   "PlanLimitReached": true
     * }
     * ```
     * @throws {ApiError} `401` when credentials are missing/invalid; `403` for a
     * third-party OAuth application, whatever its scopes; `500` when the API
     * cannot load the preferences.
     *
     * @example
     * ```ts
     * const preferences = await client.users.getNotificationPreferences();
     * ```
     */
    async getNotificationPreferences(): Promise<INotificationPreferences> {
        return this.call('Failed to fetch notification preferences', () =>
            this.http.get('/users/self/notification-preferences'),
        );
    }

    /**
     * Update the owner's e-mail preferences for documents and plan usage
     * (`PUT /users/self/notification-preferences`). Omitted keys retain their
     * current values; account/security e-mails are not configurable here.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "DocumentCompleted": true,
     *   "SignerDeclined": true,
     *   "DocumentCancelled": true,
     *   "DocumentAboutToExpire": true,
     *   "DocumentExpired": true,
     *   "DocumentExpirationReset": true,
     *   "DocumentProcessingFailed": true,
     *   "TemplateProcessingFailed": true,
     *   "SignerWhatsappFailed": true,
     *   "SignerEmailFailed": true,
     *   "ContractRenewalNotice": true,
     *   "ContractExpiring": true,
     *   "ContractExpired": true,
     *   "ContractRenewed": true,
     *   "PlanLimitNear": true,
     *   "PlanLimitReached": true
     * }
     * ```
     *
     * @param preferences - One or more of the sixteen documented keys, each with
     * a boolean value. Request example:
     * ```json
     * { "DocumentCompleted": true, "SignerDeclined": false }
     * ```
     * @param preferences.DocumentCompleted - Notify when a document completes.
     * @param preferences.SignerDeclined - Notify when a signer declines.
     * @param preferences.DocumentCancelled - Notify when a document is cancelled.
     * @param preferences.DocumentAboutToExpire - Notify before signature expiry.
     * @param preferences.DocumentExpired - Notify after signature expiry.
     * @param preferences.DocumentExpirationReset - Notify after resetting expiry.
     * @param preferences.DocumentProcessingFailed - Notify after document processing fails.
     * @param preferences.TemplateProcessingFailed - Notify after template processing fails.
     * @param preferences.SignerWhatsappFailed - Notify after WhatsApp delivery fails.
     * @param preferences.SignerEmailFailed - Notify when a signature request e-mail cannot be delivered.
     * @param preferences.ContractRenewalNotice - Notify when the contract notice period starts.
     * @param preferences.ContractExpiring - Notify before a tracked contract ends.
     * @param preferences.ContractExpired - Notify when a tracked contract expires.
     * @param preferences.ContractRenewed - Notify when a tracked contract renews.
     * @param preferences.PlanLimitNear - Notify a Free workspace owner when most monthly documents are used.
     * @param preferences.PlanLimitReached - Notify the owner after the final monthly document.
     * @returns The complete updated sixteen-key preference map:
     * ```json
     * {
     *   "DocumentCompleted": true,
     *   "SignerDeclined": false,
     *   "DocumentCancelled": true,
     *   "DocumentAboutToExpire": true,
     *   "DocumentExpired": false,
     *   "DocumentExpirationReset": true,
     *   "DocumentProcessingFailed": true,
     *   "TemplateProcessingFailed": true,
     *   "SignerWhatsappFailed": true,
     *   "SignerEmailFailed": true,
     *   "ContractRenewalNotice": true,
     *   "ContractExpiring": true,
     *   "ContractExpired": true,
     *   "ContractRenewed": true,
     *   "PlanLimitNear": true,
     *   "PlanLimitReached": true
     * }
     * ```
     * @throws {ValidationError} Before requesting when the map is empty or
     * contains a non-boolean value.
     * @throws {ApiError} `400` for an unknown key (nothing is written), `401`
     * for invalid credentials, `403` for a third-party OAuth application, or
     * `500` on a server error.
     *
     * @example
     * ```ts
     * await client.users.updateNotificationPreferences({
     *   SignerDeclined: false,
     *   DocumentExpired: false,
     * });
     * ```
     */
    async updateNotificationPreferences(
        preferences: IUpdateNotificationPreferences,
    ): Promise<INotificationPreferences> {
        assertBooleanMap(preferences, 'notification preferences');
        return this.call('Failed to update notification preferences', () =>
            this.http.put('/users/self/notification-preferences', preferences),
        );
    }

    /**
     * Read which document alerts reach the user as push notifications
     * (`GET /users/self/push-preferences`).
     *
     * Separate from the e-mail preferences. Every key is returned and defaults
     * to `true`; new keys may be added. Not available to third-party OAuth
     * applications (`403`).
     *
     * @returns The push preferences:
     * ```jsonc
     * {
     *   "SignerViewed": true,
     *   "SignerSigned": true,
     *   "DocumentCompleted": true,
     *   "SignerDeclined": true,
     *   "DocumentAboutToExpire": true,
     *   "DocumentExpired": true,
     *   "SignerIdentityReviewRequired": true,   // the review e-mail is always sent
     *   "SignerWhatsappFailed": true
     * }
     * ```
     * @throws {ApiError} `401` for invalid credentials, `403` for an OAuth application token.
     *
     * @example
     * ```ts
     * const push = await client.users.getPushPreferences();
     * ```
     */
    async getPushPreferences(): Promise<IPushPreferences> {
        return this.call('Failed to fetch push preferences', () =>
            this.http.get('/users/self/push-preferences'),
        );
    }

    /**
     * Change which document alerts reach the user as push notifications
     * (`PUT /users/self/push-preferences`).
     *
     * Merges the keys sent; `false` stops that push in every workspace the user
     * belongs to. E-mail is not affected.
     *
     * @param preferences - Keys to change, e.g. `{ SignerViewed: false }`.
     * @returns The full map, as {@link UserResource.getPushPreferences} returns.
     * @throws {ValidationError} If the map is empty or a value is not a boolean.
     * @throws {ApiError} `400` for an unknown code, `403` for an OAuth application token.
     *
     * @example
     * ```ts
     * await client.users.updatePushPreferences({ SignerViewed: false });
     * ```
     */
    async updatePushPreferences(preferences: IUpdatePushPreferences): Promise<IPushPreferences> {
        assertBooleanMap(preferences, 'push preferences');
        return this.call('Failed to update push preferences', () =>
            this.http.put('/users/self/push-preferences', { ...preferences }),
        );
    }
}
