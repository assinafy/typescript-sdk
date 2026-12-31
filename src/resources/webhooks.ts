import type {
    IWebhookDispatch,
    IWebhookEndpoint,
    IWebhookEndpointCreatePayload,
    IWebhookEndpointCreateResponse,
    IWebhookEndpointSecret,
    IWebhookEndpointSecretRotation,
    IWebhookEndpointUpdatePayload,
    IWebhookDispatchListParams,
    IWebhookEventTypeInfo,
    IWebhookRegisterPayload,
    IWebhookSubscription,
    PaginatedResult,
    WebhookEventType,
} from '../types';
import { ValidationError } from '../errors';
import { assertRecord, cleanListParams, isEmail } from '../utils';
import { BaseResource } from './base';

/**
 * Default webhook events applied by {@link WebhookResource.register} and
 * {@link WebhookResource.createEndpoint} when the caller omits `events` (or
 * passes an empty array).
 */
export const DEFAULT_WEBHOOK_EVENTS: readonly WebhookEventType[] = Object.freeze([
    'document_ready',
    'document_prepared',
    'signer_signed_document',
    'signer_rejected_document',
    'document_processing_failed',
]);

export class WebhookResource extends BaseResource {
    /**
     * Update the account's oldest webhook endpoint, creating it if the account
     * has none (`PUT /accounts/{accountId}/webhooks/subscriptions`). Accounts
     * with several endpoints should use {@link WebhookResource.updateEndpoint}.
     *
     * When `events` is omitted or empty, {@link DEFAULT_WEBHOOK_EVENTS} is used
     * (`document_ready`, `document_prepared`, `signer_signed_document`,
     * `signer_rejected_document`, `document_processing_failed`).
     * OAuth tokens need the `webhooks:write` scope.
     *
     * On a workspace with no endpoint the API inserts the endpoint row before it
     * checks `url` and `email`, so even a request answered with `400` leaves an
     * endpoint behind. That row takes the free plan's only slot and carries
     * `url`/`email` `null` until a valid registration fills them in.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "events": [
     *     "document_ready",
     *     "document_prepared"
     *   ],
     *   "is_active": true,
     *   "url": "https://myapp.example.com/webhooks/assinafy",
     *   "email": "operations@example.com"
     * }
     * ```
     *
     * @param payload - Subscription details. `url` and `email` are required;
     * `events` defaults to {@link DEFAULT_WEBHOOK_EVENTS} and `is_active`
     * defaults to `true`.
     * @param accountId - Override the client's default account ID.
     * @returns The saved subscription. Response shape:
     * ```jsonc
     * {
     *   "url": "https://example.com/hook",
     *   "email": "ops@example.com",
     *   "events": [
     *     "document_ready",
     *     "document_prepared",
     *     "signer_signed_document",
     *     "signer_rejected_document",
     *     "document_processing_failed"
     *   ],
     *   "is_active": true,
     *   "is_held": false,
     *   "held_since": null,
     *   "updated_at": "2026-07-18T02:36:02Z" // no `id` / `created_at` are returned
     * }
     * ```
     * @throws {ValidationError} If `url` / `email` is invalid, `events` /
     * `is_active` has the wrong type, or no account ID is available.
     * @throws {ApiError} If the API rejects the subscription, including `403`
     * when an OAuth token lacks `webhooks:write`.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * // Subscribe to a specific set of events:
     * await client.webhooks.register({
     *   url: 'https://example.com/hook',
     *   email: 'ops@example.com',
     *   events: ['signer_signed_document', 'document_ready'],
     * });
     *
     * // Omit `events` to fall back to DEFAULT_WEBHOOK_EVENTS:
     * await client.webhooks.register({ url: 'https://example.com/hook', email: 'ops@example.com' });
     * ```
     */
    async register(
        payload: IWebhookRegisterPayload,
        accountId?: string,
    ): Promise<IWebhookSubscription> {
        const fields = validateWebhookFields(payload, true);
        const id = this.accountId(accountId);
        const body = {
            url: fields.url,
            email: fields.email,
            events: fields.events,
            is_active: fields.is_active ?? true,
        };

        this.logger.info('Registering webhook');

        return this.call('Failed to register webhook', () =>
            this.http.put(
                `/accounts/${this.pathSegment(id, 'Account ID')}/webhooks/subscriptions`,
                body,
            ),
        );
    }

    /**
     * Fetch the account's oldest webhook endpoint in the legacy subscription
     * shape (`GET /accounts/{accountId}/webhooks/subscriptions`). Accounts with
     * several endpoints should use {@link WebhookResource.listEndpoints}.
     * OAuth tokens need the `account:read` scope.
     *
     * Reading never creates an endpoint: a workspace without one gets a blank
     * subscription with `url: null`, not a `404`.
     *
     * @param accountId - Override the client's default account ID.
     * @returns The subscription. Response shape:
     * ```jsonc
     * {
     *   "url": "https://webhooks.example.com/assinafy",
     *   "email": "ops@example.com",
     *   "events": [
     *     "document_ready",
     *     "document_prepared"
     *     // …5 more (7 total)
     *   ],
     *   "is_active": false,
     *   "is_held": false,
     *   "held_since": null,
     *   "updated_at": "2026-07-18T02:36:02Z"
     * }
     * ```
     * Blank shape when the workspace has no endpoint:
     * ```jsonc
     * {
     *   "events": [],
     *   "is_active": true,
     *   "url": null,
     *   "email": null,
     *   "is_held": false,
     *   "held_since": null,
     *   "updated_at": null
     * }
     * ```
     * @throws {ValidationError} If no account ID is available.
     * @throws {ApiError} `401` for invalid credentials, `403` when an OAuth
     * token lacks `account:read`, `404` for an unknown workspace.
     *
     * @example
     * ```ts
     * const sub = await client.webhooks.get();
     * if (sub.url === null) {
     *   // no subscription configured yet
     * } else if (!sub.is_active) {
     *   // exists but deliveries are paused
     * }
     * ```
     */
    async get(accountId?: string): Promise<IWebhookSubscription> {
        const id = this.accountId(accountId);
        return this.call<IWebhookSubscription>('Failed to fetch webhook subscription', () =>
            this.http.get(
                `/accounts/${this.pathSegment(id, 'Account ID')}/webhooks/subscriptions`,
            ),
        );
    }

    /**
     * Deactivate the account's oldest webhook endpoint
     * (`PUT /accounts/{accountId}/webhooks/inactivate`). Other endpoints are
     * unaffected; use {@link WebhookResource.updateEndpoint} with
     * `is_active: false` to target a specific one.
     *
     * The endpoint is retained (with its `url` and `events`) and simply stops
     * firing. Re-enable it with {@link WebhookResource.updateEndpoint} and
     * `{ is_active: true }`: that needs no URL and resets the failure count.
     * {@link WebhookResource.register} re-validates the URL as HTTPS, so it
     * cannot re-enable an endpoint whose stored URL is a legacy `http://` one.
     * OAuth tokens need the `webhooks:write` scope.
     *
     * On a workspace with no endpoint this creates an inactive one with `url`
     * and `email` `null`, which takes the free plan's only slot.
     *
     * @param accountId - Override the client's default account ID.
     * @returns The subscription with `is_active` flipped to `false`. Response
     * shape:
     * ```jsonc
     * {
     *   "url": "https://example.com/hook",
     *   "email": "ops@example.com",
     *   "events": [
     *     "document_ready",
     *     "document_prepared",
     *     "signer_signed_document",
     *     "signer_rejected_document",
     *     "document_processing_failed"
     *   ],
     *   "is_active": false,
     *   "is_held": false,
     *   "held_since": null,
     *   "updated_at": "2026-07-18T02:36:02Z"
     * }
     * ```
     * @throws {ValidationError} If no account ID is available.
     * @throws {ApiError} If the API rejects the request, including `403` when
     * an OAuth token lacks `webhooks:write`.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * const sub = await client.webhooks.inactivate();
     * console.log(sub.is_active); // false
     *
     * // Later, re-enable the same endpoint:
     * const [endpoint] = await client.webhooks.listEndpoints();
     * if (endpoint) await client.webhooks.updateEndpoint(endpoint.id, { is_active: true });
     * ```
     */
    async inactivate(accountId?: string): Promise<IWebhookSubscription> {
        const id = this.accountId(accountId);
        this.logger.info('Inactivating webhook subscription');
        return this.call('Failed to inactivate webhook subscription', () =>
            this.http.put(`/accounts/${this.pathSegment(id, 'Account ID')}/webhooks/inactivate`),
        );
    }

    /**
     * List currently supported webhook event types
     * (`GET /webhooks/event-types`). This is a global, account-independent
     * catalog.
     *
     * @returns The server-controlled event catalog with human-readable
     * descriptions. Event types can be added over time, so callers should not
     * depend on a fixed count or order. Response shape:
     * ```jsonc
     * [
     *   {
     *     "id": "document_uploaded",
     *     "description": "Triggered when the User has uploaded a Document"
     *   },
     *   {
     *     "id": "document_metadata_ready",
     *     "description": "Triggered when the document is ready to be prepared. The document has been normalized to PDF and its pages are available."
     *   },
     *   {
     *     "id": "signature_reminder_sent",
     *     "description": "Triggered when a reminder went out to a Signer, beside signature_requested"
     *   },
     *   {
     *     "id": "signature_request_delivery_failed",
     *     "description": "Triggered when WhatsApp or the e-mail service reports that an invitation or a reminder to a Signer could not be delivered"
     *   },
     *   {
     *     "id": "signature_request_delivered",
     *     "description": "Triggered when the e-mail service reports an e-mailed invitation or reminder delivered to a Signer; once per message"
     *   },
     *   {
     *     "id": "signature_request_opened",
     *     "description": "Triggered when an e-mailed invitation or reminder to a Signer is first opened, or a link in it clicked; once per message, and approximate"
     *   },
     *   {
     *     "id": "document_expiring",
     *     "description": "Triggered when the signing deadline is less than 24 hours away and the Signers still to sign are warned; once per deadline"
     *   },
     *   {
     *     "id": "document_expired",
     *     "description": "Triggered when the signing deadline passed with signatures missing; the document status becomes expired"
     *   }
     * ]
     * ```
     * Subscribe explicitly to `document_approved`, `approval_rejected`,
     * `signer_handoff` and `signer_replaced` for approval and transfer decisions.
     * Each affected document has its own event.
     *
     * Reminder and deadline events (their `subject` is the Document):
     * - `signature_reminder_sent` — a reminder went out, alongside a
     *   `signature_requested`; `payload.notification_method` is `email` or `whatsapp`.
     * - `document_expiring` — the deadline is under 24 hours away; pending
     *   signers were warned.
     * - `document_expired` — the deadline passed; the document status is `expired`.
     *
     * Delivery events (their `subject` is the Signer; sent once per message,
     * for an envelope on the document the invitation went from):
     * - `signature_request_delivery_failed` — WhatsApp or the e-mail service
     *   reported an invitation or reminder as undeliverable (an e-mail bounced,
     *   was rejected, or was marked as spam after delivery); the signer's
     *   `notification_history` gives the `error_code`.
     * - `signature_request_delivered` — an e-mail reached the signer's mailbox.
     * - `signature_request_opened` — an e-mail was opened or a link in it
     *   clicked; approximate, since prefetching or link scanners can count as
     *   an opening. Neither e-mail event is listed in document activities.
     *
     * OAuth tokens need the `documents:read` scope.
     * @throws {ApiError} If the API rejects the request.
     *
     * @example
     * ```ts
     * const types = await client.webhooks.listEventTypes();
     * const ids = types.map((t) => t.id);
     * ```
     */
    async listEventTypes(): Promise<IWebhookEventTypeInfo[]> {
        return this.call('Failed to list webhook event types', () =>
            this.http.get('/webhooks/event-types'),
        );
    }

    /**
     * List webhook delivery history for the workspace
     * (`GET /accounts/{accountId}/webhooks`). Pagination info (if any) is
     * attached in `meta`.
     *
     * Assinafy treats any `2xx` response as success. Retriable failures get up
     * to six attempts about ten minutes apart. After ten failed deliveries in
     * a row, the endpoint is paused and probed after 3, 15 and 60 minutes, then
     * every six hours. A successful delivery or probe resumes the endpoint and
     * replays missed events oldest first. Response bodies are truncated to
     * 2,000 bytes and delivery entries are retained for seven days. `payload`
     * and `response_body` are `null` unless the caller owns the workspace.
     * OAuth tokens need the `documents:read` scope.
     *
     * @param params - Optional filters and pagination:
     *   - `endpoint_id` — only deliveries to this webhook endpoint.
     *   - `event` — restrict to a single {@link WebhookEventType}
     *     (e.g. `'signer_signed_document'`).
     *   - `delivered` — `true`/`false` to filter by delivery success.
     *   - `from` / `to` — Unix epoch seconds bounding `created_at`, both included.
     *   - `sort` — `created_at` or `delivered`; prefix with `-` for descending
     *     (default `-created_at`).
     *   - `page` — 1-based page number.
     *   - `per-page` — page size (`per_page` is normalized to `per-page`).
     * @param accountId - Override the client's default account ID.
     * @returns Delivery records, with pagination in `meta`. Each item:
     * ```jsonc
     * {
     *   "resource": "activity_dispatching_history",
     *   "id": "1000000000000000000000000019",
     *   "event": "signature_requested",
     *   "activity_id": 8629,
     *   "endpoint_id": "10000000000000000000000000000001", // null once the endpoint is deleted
     *   "endpoint": "https://example.com/hook",
     *   "payload": {
     *     // the full event body that was POSTed to `endpoint`:
     *     // { id, event, object: <document + assignment>, origin, message,
     *     //   payload: { signer_email, signer_full_name, notification_method, ... },
     *     //   subject: <User, Signer or Account; the Document for
     *     //     signature_reminder_sent, document_expiring, document_expired>,
     *     //   account_id, created_at }   // every `*_at` here is an ISO string
     *   },
     *   "delivered": true,
     *   "webhook_id": "10000000000000000000000000000002",
     *   "attempt": 1,
     *   "kind": "scheduled",
     *   "will_retry": false,
     *   "http_status": 200,
     *   "response_body": "{ ... }", // receiving endpoint body, cut after 2,000 bytes
     *   "error": null,
     *   "created_at": "2026-07-15T20:04:36Z",
     *   "updated_at": "2026-07-15T20:04:36Z"
     * }
     * ```
     * @throws {ValidationError} If no account ID is available.
     * @throws {ApiError} `403` in a workspace with teams for a member who does
     * not see every team, or when a role refuses it.
     * Invalid filters return `400`. An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * // Only failed deliveries, newest page first:
     * const { data, meta } = await client.webhooks.listDispatches({
     *   delivered: false,
     *   'per-page': 20,
     * });
     * for (const dispatch of data) {
     *   if (!dispatch.delivered) await client.webhooks.retryDispatch(dispatch.id);
     * }
     * ```
     */
    async listDispatches(
        params: IWebhookDispatchListParams = {},
        accountId?: string,
    ): Promise<PaginatedResult<IWebhookDispatch>> {
        const id = this.accountId(accountId);
        return this.callList<IWebhookDispatch>('Failed to list webhook dispatches', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/webhooks`, {
                params: cleanListParams(params as unknown as Record<string, unknown>),
            }),
        );
    }

    /**
     * Retry delivery of a specific webhook dispatch
     * (`POST /accounts/{accountId}/webhooks/{historyId}/retry`). Delivers the
     * entry's event once more to the endpoint that received it, now.
     *
     * The body is rebuilt from the current state of the event's `object` (the
     * document as it is today), not copied from the original delivery, so it
     * can differ from the stored `payload`. The `webhook-id` header matches the
     * original delivery's, so a receiver deduplicating on it sees the same event.
     * The attempt is never retried automatically. One that gets through lifts the
     * pause of an active endpoint. OAuth tokens need the
     * `webhooks:write` scope.
     *
     * @param dispatchId - The dispatch (delivery history) ID to re-send, as
     * returned by {@link WebhookResource.listDispatches}.
     * @param accountId - Override the client's default account ID.
     * @returns A newly created delivery-history record for the retry attempt;
     * its ID is distinct from the original dispatch. Response
     * shape:
     * ```jsonc
     * {
     *   "resource": "activity_dispatching_history",
     *   "id": "1000000000000000000000000019",
     *   "event": "signature_requested",
     *   "activity_id": 8629,
     *   "endpoint_id": "10000000000000000000000000000001",
     *   "endpoint": "https://example.com/hook",
     *   "payload": { }, // the event body as re-sent, built from the object's current state
     *   "delivered": true,
     *   "webhook_id": "10000000000000000000000000000002", // same as the original delivery
     *   "attempt": 2,
     *   "kind": "manual",
     *   "will_retry": false,
     *   "http_status": 200,
     *   "response_body": "{ ... }", // cut after 2,000 bytes
     *   "error": null,
     *   "created_at": "2026-07-15T20:04:36Z",
     *   "updated_at": "2026-07-15T20:05:10Z"
     * }
     * ```
     * @throws {ValidationError} If `dispatchId` is empty or no account ID is
     * available.
     * @throws {ApiError} `400` when the endpoint is inactive, no longer
     * subscribes to the event, or the entry is a `webhook_test` delivery; `403`
     * when the entry belongs to another workspace, its endpoint was deleted, or
     * an OAuth token lacks `webhooks:write`; `404` for an unknown entry.
     *
     * @example
     * ```ts
     * const dispatch = await client.webhooks.retryDispatch('1000000000000000000000000019');
     * console.log(dispatch.delivered);
     * ```
     */
    async retryDispatch(dispatchId: string, accountId?: string): Promise<IWebhookDispatch> {
        const id = this.accountId(accountId);
        const did = this.requireId(dispatchId, 'Dispatch ID');
        return this.call('Failed to retry webhook dispatch', () =>
            this.http.post(
                `/accounts/${this.pathSegment(id, 'Account ID')}/webhooks/${this.pathSegment(did, 'Dispatch ID')}/retry`,
            ),
        );
    }

    /**
     * List the account's webhook endpoints, oldest first
     * (`GET /accounts/{accountId}/webhooks/endpoints`). OAuth tokens need the
     * `account:read` scope.
     *
     * @param accountId - Override the client's default account ID.
     * @param params - Optional endpoint filters.
     * @param params.url - Match the exact registered endpoint URL.
     * @returns Every endpoint (1 on free plans, up to 3 on paid plans):
     * ```jsonc
     * [
     *   {
     *     "id": "10000000000000000000000000000001",
     *     "resource": "activity_event_subscription",
     *     "name": "ERP",
     *     "url": "https://example.com/webhooks/assinafy",
     *     "email": "ops@example.com",
     *     "events": ["document_ready", "signer_signed_document"],
     *     "is_active": true,
     *     "is_held": false,
     *     "held_since": null,
     *     "signing_enabled": true, // deliveries carry a `webhook-signature` header
     *     "created_at": "2026-10-01T12:00:00Z",
     *     "updated_at": "2026-10-01T12:00:00Z"
     *   }
     * ]
     * ```
     * @throws {ValidationError} If no account ID is available.
     * @throws {ApiError} `403` for insufficient access or `404` for an unknown workspace.
     *
     * @example
     * ```ts
     * const endpoints = await client.webhooks.listEndpoints();
     * const signed = endpoints.filter((endpoint) => endpoint.signing_enabled);
     * ```
     */
    async listEndpoints(accountId?: string, params: { url?: string } = {}): Promise<IWebhookEndpoint[]> {
        assertRecord(params, 'webhook endpoint filters');
        if (params.url !== undefined) validateWebhookUrl(params.url, true);
        const path = this.endpointsPath(accountId);
        return this.call('Failed to list webhook endpoints', () =>
            this.http.get(path, params.url === undefined ? undefined : { params: { url: params.url } }),
        );
    }

    /**
     * Register a URL to receive the account's webhook events
     * (`POST /accounts/{accountId}/webhooks/endpoints`).
     *
     * An account can have 1 endpoint, or up to 3 on paid plans. Each endpoint
     * of a workspace needs a different `url`. With `signing_enabled: true` the
     * API returns a signing `secret` in this creation response. Store it now:
     * OAuth applications cannot call {@link WebhookResource.getEndpointSecret},
     * but they can rotate a lost secret. When `events` is omitted or
     * empty, {@link DEFAULT_WEBHOOK_EVENTS} is sent. OAuth tokens need the
     * `webhooks:write` scope.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "url": "https://example.com/webhooks/assinafy",
     *   "email": "ops@example.com",
     *   "events": ["document_ready", "signer_signed_document"],
     *   "name": "ERP",              // optional label
     *   "is_active": true,          // defaults to true
     *   "signing_enabled": true     // defaults to false
     * }
     * ```
     *
     * @param payload - Endpoint details. `url` (absolute HTTPS) and `email`
     * are required; `events`, `name`, `is_active` and `signing_enabled` are
     * optional.
     * @param accountId - Override the client's default account ID.
     * @returns The created endpoint:
     * ```jsonc
     * {
     *   "resource": "activity_event_subscription",
     *   "id": "10000000000000000000000000000001",
     *   "name": "ERP",
     *   "url": "https://example.com/webhooks/assinafy",
     *   "email": "ops@example.com",
     *   "events": ["document_ready", "signer_signed_document"],
     *   "is_active": true,
     *   "is_held": false,
     *   "held_since": null,
     *   "signing_enabled": true, // deliveries carry a `webhook-signature` header
     *   "secret": "whsec_c2VjcmV0", // only in this response when signing is enabled
     *   "created_at": "2026-10-01T12:00:00Z",
     *   "updated_at": "2026-10-01T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If a field is malformed or no account ID is
     * available.
     * @throws {ApiError} `400` if another endpoint already uses `url`; `403`
     * with `code` `PlanRestricted` when the plan's endpoint limit is reached,
     * or `403` when an OAuth token lacks `webhooks:write`.
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * const endpoint = await client.webhooks.createEndpoint({
     *   name: 'ERP',
     *   url: 'https://example.com/webhooks/assinafy',
     *   email: 'ops@example.com',
     *   events: ['document_ready', 'signer_signed_document'],
     *   signing_enabled: true,
     * });
     * if (endpoint.secret) await secretStore.save(endpoint.id, endpoint.secret);
     * ```
     */
    async createEndpoint(
        payload: IWebhookEndpointCreatePayload,
        accountId?: string,
    ): Promise<IWebhookEndpointCreateResponse> {
        const fields = validateWebhookFields(payload, true);
        const path = this.endpointsPath(accountId);
        this.logger.info('Creating webhook endpoint');
        return this.call('Failed to create webhook endpoint', () =>
            this.http.post(path, fields),
        );
    }

    /**
     * Retrieve one webhook endpoint
     * (`GET /accounts/{accountId}/webhooks/endpoints/{endpointId}`). OAuth
     * tokens need the `account:read` scope.
     *
     * @param endpointId - The endpoint ID.
     * @param accountId - Override the client's default account ID.
     * @returns The endpoint:
     * ```jsonc
     * {
     *   "resource": "activity_event_subscription",
     *   "id": "10000000000000000000000000000001",
     *   "name": "ERP",
     *   "url": "https://example.com/webhooks/assinafy",
     *   "email": "ops@example.com",
     *   "events": ["document_ready", "signer_signed_document"],
     *   "is_active": true,
     *   "is_held": false,
     *   "held_since": null,
     *   "signing_enabled": true, // deliveries carry a `webhook-signature` header
     *   "created_at": "2026-10-01T12:00:00Z",
     *   "updated_at": "2026-10-01T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If `endpointId` is empty or no account ID is
     * available.
     * @throws {ApiError} `404` if the endpoint does not exist.
     *
     * @example
     * ```ts
     * const endpoint = await client.webhooks.getEndpoint('10000000000000000000000000000001');
     * ```
     */
    async getEndpoint(endpointId: string, accountId?: string): Promise<IWebhookEndpoint> {
        const path = this.endpointPath(endpointId, accountId);
        return this.call('Failed to fetch webhook endpoint', () => this.http.get(path));
    }

    /**
     * Change a webhook endpoint
     * (`PUT /accounts/{accountId}/webhooks/endpoints/{endpointId}`). Only the
     * fields sent are updated; a changed `url` must be HTTPS, publicly
     * routable, and different from every other endpoint in the workspace.
     *
     * `signing_enabled: true` generates a secret if the endpoint has none and
     * keeps the current one otherwise; `false` discards the secret. When this
     * request turns signing on, the response includes the new `secret` once.
     * `is_active: true` (or a new `url`) ends a delivery pause and resets the
     * failure count; it needs no `url`, so it also re-enables an endpoint whose
     * stored URL is a legacy `http://` one. `name: null` clears the label.
     * OAuth tokens need the `webhooks:write` scope.
     *
     * Request body (`application/json`, every field optional):
     * ```jsonc
     * {
     *   "url": "https://example.com/webhooks/assinafy",
     *   "email": "ops@example.com",
     *   "events": ["document_ready"],
     *   "name": "ERP",               // null clears the label
     *   "is_active": false,
     *   "signing_enabled": true
     * }
     * ```
     *
     * @param endpointId - The endpoint ID.
     * @param payload - Fields to change; at least one is required. `url`
     * (absolute HTTPS; omit an unchanged legacy HTTP address), `email`, `events`,
     * `name` (string, or `null` to clear), `is_active` and `signing_enabled`.
     * @param accountId - Override the client's default account ID.
     * @returns The updated endpoint:
     * ```jsonc
     * {
     *   "resource": "activity_event_subscription",
     *   "id": "10000000000000000000000000000001",
     *   "name": "ERP",
     *   "url": "https://example.com/webhooks/assinafy",
     *   "email": "ops@example.com",
     *   "events": ["document_ready", "signer_signed_document"],
     *   "is_active": true,
     *   "is_held": false,
     *   "held_since": null,
     *   "signing_enabled": true, // deliveries carry a `webhook-signature` header
     *   "secret": "whsec_c2VjcmV0", // only when this request turned signing on
     *   "created_at": "2026-10-01T12:00:00Z",
     *   "updated_at": "2026-10-01T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If `endpointId` is empty, the payload is empty
     * or malformed, or no account ID is available.
     * @throws {ApiError} `400` if another endpoint already uses `url`; `404` if
     * the endpoint does not exist.
     *
     * @example
     * ```ts
     * // Pause one endpoint without touching the others:
     * await client.webhooks.updateEndpoint(endpoint.id, { is_active: false });
     * ```
     */
    async updateEndpoint(
        endpointId: string,
        payload: IWebhookEndpointUpdatePayload,
        accountId?: string,
    ): Promise<IWebhookEndpointCreateResponse> {
        const fields = validateWebhookFields(payload, false);
        const path = this.endpointPath(endpointId, accountId);
        this.logger.info('Updating webhook endpoint');
        return this.call('Failed to update webhook endpoint', () => this.http.put(path, fields));
    }

    /**
     * Stop delivering events to an endpoint and free its plan slot
     * (`DELETE /accounts/{accountId}/webhooks/endpoints/{endpointId}`). Its
     * delivery history is kept with `endpoint_id: null`. OAuth tokens need the
     * `webhooks:write` scope.
     *
     * @param endpointId - The endpoint ID.
     * @param accountId - Override the client's default account ID.
     * @returns Resolves once deleted (the API answers `{ "data": [] }`).
     * @throws {ValidationError} If `endpointId` is empty or no account ID is
     * available.
     * @throws {ApiError} `404` if the endpoint does not exist.
     *
     * @example
     * ```ts
     * await client.webhooks.deleteEndpoint('10000000000000000000000000000001');
     * ```
     */
    async deleteEndpoint(endpointId: string, accountId?: string): Promise<void> {
        const path = this.endpointPath(endpointId, accountId);
        this.logger.info('Deleting webhook endpoint');
        await this.callVoid('Failed to delete webhook endpoint', () => this.http.delete(path));
    }

    /**
     * Delete a webhook endpoint using its registered URL
     * (`DELETE /accounts/{accountId}/webhooks/endpoints?url=…`).
     *
     * No request body. The query URL must match the registered value exactly.
     * Frees its plan slot; OAuth applications need `webhooks:write`.
     *
     * @param url - Exact registered HTTP(S) endpoint URL, including its query.
     * @param accountId - Override the client's default workspace.
     * @returns Resolves on acknowledgement (`{ "status": 200, "data": [] }`).
     * @throws {ValidationError} If the URL is invalid or the account is missing.
     * @throws {ApiError} `400` for a missing URL; `401` for invalid credentials;
     * `403` for missing scope; `404` if no endpoint uses the URL; `500` on failure.
     * @example
     * ```ts
     * await client.webhooks.deleteEndpointByUrl('https://example.com/webhooks/assinafy');
     * ```
     */
    async deleteEndpointByUrl(url: string, accountId?: string): Promise<void> {
        validateWebhookUrl(url, true);
        const path = this.endpointsPath(accountId);
        return this.callVoid('Failed to delete webhook endpoint', () =>
            this.http.delete(path, { params: { url } }),
        );
    }

    /**
     * Return the secret that signs deliveries to an endpoint
     * (`GET /accounts/{accountId}/webhooks/endpoints/{endpointId}/secret`).
     * Pass it to {@link AssinafyClient} as `webhookSecret` to verify deliveries
     * with `webhookVerifier.verifySignature()`. Not available to OAuth
     * applications; use an API key.
     *
     * @param endpointId - The endpoint ID.
     * @param accountId - Override the client's default account ID.
     * @returns The Standard Webhooks secret:
     * ```jsonc
     * { "secret": "whsec_ZXhhbXBsZS1zaWduaW5nLXNlY3JldA==" }
     * ```
     * @throws {ValidationError} If `endpointId` is empty or no account ID is
     * available.
     * @throws {ApiError} `400` when signing is disabled on the endpoint; `404`
     * if it does not exist.
     *
     * @example
     * ```ts
     * const { secret } = await client.webhooks.getEndpointSecret(endpoint.id);
     * // store `secret` with your other credentials, never in source control
     * ```
     */
    async getEndpointSecret(
        endpointId: string,
        accountId?: string,
    ): Promise<IWebhookEndpointSecret> {
        const path = `${this.endpointPath(endpointId, accountId)}/secret`;
        return this.call('Failed to fetch webhook endpoint secret', () => this.http.get(path));
    }

    /**
     * Replace an endpoint's signing secret and return the new one
     * (`POST /accounts/{accountId}/webhooks/endpoints/{endpointId}/secret/rotate`).
     *
     * Without `keep_previous` the old secret stops at once: update the receiver
     * immediately. With `keep_previous: true` both secrets sign deliveries for
     * 24 hours (each delivery carries one `v1,` entry per secret, which
     * `webhookVerifier.verifySignature()` already accepts), so the receiver can
     * switch without dropping events; rotating again ends the overlap. OAuth
     * tokens need the `webhooks:write` scope.
     *
     * @param endpointId - The endpoint ID.
     * @param accountId - Override the client's default account ID.
     * @param options - `keep_previous`: keep the old secret signing for 24 hours.
     * @returns The new secret:
     * ```jsonc
     * {
     *   "secret": "whsec_bmV3LWtleS1iYXNlNjQtZW5jb2RlZA==",
     *   "previous_secret_expires_at": "2026-11-12T14:00:00Z"   // only with keep_previous: true
     * }
     * ```
     * @throws {ValidationError} If `endpointId` is empty, no account ID is
     * available, or `keep_previous` is not a boolean.
     * @throws {ApiError} `400` when signing is disabled on the endpoint; `404`
     * if it does not exist.
     *
     * @example
     * ```ts
     * const { secret } = await client.webhooks.rotateEndpointSecret(endpoint.id, undefined, {
     *   keep_previous: true,
     * });
     * await secretStore.put('assinafy-webhook-secret', secret);
     * ```
     */
    async rotateEndpointSecret(
        endpointId: string,
        accountId?: string,
        options: { keep_previous?: boolean } = {},
    ): Promise<IWebhookEndpointSecretRotation> {
        assertRecord(options, 'rotation options');
        if (options.keep_previous !== undefined && typeof options.keep_previous !== 'boolean') {
            throw new ValidationError('keep_previous must be a boolean');
        }
        const path = `${this.endpointPath(endpointId, accountId)}/secret/rotate`;
        const body = options.keep_previous === undefined ? undefined : { keep_previous: options.keep_previous };
        this.logger.info('Rotating webhook endpoint secret');
        return this.call('Failed to rotate webhook endpoint secret', () => this.http.post(path, body));
    }

    /**
     * Send the endpoint one `webhook_test` event now
     * (`POST /accounts/{accountId}/webhooks/endpoints/{endpointId}/test`).
     *
     * Signed and sent like any delivery, to this endpoint only, also while it is
     * paused or inactive; it neither lifts nor counts toward a pause. The
     * endpoint has 10 seconds to answer. The event's `payload` and `origin` are
     * `null`, and its `subject`/`object` describe the endpoint (never its
     * secret). Up to 10 tests per user every 10 minutes; OAuth tokens need
     * `webhooks:write`.
     *
     * @param endpointId - The endpoint ID.
     * @param accountId - Override the client's default account ID.
     * @returns The delivery attempt, also listed in the delivery history:
     * ```jsonc
     * {
     *   "resource": "activity_dispatching_history",
     *   "id": "100000000000000000000000001a",
     *   "event": "webhook_test",
     *   "activity_id": 8240001,
     *   "endpoint_id": "100000000000000000000000001b",
     *   "endpoint": "https://hooks.example.com/assinafy",
     *   "payload": {                       // the event as delivered
     *     "id": 8240001, "event": "webhook_test", "payload": null, "origin": null,
     *     "account_id": "acc_example", "subject": { "type": "ActivityEventSubscription" }
     *   },
     *   "delivered": true,
     *   "webhook_id": "msg_2v9TQ0a7",
     *   "attempt": 1,
     *   "kind": "manual",
     *   "will_retry": false,
     *   "duration_ms": 182,
     *   "http_status": 200,
     *   "response_body": "ok",
     *   "error": null,
     *   "created_at": "2026-11-11T14:00:00Z",
     *   "updated_at": "2026-11-11T14:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If `endpointId` is empty or no account ID is available.
     * @throws {ApiError} `404` for an unknown endpoint, `429` past 10 tests in 10 minutes.
     *
     * @example
     * ```ts
     * const attempt = await client.webhooks.testEndpoint(endpoint.id);
     * if (!attempt.delivered) console.warn(attempt.http_status, attempt.error);
     * ```
     */
    async testEndpoint(endpointId: string, accountId?: string): Promise<IWebhookDispatch> {
        const path = `${this.endpointPath(endpointId, accountId)}/test`;
        return this.call('Failed to send webhook test delivery', () => this.http.post(path));
    }

    private endpointsPath(accountId?: string): string {
        const id = this.pathSegment(this.accountId(accountId), 'Account ID');
        return `/accounts/${id}/webhooks/endpoints`;
    }

    private endpointPath(endpointId: string, accountId?: string): string {
        const eid = this.pathSegment(endpointId, 'Endpoint ID');
        return `${this.endpointsPath(accountId)}/${eid}`;
    }
}

/** Register and create require an address and default events. Updates change only supplied fields. */
function validateWebhookFields(
    payload: IWebhookEndpointUpdatePayload,
    required: boolean,
): IWebhookEndpointUpdatePayload {
    assertRecord(payload, 'Webhook payload');
    const { url, email, events, name } = payload;
    const body: IWebhookEndpointUpdatePayload = {};
    if (required || url !== undefined) validateWebhookUrl(url);
    if (url !== undefined) body.url = url;
    if ((required || email !== undefined) && !isEmail(email)) {
        throw new ValidationError('Webhook email must be a valid email address', { email });
    }
    if (email !== undefined) body.email = email;
    if (events !== undefined) {
        if (!Array.isArray(events)) throw new ValidationError('Webhook events must be an array');
        body.events = [...events];
        if (body.events.some(event => typeof event !== 'string' || !event.trim())) {
            throw new ValidationError('Webhook events must be an array of non-empty strings');
        }
    }
    if (required && !body.events?.length) body.events = [...DEFAULT_WEBHOOK_EVENTS];
    for (const key of ['is_active', 'signing_enabled'] as const) {
        const value = payload[key];
        if (value === undefined) continue;
        if (typeof value !== 'boolean') throw new ValidationError(`Webhook ${key} must be a boolean`);
        body[key] = value;
    }
    if (name !== undefined) {
        if (typeof name !== 'string' && (required || name !== null)) {
            throw new ValidationError(required ? 'Webhook name must be a string' : 'Webhook name must be a string or null');
        }
        body.name = name;
    }
    if (!Object.keys(body).length) throw new ValidationError('Webhook endpoint update must include at least one field');
    return body;
}

function validateWebhookUrl(value: string | undefined, allowStoredHttp = false): void {
    let url: URL;
    try {
        url = new URL(value ?? '');
    } catch {
        throw new ValidationError('Webhook URL must be an absolute HTTPS URL', { url: value });
    }
    if (
        (url.protocol !== 'https:' && !(allowStoredHttp && url.protocol === 'http:'))
        || !url.hostname
    ) {
        throw new ValidationError('Webhook URL must be an absolute HTTPS URL', { url: value });
    }
}
