# @assinafy/sdk — Complete manual

*[Leia em português](README.md) · English · [Package overview](../README.en.md)*

TypeScript SDK for the [Assinafy API](https://api.assinafy.com.br/v1/docs) — a Brazilian digital signature platform.

Maps all 175 operations in the current official OpenAPI document (170 with SDK
methods; the embed session exchange and four login/password routes belong to the Assinafy app):
accounts, OAuth 2.1 applications, users, documents, assignments,
envelopes, embedded signing, teams, signers, signer-side flows, contract lifecycle
management (CLM), templates, tags, fields, webhooks, branding, account identity, plan usage,
notification policy, statistics, and
the high-level `uploadAndRequestSignatures` workflow. Five additional
template-management routes used by existing integrations and two legacy browser
URL helpers are retained for compatibility.

See [API coverage](API_COVERAGE.md) for the operation map and
[compatibility notes](COMPATIBILITY.md) for the request and response variants
the SDK accepts.

## Contents

This document runs from setup to a complete signature workflow, then to
per-resource detail. Read it in order the first time; use it as a reference
afterwards.

**Getting set up** — [Requirements](#requirements) ·
[Installation](#installation) · [Quick start](#quick-start) ·
[Authentication](#authentication) ·
[OAuth applications](#oauth-applications) · [Configuration](#configuration)
([rate limiting](#rate-limiting), [factories](#factories)) ·
[Endpoint coverage](#endpoint-coverage)

**The end-to-end flow** — [Document lifecycle](#document-lifecycle):
[workspace selection](#1-select-the-workspace) → [upload](#2-upload-the-pdf) →
[signers](#3-create-or-reuse-the-email-signers) →
[price and request signatures](#4-price-then-request-signatures) →
[the signer's side](#5-complete-the-email-signer-flow) →
[completion and artifacts](#6-observe-completion-and-download-artifacts)

**Per-resource detail** — [Resource reference](#resource-reference):
[documents](#documents) · [signers](#signers) · [assignments](#assignments) ·
[document retention](#document-retention) · [contract lifecycle management](#contract-lifecycle-management-clm) ·
[paid signing branches](#paid-signing-branches) · [envelopes](#envelopes) ·
[embedded signing](#embedded-signing) · [templates](#templates) ·
[tags](#tags) · [workspaces](#workspaces) · [teams](#teams) ·
[field definitions](#field-definitions) ·
[the current user](#authenticated-user) · [webhooks](#webhooks)
([verification](#webhook-verification)) ·
[signer-side endpoints](#signer-side-endpoints)

**Everything else** — [High-level helper](#high-level-helper) ·
[Errors](#errors) · [API host](#api-host) ·
[Development](#development) · [License](#license)

## Requirements

- Node.js 22+ for the built-in `FormData` / `Blob` APIs used by uploads. Packed
  CJS and ESM imports are tested on 22 and 24 (maintenance LTS) and 26 (active
  LTS); Node 20 reached end-of-life in April 2026 and is unsupported.
- or Bun 1.4.5 (the version pinned for development and CI)
- HTTPS with TLS 1.2 or higher, which the API requires; Node.js 22+ and Bun
  negotiate it by default

## Installation

```bash
npm install @assinafy/sdk
# or
bun add @assinafy/sdk
```

The package is published to both [npmjs.com](https://www.npmjs.com/package/@assinafy/sdk) and [GitHub Packages](https://github.com/assinafy/typescript-sdk/packages). To install from GitHub Packages, add to your `.npmrc`:

```
@assinafy:registry=https://npm.pkg.github.com
//npm.pkg.github.com/:_authToken=${GITHUB_TOKEN}
```

## Quick start

```ts
import { AssinafyClient } from '@assinafy/sdk';

const baseUrl = process.env.ASSINAFY_BASE_URL ?? 'https://api.assinafy.com.br/v1';
const client = new AssinafyClient({
  apiKey: process.env.ASSINAFY_API_KEY!,
  accountId: process.env.ASSINAFY_ACCOUNT_ID!,
  baseUrl,
});

const result = await client.uploadAndRequestSignatures({
  source: { filePath: './contract.pdf' },
  signers: [
    { name: 'Example Signer A', email: 'signer-a@example.com' },
    { name: 'Example Signer B', email: 'signer-b@example.com' },
  ],
  message: 'Please sign this contract',
});

console.log('Document ID:', result.document.id);
console.log('Assignment ID:', result.assignment.id);
```

This path uses email verification and notification for every signer. WhatsApp
and ICP-Brasil certificate signing have separate prerequisites and costs; see
[Paid signing branches](#paid-signing-branches) before enabling either one.

## Authentication

The SDK authenticates with an API key or an OAuth access token. Which one you
need depends on *whose* workspace you are acting in.

| Credential | Acts on | Choose it when |
| --- | --- | --- |
| `apiKey` (`X-Api-Key`) | **Your own** workspace | You automate your own account. Recommended for back-end services. The user creates the key logged in to the Assinafy app. |
| `token` (`Authorization: Bearer`) | **Someone else's** workspace, with their permission | You build an app other people connect: an OAuth access token. See [OAuth applications](#oauth-applications). |

Login, password, two-factor and API key management belong to the Assinafy app;
the SDK does not expose them.

Prefer `apiKey` for a server-to-server integration — it maps to the `X-Api-Key`
header recommended by Assinafy for backend services.

```ts
// Preferred: X-Api-Key header
new AssinafyClient({ apiKey: 'k_xxx', accountId: 'acc_xxx' });

// OAuth access token: Authorization: Bearer <token>
new AssinafyClient({ token: oauthAccessToken, accountId: 'acc_xxx' });
```

Credentials are optional at construction time. A credentialless client uses a
separate, auth-free transport for public, OAuth and signer-access-code
operations, so an API key or Bearer token is never attached accidentally:

```ts
const publicClient = new AssinafyClient({
  baseUrl: 'https://api.assinafy.com.br/v1',
});

await publicClient.documents.getPublic(documentId);
await publicClient.signerDocuments.self(signerAccessCode);
```

Protected methods still require `apiKey` or `token`; the API returns its normal
`401` response if one is called without credentials.

Every SDK transport, including public and signer-access-code requests, sends
`User-Agent: Assinafy-Typescript-SDK/v<VERSION>`, where `<VERSION>` is the
installed package version. The exact value is also exported as
`SDK_USER_AGENT` for custom transport checks and observability rules.

## OAuth applications

Use OAuth when your product is connected by *its users* to *their* Assinafy
workspaces, so you never hold their password or API key. Automating your own
workspace needs none of this — keep using an API key.

Register the application in the Assinafy app under **Settings → OAuth
applications → New application**. You choose its redirect URIs (exact-match
`https://`, no fragment), the maximum permissions it may ever request, and
whether it is **confidential** (runs on your server, gets a `client_secret`) or
**public** (runs on the user's device, PKCE only). Applications cannot be
created through the API.

The flow spans two hosts on purpose: the consent page lives on the
authorization server (`https://auth.assinafy.com.br`) while the token,
revocation and userinfo endpoints live on this API. Read both from discovery
rather than hardcoding them.

```ts
import { AssinafyClient, ApiError, OAuthError } from '@assinafy/sdk';

const client = new AssinafyClient();                 // no credentials needed

// 1 — before redirecting the user. Store the whole request in their session:
//     `state` and `issuer` prove the callback is yours, `codeVerifier`
//     completes PKCE, `nonce` validates the id_token.
const request = await client.oauth.createAuthorizationUrl({
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  redirectUri: 'https://myapp.example.com/oauth/callback',
  scopes: ['documents:read', 'documents:write', 'offline_access'],
});
session.oauth = request;
response.redirect(request.url);                      // full page navigation

// 2 — on https://myapp.example.com/oauth/callback
const { code } = client.oauth.readAuthorizationCallback(query, session.oauth);
const tokens = await client.oauth.exchangeCode({
  code,
  codeVerifier: session.oauth.codeVerifier,
  redirectUri: 'https://myapp.example.com/oauth/callback',
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  clientSecret: process.env.ASSINAFY_CLIENT_SECRET!, // confidential apps only
});
// → { access_token, token_type: 'Bearer', expires_in: 3600,
//     scope: 'documents:read documents:write',
//     refresh_token?, id_token? }

// 3 — a token covers exactly ONE workspace: the one the user picked.
const connected = new AssinafyClient({ token: tokens.access_token });
const { data } = await connected.workspaces.list();
const accountId = data[0]?.id;                       // store it with the tokens

// 4 — renew before the hour is up (needs `offline_access`)
const renewed = await client.oauth.refreshToken({
  refreshToken: connection.refreshToken,
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  clientSecret: process.env.ASSINAFY_CLIENT_SECRET!,
});
// Serialize refreshes per connection. Store both replacements together before use.
await connection.save({ accessToken: renewed.access_token, refreshToken: renewed.refresh_token });

// 5 — when the user disconnects: revoke the token you saved most recently
const current = await connection.load();             // never a retired copy
await client.oauth.revokeToken({
  token: current.refreshToken,
  tokenTypeHint: 'refresh_token',
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  clientSecret: process.env.ASSINAFY_CLIENT_SECRET!,
});
```

Discovery and identity, when you need them:

```ts
await client.oauth.getProtectedResourceMetadata();   // RFC 9728, at the host root
await client.oauth.getAuthorizationServerMetadata(); // RFC 8414, on auth.assinafy.com.br
await client.oauth.getUserInfo(tokens.access_token); // OIDC claims; request `openid` in `scopes`
```

### Scopes

| Scope | Lets your app |
| --- | --- |
| `documents:read` | Read documents, their signers, assignments and activity |
| `documents:write` | Create documents and send them for signature |
| `templates:read` | Read templates |
| `templates:write` | Create and change templates |
| `account:read` | Read the workspace's profile, theme, logo, document KPIs, webhook subscription and endpoints, and which signing features it can use |
| `webhooks:write` | Change the webhook subscription, manage endpoints, re-send and test deliveries, and obtain a new signing secret |
| `teams:read` | List the workspace's teams |
| `teams:write` | Create, change and delete teams, manage their members, and move what a team holds (owners only; never a member's credentials) |
| `openid` | Receive an `id_token` identifying the user |
| `profile` | Read the user's name |
| `email` | Read the user's email and whether it is verified |
| `offline_access` | Receive a refresh token |

Request the minimum: the user approves all of them or none. Read the `scope`
returned by the token endpoint instead of assuming the request was honoured in
full — `offline_access` never appears there, because it is a request-time
signal rather than a permission. Billing, workspace membership, credentials and
administration are never reachable with an OAuth token, whatever its scopes.

### What the SDK enforces for you

- A fresh RFC 7636 verifier (S256) and `state` per attempt.
- `state` compared in constant time, and `iss` checked (RFC 9207), before the
  response is trusted at all.
- The RFC 8414 document's own `issuer` matched against the URL it came from.
- `redirect_uri` required to be absolute `https://` with no fragment.
- The RFC 8707 `resource` indicator defaulted to the configured API origin, and
  kept identical between the authorize and token legs.

### Handling failure

```ts
try {
  await connected.documents.upload({ filePath: './contract.pdf' });
} catch (error) {
  if (error instanceof ApiError && (error.code === 'InsufficientScope' ||
      error.challenge?.error === 'insufficient_scope')) {
    // Check error.challenge?.scope or the permission named in error.message.
  }
  throw error;
}
```

| Situation | What you see | What to do |
| --- | --- | --- |
| The user declined | `OAuthError` with `error: 'access_denied'` from `readAuthorizationCallback` | Nothing; tell the user |
| Code spent, expired (60 s) or mismatched | `OAuthError` `invalid_grant` | Restart the authorization flow |
| Refresh token replayed or expired | `OAuthError` `invalid_grant` | The whole connection ended; ask the user to reconnect |
| Wrong `client_id` / secret, app disabled | `OAuthError` `invalid_client` | Fix configuration; retrying will not help |
| Token expired or revoked | `ApiError` `401` | Refresh; if that fails, reconnect |
| Missing permission | `ApiError` `403` with `InsufficientScope` or an `insufficient_scope` challenge | Enable the permission in the app, then reconnect with the scope named in the challenge or message. OAuth apps cannot obtain `account:write`. |
| Other `403` errors | `ApiError` `403` | Another workspace, or a surface OAuth cannot reach |

Refresh tokens **rotate**: every refresh returns a new one and retires the old
one, and replaying a retired token ends the entire connection. Persist the new
value before using the response, and never refresh one connection twice
concurrently. Treat a timeout as "it may have worked": re-read your stored
token, and if it is still the one you sent, never send it again — ask the user
to reconnect. Only a failure that provably happened before sending (DNS,
refused connection, TLS handshake) is safe to retry. A refresh token is valid for 30 days, and every
refresh returns a new one with a fresh 30 days: a connection only expires if
your app goes 30 days without refreshing it, after which the user has to
connect again. The authorize/token endpoints accept 50 requests per minute per
IP.

AI assistants such as Claude, Claude Code and ChatGPT connect to Assinafy
through their own connector settings; your users do not need you to register
anything for them.

## Configuration

| Option          | Type     | Default                                 | Description                                   |
| --------------- | -------- | --------------------------------------- | --------------------------------------------- |
| `apiKey`        | string   | —                                       | Preferred credential (sent as `X-Api-Key`).   |
| `token`         | string   | —                                       | Access token (sent as `Authorization: Bearer`). |
| `accountId`     | string   | —                                       | Default workspace/account ID.                  |
| `baseUrl`       | string   | `https://api.assinafy.com.br/v1`        | Absolute API base without credentials, query, or fragment. Must be `https` unless the host is loopback. |
| `webhookSecret` | string   | —                                       | Webhook endpoint `whsec_…` secret; enables `webhookVerifier.verifySignature()`. |
| `timeout`       | number   | `30000`                                 | Request timeout in milliseconds.               |
| `maxRetries`    | number   | `2`                                     | Auto-retries eligible HTTP 429 responses, honoring `Retry-After`. `0` disables. |
| `logger`        | `Logger` | no-op                                   | Optional `{debug,info,warn,error}` logger.     |

### Rate limiting

Once retries are spent, the `ApiError` carries `err.rateLimit` with `limit`,
`remaining`, `reset` (from `X-Rate-Limit-*`) and `retryAfter` (`Retry-After`,
in seconds).

On an HTTP `429`, the client automatically retries up to `maxRetries` times,
waiting for the server-provided `Retry-After` (or `X-Rate-Limit-Reset`) delay
before each attempt. Automatic replay is limited to read-safe `GET`, `HEAD`,
`OPTIONS`, and `DELETE` requests. `GET /sign` is excluded because it records
that the signer viewed the assignment. Writes are not replayed by default, and
`PUT` and `PATCH` never are. A non-empty `Idempotency-Key` opts a `POST` into SDK replay. When
the server asks to wait longer than the retry cap (30 s) — the free plan's daily
signer e-mail limit answers `429 FreePlanEmailLimit` with a wait of hours — the
`ApiError` is thrown at once instead. These methods take `{ idempotencyKey }` and are
safe to retry, because the API deduplicates the key: `assignments.create`,
`envelopes.create`, `documents.createFromTemplate`, `documents.upload`,
`workspaces.create`, and, as the third argument after `accountId`, `signers.create`,
`fields.create`, `tags.create` and `teams.create`. Other routes ignore the header. No other HTTP status is retried.

Store the key before sending and reuse it after a lost response. The API then returns
the first request's result, whatever the new body says, and sends and charges nothing
again. `409 IdempotencyKeyInUse` means that request is still running, so wait and try
again, and `404` means what the key created was deleted. An OAuth token needs the scope
that reads the created item (`documents:read` for assignments), or its key is ignored.

### Factories

```ts
// Positional factory
const client = AssinafyClient.create('api-key', 'account-id');

// From a plain object (accepts snake_case or camelCase keys)
const client = AssinafyClient.fromConfig({
  api_key: process.env.ASSINAFY_API_KEY!,
  account_id: process.env.ASSINAFY_ACCOUNT_ID!,
});
```

The configuration object accepted by `fromConfig` has the exported type
`ClientConfigInput`.

## Scheduled sends and document notifications

```ts
const scheduled = await client.scheduledSends.createAssignment(document.id, {
  method: 'virtual',
  signers: [{ id: signer.id, sign_as: 'Witness', verification_method: 'Email',
    notification_methods: ['Email'] }],
  send_at: new Date(Date.now() + 86_400_000).toISOString(),
  expires_at: null,
  reminder: 'weekly',
  max_total_credits: 0,
});
```

The request is the ordinary assignment body plus `send_at`. Its response is:

```json
{
  "resource": "scheduled_send", "id": "send-1", "type": "assignment",
  "document_ids": ["doc-1"], "status": "pending",
  "send_at": "2026-12-01T12:00:00Z", "next_attempt_at": null,
  "assignment_id": null, "envelope_id": null, "failure_reason": null,
  "created_at": "2026-11-30T12:00:00Z", "processed_at": null
}
```

`send_at` accepts ISO date-time or Unix seconds, one hour to 90 days ahead.
An offset-free value means UTC. An expiration must be at least two hours after
the send time. Scheduling sends and charges nothing; execution rechecks the
request, plan and balance. The server checks due requests every five minutes.
`sign_as` records the sender's stated capacity on the certificate page only;
omitting it or sending `null` means `Sign`. It does not change verification.

`next_attempt_at` (ISO date-time or `null`) is set while a `pending` send is
postponed by the free plan's daily signer e-mail limit; `send_at` keeps the
original time. A send held back for 7 days past `send_at` fails with
`failure_reason`.

```ts
const page = await client.scheduledSends.list({ document_id: document.id });
await client.scheduledSends.cancel(scheduled.id); // pending → cancelled
// Alternatively: await client.scheduledSends.sendNow(scheduled.id);
const envelopeSend = await client.scheduledSends.createEnvelope({
  name: 'Agreement', signers: [{ id: signer.id }],
  documents: [{ id: otherDocument.id, signer_ids: [signer.id] }],
  reminder: 'weekly',
  send_at: new Date(Date.now() + 86_400_000).toISOString(),
  max_total_credits: 0,
});
```

Creating a schedule requires an active paid plan or contract. Existing schedules survive plan changes.
OAuth requires `documents:write` for all five methods and also `documents:read` for listing.
`list()` returns `{ data: IScheduledSend[], meta }`. Cancellation and immediate
dispatch return the same state object, with `processed_at` and the created
`assignment_id` or `envelope_id` when sent. A refused immediate dispatch leaves
the request pending; cancel it to stop its future attempt. On a free plan,
`sendNow()` answers `429` with `ApiError.code` `FreePlanEmailLimit` and
`Retry-After` once the daily signer e-mail limit is reached: nothing is charged
and the send stays pending. A failed scheduled execution records
`failure_reason`. Mutations have no automatic retry or idempotency key; read
the state after a lost response before acting again.

```ts
await client.documents.setWatchers(document.id, [contact.id]);
const watchers = await client.documents.listWatchers(document.id);
await client.documents.setWatchers(document.id, []); // clear
const capacities = await client.assignments.getSignerCapacities(document.id);
const history = await client.assignments.getNotificationHistory(document.id);
const reminder = await client.envelopes.estimateResendCost(envelope.id, signer.id);
```

Watcher writes send `{ "watcher_ids": ["contact-1"] }`; reads and writes return
`ISigner[]`. At most ten entries (duplicates count toward the limit and are
stored once) of workspace contacts with email receive terminal
notifications without a document link or attachment. Configure them before
sending or while the document is open. These routes require an API key or user
token; OAuth application tokens cannot manage watchers.

Capacities return `[{ "signer_id": "signer-1", "sign_as": "Witness" }]`.
Notification history returns one `{ signer_id, notification_history }` per
signer; each history entry contains `event`, `status`, nullable `error_code`,
`error_message`, `sent_at`, `failed_at`, `delivered_at` and `opened_at`. Times
are ISO strings or null. Opens may be mail scanners, not human reading.
Both reads require `documents:read` and return `[]` for an unsent document.
Reminder estimates require `documents:write` and return
`{ total, breakdown, credit_balance, has_sufficient_credits }` without sending
or checking the cooldown. See each method's JSDoc for full typed examples and
HTTP errors. Signature images may be PNG or JPEG: send JPEG bytes with
`uploadSignature(code, bytes, { contentType: 'image/jpeg' })`; PNG remains the default.

Signer refusals expose `ApiError.code`: `SignerDataUnconfirmed`,
`EmailVerificationRequired`, `WhatsappVerificationRequired`,
`DigitalCertificateRequired`, `IdentityVerificationRequired` and
`TermsNotAccepted` identify the missing signing step. Complete that step
through the appropriate signer flow.
Email token requests can return `429` during a two-minute cooldown; inspect
`error.rateLimit.retryAfter` and do not loop on the send operation.

## Endpoint coverage

All 175 operations documented at https://api.assinafy.com.br/v1/docs are
mapped: 170 have SDK methods; the embed session exchange and four login/password
routes belong to the Assinafy app. Two-factor, social-login and API-key-management
routes are app-only too and are absent from the public reference. The table below is the resource-level summary; the detailed operation
ledger is in [API_COVERAGE.md](API_COVERAGE.md).

| Resource              | Endpoints                                                                                                                                                                                                                                          |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `client.documents`    | list, **search**, upload, details, get, **rename**, activities, listActivities, waitUntilReady, download, thumbnail, downloadPage, statuses, cancel, delete, verify, createFromTemplate, estimateCostFromTemplate, getPublic, sendToken, listTags, replaceTags, addTags, detachTag, isFullySigned, getSigningProgress, listWatchers, setWatchers |
| `client.signers`      | create, get, list, update, delete, findByEmail                                                                                                                                                                                                     |
| `client.assignments`  | list, create, estimateCost, previewReplacement, replaceSigner, resetExpiration, resendNotification, estimateResendCost, listWhatsAppNotifications, getIdentityVerification, downloadIdentityVerificationImage, reviewIdentityVerification, getSignerCapacities, getNotificationHistory |
| `client.scheduledSends` | createAssignment, createEnvelope, list, cancel, sendNow |
| `client.retention` | getPeriod, setPeriod, get, keep, listHidden, restore |
| `client.contracts`    | list, get, set, listRelated, renew, terminate |
| `client.envelopes`    | list, get, create, estimateCost, update, delete, cancel, listActivities, download, addDocument, removeDocument, resendNotification, estimateResendCost |
| `client.embed`        | listOrigins, addOrigin, updateOrigin, deleteOrigin, createSession |
| `client.templates`    | create, list, get, update, delete, downloadPage                                                                                                                                                                                        |
| `client.tags`         | list, create, update, delete                                                                                                                                                                                                                       |
| `client.workspaces`   | create, list, get, update, delete, getTheme, downloadLogo, uploadLogo, deleteLogo, getStats, getUsage, getIdentity, updateIdentity, getNotificationPolicy, updateNotificationPolicy |
| `client.teams`        | list, create, update, delete, addMembers, removeMember, moveAll, moveDocument, moveEnvelope, moveTemplate, getCredentialReach, setCredentialReach |
| `client.webhooks`     | listEndpoints, createEndpoint, getEndpoint, updateEndpoint, deleteEndpoint, deleteEndpointByUrl, getEndpointSecret, rotateEndpointSecret, testEndpoint, register, get, inactivate, listEventTypes, listDispatches, retryDispatch |
| `client.fields`       | create, list, get, update, delete, validate, validateMultiple, listTypes                                                                                                                                                                           |
| `client.oauth`        | **getProtectedResourceMetadata**, **getAuthorizationServerMetadata**, **createAuthorizationUrl**, **readAuthorizationCallback**, **exchangeCode**, **refreshToken**, **revokeToken**, **getUserInfo** |
| `client.users`        | getCurrent, getStats, getNotificationPreferences, updateNotificationPreferences, getPushPreferences, updatePushPreferences |
| `client.signerDocuments` | getCurrent, list, search, listAsWorkspace, searchAsWorkspace, download, signMultiple, declineMultiple, self, getWorkflow, approve, handoff, getIdentityVerification, startIdentityVerification, acceptTerms, stopReminders, setLanguage, verifyEmail, confirmData, uploadSignature, downloadSignature, getAssignment, getTheme, downloadLogo, resendCertifiedCopy, downloadCertifiedCopy, resendCertifiedCopyFromLink, sign, decline |
| `client.webhookVerifier` | verifySignature, extractEvent, getEventType, getEventData |

Every HTTP wrapper has TypeScript-checked request/response shapes and
method-level JSDoc covering the wire payload, return shape, validation,
relevant API errors, and a copyable example. Reusable and OpenAPI schema-level
payloads are exported as named types; small method-local option bags remain
inline in the generated declarations. Editors expose the reference on hover,
and declaration files ship with the package. The coverage ledger links those
typed methods back to each upstream operation without duplicating the schema.

## Document lifecycle

The normal integration has an account-owner phase, a signer phase, and a final
artifact phase. The example below keeps every signer on email and uses a
`virtual` assignment, so no page coordinates or paid notification channel are
required.

### 1. Select the workspace

Every account-scoped operation happens inside a workspace. With an API key,
pass the `accountId` when building the client (or as the last argument of any
account-scoped method). With OAuth, list the user's workspaces and keep the
chosen `id` with the tokens — a token is bound to exactly one workspace (see
[OAuth applications](#oauth-applications)):

```ts
const { data: workspaces } = await client.workspaces.list();
const accountId = workspaces[0]?.id;      // e.g. new AssinafyClient({ apiKey, accountId })
```

The examples below assume a `client` already pointing at the chosen workspace.

### 2. Upload the PDF

```ts
const uploaded = await client.documents.upload({ filePath: './contract.pdf' });
```

The official multipart body contains the `file` part. The SDK also supports a
display-name override (used as that file part's filename). A successful response is
`IDocumentUploadResponse`:

```ts
type DocumentUploadShape = {
  resource?: string;
  id: string;
  account_id: string;
  template_id: string | null;
  name: string;
  status: DocumentStatus;
  assignment?: IAssignment | null;
  artifacts: {
    original: string;
    certificated?: string;
    'certificate-page'?: string;
    pades?: string;
    bundle?: string;
    thumbnail?: string;
  };
  signing_url?: string;
  pages: Array<{ id: string; number: number; height: number; width: number; download_url: string }>;
  tags?: Array<{ id: string; name: string; color?: string | null }>;
  created_at: string;
  updated_at: string;
  is_closed: boolean;
  decline_reason: string | null;
  declined_by: ISigner | null;
};
```

`DocumentStatus` covers `uploading`, `uploaded`, `metadata_processing`,
`metadata_ready`, `pending_signature`, `pending_identity_review`, `expired`, `certificating`,
`certificated`, `rejected_by_signer`, `rejected_by_user`, and `failed`.

Uploads may be PDF, DOC, DOCX or ODT, at most 25 MB and at most 2,000 pages
(the byte limit is exported as `MAX_UPLOAD_BYTES`); the API converts Word and
ODT files to PDF. The SDK checks the extension, size and the format's leading
bytes before sending, and keeps the file's real extension in the part name. A new upload can have an
empty `pages` array until metadata processing finishes. Wait before creating a
`collect` assignment because its fields refer to rendered page IDs; a
`virtual` assignment may be created immediately.

```ts
const prepared = await client.documents.waitUntilReady(uploaded.id, {
  maxWaitMs: 30_000,
  pollIntervalMs: 2_000,
});
```

### 3. Create or reuse the email signers

```ts
const signerA = await client.signers.create({
  full_name: 'Example Signer A',
  email: 'signer-a@example.com',
});
const signerB = await client.signers.create({
  full_name: 'Example Signer B',
  email: 'signer-b@example.com',
});
```

The wire body is `{ full_name, email }`. Each response is an `ISigner`:

```ts
type SignerShape = {
  resource?: string;
  id: string;
  full_name: string;
  email: string | null;
  whatsapp_phone_number?: string | null;
  cpf?: string | null;                // compatibility type; not echoed by the API
  has_accepted_terms?: boolean;
  has_signature?: boolean;            // signer-self response only
  has_initial?: boolean;              // signer-self response only
  is_signature_reusable?: boolean;    // signer-self response only
};
```

When a contact of the workspace already has that email, `signers.create()`
returns it (this lookup needs `documents:read` with OAuth); a name-only or phone-only request
always creates a new signer.

### 4. Price, then request signatures

For two different email signers, the estimate only needs the channels. Include contact IDs when one signer acts in two capacities.

```ts
const estimate = await client.assignments.estimateCost(uploaded.id, {
  method: 'virtual',
  signers: [{}, {}], // `{}` selects Email for each signer
});

if (!estimate.has_sufficient_resources) {
  throw new Error(estimate.blocking_reason ?? estimate.message ?? 'Insufficient resources');
}
```

The response is `ICostEstimate`:

```ts
{
  documents: number;
  credits: number;
  needs_extra_document: boolean;
  extra_document_cost: number;
  total_credits: number;
  breakdown: Array<{ code: string; name: string; cost: number; quantity?: number; unit_cost?: number }>;
  document_balance: number | null; // null when documents are not limited
  credit_balance: number | null;   // null when credits are not limited
  has_sufficient_resources: boolean;
  blocking_reason: 'PendingPayment' | 'InsufficientDocuments' | 'InsufficientCredits' | null;
  message: string | null;
}
```

Create the email assignment only after accepting that estimate:

```ts
const assignment = await client.assignments.create(uploaded.id, {
  method: 'virtual',
  signers: [
    { id: signerA.id, verification_method: 'Email', notification_methods: ['Email'] },
    { id: signerB.id, verification_method: 'Email', notification_methods: ['Email'] },
  ],
  message: 'Please review and sign',
  expires_at: '2027-12-31T23:59:00Z',
  reminder: 'weekly',
});
```

`reminder` is creation-only: `daily` or `weekly` sends up to five paid e-mail
reminders per unsigned e-mail signer, on weekdays. Omit it or send `null` for
none. It is unavailable on the free plan (`403 PlanRestricted`). A signer can
stop these reminders without an OTP; manual reminders and the deadline notice
still apply through `signerDocuments.stopReminders(accessCode)`.

The request returns an `IAssignment`:

```ts
type AssignmentShape = {
  resource?: string;
  id: string;
  sender_email?: string;
  method: 'virtual' | 'collect';
  expires_at?: string | null;
  expiration?: string;
  message?: string | null;
  signers: IAssignmentSigner[];
  copy_receivers?: ISigner[];
  items?: IAssignmentItem[];
  summary?: {
    signer_count: number;
    completed_count: number;
    signers: Array<ISigner & { completed?: boolean }>;
  };
  // url is null for an embedded signer (mint embed.createSession) and a WhatsApp-only signer.
  signing_urls?: Array<{ signer_id: string; url: string | null; embedded?: boolean }>;
};
```

The URLs and delivered messages contain signer credentials; treat them as
secrets.

### 5. Complete the email signer flow

Assinafy sends each signer a link containing their access code and sends the
one-time verification code through the selected channel. Neither value is
returned as a standalone owner-side API field. A custom signer portal must
obtain both values from the signer-delivery flow; do not manufacture them or
log them.

```ts
// Signer-side client: no account API credential is needed or sent.
const signerClient = new AssinafyClient({
  baseUrl,
});

await signerClient.signerDocuments.stopReminders(accessCode); // idempotent; no OTP or body
const self = await signerClient.signerDocuments.self(accessCode); // ISignerSelf

// Query: signer-access-code=<accessCode>
// Body: { 'verification-code': '<six-digit code>' }
await signerClient.signerDocuments.verifyEmail({
  signerAccessCode: accessCode,
  verificationCode,
}); // Promise<void>

// Send the contact the signer's channel needs; it must be the signer's own.
await signerClient.signerDocuments.confirmData(
  uploaded.id,
  accessCode,
  { ...(self.email === null ? {} : { email: self.email }), has_accepted_terms: true },
); // null (the API answers data: [])

const signable = await signerClient.signerDocuments.getAssignment(accessCode, {
  hasAcceptedTerms: true,
  expand: ['envelope'],
});
// `getAssignment` returns ISigningDocument and records that the signer viewed
// the assignment. Do not issue it merely as a health check. Once the code is
// closed it returns only id, name, status, current_signer, certified_copy and
// envelope, with is_signer_access_closed: true.

await signerClient.signerDocuments.signMultiple([signable.id], accessCode);
// Wire body: { document_ids: [signable.id] }; acknowledgement has no data.
```

Repeat this phase separately for each signer with that signer's own access code
and one-time code. The two signers in this example share the default step and
can sign in parallel.

`signMultiple` is only for `virtual` assignments. For `collect`, read
`signable.assignment.items`, then call `sign(documentId, assignmentId,
accessCode, entries)` with an array of `{ itemId, fieldId, pageId, value }`
(`[]` for a virtual assignment, whose entries the API ignores). A virtual signer must confirm their data
before signing. A `DigitalCertificate` signer cannot call `sign`; that branch
uses Assinafy's certificate flow, described in
[ICP-Brasil digital certificate](#icp-brasil-digital-certificate).

#### Identity-document verification branch

For a separate assignment configured with `verification_method:
'IdDocumentFaceMatchBasic'`, enable the **ID Document + Face Match** feature
and register a valid CPF in the signer's `government_id`. Either notification
channel is supported; estimate the fee before creating the assignment.
`self.verification_method` tells a custom signing portal to use this branch
instead of the email/WhatsApp OTP step.

```ts
const state = await signerClient.signerDocuments.getIdentityVerification(accessCode);
// Only after the signer's explicit biometric-processing consent:
if (state.can_start && signerConsented) {
  const capture = await signerClient.signerDocuments.startIdentityVerification(
    accessCode, { consent: true },
  );
  response.redirect(capture.url); // preserve the fragment; never log or store this bearer URL
}
```

An existing `Pending` session exposes its capture link in `state.url`.
Only no session or `Expired` allows a new start; `Declined` and `Abandoned`
require a new document/assignment. An elapsed `expires_at` alone does not
authorize a restart. Once `Approved` or `InReview`, continue with data/terms
confirmation and signing. `InReview` holds certification; after everyone
signs the document becomes `pending_identity_review`.

```ts
// Account-side review, using workspace credentials:
const review = await client.assignments.getIdentityVerification(documentId, assignmentId, signerId);
const image = review.images[0];
if (image) {
  const bytes = await client.assignments.downloadIdentityVerificationImage(documentId, assignmentId, signerId, image);
  // Show to the authorized reviewer without caching or logging the evidence.
}
// Send only the account reviewer's explicit decision:
await client.assignments.reviewIdentityVerification(documentId, assignmentId, signerId, {
  decision: 'Approved', note: 'Verified independently.',
});
```

Approval permits certification after all signatures and reviews are complete.
`Rejected` cancels the document and notifies signers and copy receivers; the
optional note (up to 2000 characters, or null) stays hidden from them.
Images are available only while `InReview`.

### 6. Observe completion and download artifacts

Subscribe to `document_ready` for event-driven completion — on an endpoint with
`signing_enabled`, [verify the signature](#webhook-verification) of every
delivery before processing it — or fetch `documents.details(documentId)` until
`status === 'certificated'`. Webhook
deliveries can repeat, so use the `webhook-id` header as an
idempotency key. Once complete:

```ts
const finalDocument = await client.documents.details(uploaded.id);
const signedPdf = await client.documents.download(uploaded.id, 'certificated');
const certificatePage = await client.documents.download(uploaded.id, 'certificate-page');
const bundleZip = await client.documents.download(uploaded.id, 'bundle');

// Validate an Assinafy signature hash when your workflow has extracted it.
const validation = await client.documents.verify(documentSignatureHash);
```

`original`, `certificated`, and `certificate-page` are PDFs. `bundle` is a ZIP
containing those three artifacts and also `pades` when the document had an
ICP-Brasil certificate signer. The `pades` PDF exists only for documents that
had certificate signers. An artifact can return `404` before generation has
finished. `decline_reason` is included in document details only when the access
token belongs to the document creator.

## Resource reference

Most account-scoped methods accept an optional `accountId` that overrides the
client default. Workspace `get`, `update`, `delete`, branding, and statistics
methods always require an explicit account ID.

### Documents

```ts
// Upload from a file path (recommended)
const doc = await client.documents.upload(
  { filePath: './contract.pdf' },
  { name: 'Service agreement' },
);
// `name` sets the filename of the file part; it is not sent as a separate field.
// When omitted, it defaults to the original filename. The API appends `.pdf`
// when absent, so
// the document above is stored as 'Service agreement.pdf'. Accents are
// transliterated by the API ('Contrato de Serviço' → 'Contrato de Servico.pdf').
// → {
//   resource: 'document', id: '1000…', account_id: 'acc_example', template_id: null,
//   name: 'Service agreement.pdf', status: 'uploaded',
//   artifacts: { original: 'https://…/download/original' },
//   signing_url: 'https://app…/sign/1000…',
//   pages: [],                 // populated once status reaches `metadata_ready`
//   tags: [], is_closed: false, created_at: '2026-…', updated_at: '2026-…'
// }

// …or from a Buffer already in memory
await client.documents.upload({ buffer, fileName: 'contract.pdf' });

// List → { data: IDocumentListItem[], meta?: { current_page, per_page, total, last_page } }
const { data, meta } = await client.documents.list({ page: 1, 'per-page': 20, sort: 'updated_at' });

// Search is the lightweight alternative to list: same item shape, but the API
// skips the expanded `assignment`/`pages`. Prefer it for name lookups.
const hits = await client.documents.search({ search: 'agreement', status: 'pending_signature', 'per-page': 20 });

await client.documents.details(doc.id);
// Page 2 of activities, oldest first; returns an array.
await client.documents.activities(doc.id, { page: 2, 'per-page': 50, sort: 'id' });
// Use listActivities for { data, meta }, including total and last_page.
await client.documents.listActivities(doc.id, { page: 2, 'per-page': 50, sort: 'id' });
await client.documents.waitUntilReady(doc.id, { maxWaitMs: 30_000 });

// Rename. The API rejects this with 400 while the document is still in
// `metadata_processing`, so await waitUntilReady() first on a fresh upload.
// (Passing `name` to upload() avoids both the round-trip and the race.)
await client.documents.rename(doc.id, 'Signed service agreement.pdf');

await client.documents.download(doc.id, 'certificated');   // signed PDF
await client.documents.download(doc.id, 'certificate-page');
await client.documents.download(doc.id, 'bundle');          // ZIP
// `pades` exists only when at least one signer used DigitalCertificate.
await client.documents.download(doc.id, 'pades');
await client.documents.thumbnail(doc.id);
await client.documents.downloadPage(doc.id, pageId);

await client.documents.statuses();                          // list every status code + deletable flag
await client.documents.isFullySigned(doc.id);
await client.documents.getSigningProgress(doc.id);
// Cancel a pending document and keep it → the document, now `rejected_by_user`
await client.documents.cancel(doc.id);
await client.documents.delete(doc.id);

// Verify a signed document by its Assinafy signature hash
await client.documents.verify('0123456789ABCDEF0123456789ABCDEF01234567');

// Public endpoints (no auth)
await client.documents.getPublic(doc.id);
// Body: { channel: 'email', recipient: 'signer@example.com' } (email only)
await client.documents.sendToken(doc.id, 'signer@example.com');

// Tags attach by name (created when missing) and detach by ID.
await client.documents.replaceTags(doc.id, ['Contracts', '2026-Q1']); // [] detaches all
await client.documents.addTags(doc.id, ['Urgent']);                   // append; returns every tag with its id
await client.documents.detachTag(doc.id, tagId); // → { detached: true }
await client.documents.listTags(doc.id, undefined, { expand: ['documents_count'] });
```

Names match ignoring case and accents. See [document tags](COMPATIBILITY.md#document-tags).

Uploads are validated locally: `.pdf`, `.doc`, `.docx` and `.odt` files up to
25 MB whose bytes begin with that format's signature (`%PDF-`, the ZIP header
for DOCX/ODT, the OLE header for DOC) are accepted. The API also limits
documents to 2,000 pages.

`documents.cancel(documentId)` (`PUT /v1/documents/{documentId}/cancel`)
cancels a `pending_signature` or `pending_identity_review` document and keeps
it: it moves to `rejected_by_user`, its signers and owner are told, the
cancellation is recorded, and its files and history stay. It returns the
document. A document that is not pending answers `400`; one of an open
envelope answers `409` with `ApiError.code` `EnvelopeOpen` (cancel the envelope
or take the document out of it); once every signer has signed it answers `409`
`DocumentClosed`. `documents.delete()` runs the same cancel first for a pending
document, then deletes it. To avoid cancelling an assignment, call
`client.documents.delete(id, { unassigned_only: true })`. An assigned document returns
`409 DocumentAssigned`. Cancel pending schedules separately before deleting a draft.

Page and artifact URLs embedded in JSON responses still require the same
account authentication as their download operations. Prefer
`documents.downloadPage()` and `documents.download()` so the SDK applies the
credential and returns a `Buffer`. `bundle` contains `original`, `certificated`,
and `certificate-page`, plus `pades` when available.

List endpoints return `{ data, meta }`, where `meta` is populated from the
`X-Pagination-*` response headers. Two API behaviours are worth knowing because
both are silent rather than errors:

- Only the hyphenated `per-page` is read. `per_page` is accepted and ignored,
  falling back to 20 rows — so the SDK rewrites `per_page` to `per-page` on
  every list method, and an explicit `per-page` wins when both are given.
- Most lists clamp `per-page` to **50**: asking for 100 returns 50 rows with a `200`.
  The exported `MAX_LIST_PAGE_SIZE` constant is that ceiling; page through with
  `page` rather than requesting a larger page, and trust `meta.per_page` over
  the value you asked for.

`documents.activities(documentId, params?)` keeps its array return type and does
not expose pagination metadata; use `documents.listActivities()` for `{ data, meta }`.
These methods return **20 entries per page**
by default, with a maximum `per-page` of **50**. Use `page` to fetch later
entries; an empty array marks the end. `sort: 'id'` returns oldest first, and
`sort: '-id'` (the default) returns newest first.
Existing integrations that read the entire history in one request must now
request subsequent pages. See the [migration example](COMPATIBILITY.md#document-activities).

Use `documents.search({ expand: 'awaiting_certification' })` to distinguish
documents that everyone has signed but whose certification has yet to start.
These rows have `awaiting_certification: true` and still show `pending_signature`.

### Document retention

Only workspace owners using an API key or user token can manage retention.
OAuth applications receive `403`. Reading or setting the period, reading a
document's state and keeping it require Pro, Enterprise or an eligible Enterprise
contract. Owners can list and restore hidden documents on any plan.

```ts
const policy = await client.retention.getPeriod(); // { period: "P12M" } or { period: null }
const state = await client.retention.get(documentId); // { deletes_on: "2027-01-08", kept: false }
const hidden = await client.retention.listHidden({ page: 1, per_page: 100 });
// { data: [{ id: "doc-1", name: "Contract.pdf", hidden_on: "2027-01-08", erases_on: "2027-02-07" }],
//   meta: { current_page: 1, per_page: 100, total: 1, last_page: 1 } }
```

**A period applies to existing finished documents too.** After owner notice,
eligible documents are hidden in seven days and erased 30 days later. Drafts,
open envelopes, pending signatures, identity reviews, incomplete certification,
tracked contracts and kept documents are excluded. Changing the period withdraws
pending notices. Turning it off leaves hidden documents scheduled for erasure.
An ineligible plan pauses erasure until eligibility returns.

| Owner action | Request body | Result |
| --- | --- | --- |
| `setPeriod('P12M')` | `{"period":"P12M"}` | Saved period, one of P3M, P6M, P12M, P24M or P60M |
| `setPeriod(null)` | `{"period":null}` | `{"period":null}` |
| `keep(documentId)` | None | `{"deletes_on":null,"kept":true}` permanently exempts the document |
| `restore(documentId)` | None | Shown again under the team it is filed under now, with `{"deletes_on":null,"kept":true}` |

Restore leaves a visible document unchanged. Manual deletion returns `404`.
Once erasure starts, restoration returns `410`. A hash can still verify after
erasure. Check `erased_at` in the result of `documents.verify(hash)` for the
timestamp. The hidden list accepts 100 rows per page and defaults to 20.

### Contract lifecycle management (CLM)

Contract lifecycle management tracks the business terms attached to an existing
document without changing how that document is uploaded, sent, or signed. The
complete flow is below; plan and OAuth-scope requirements are in the
[compatibility notes](COMPATIBILITY.md#contract-lifecycle-management-clm).

```ts
// 1. Upload or select the contract document, then attach its terms.
const document = await client.documents.upload({ filePath: './agreement.pdf' });
const contract = await client.contracts.set(document.id, {
  status: 'active',
  counterparty_name: 'Example Ltda',
  counterparty_taxpayer_id: '11.222.333/0001-81',
  value: 120000.50,
  currency: 'BRL',
  start_date: '2026-11-01',
  end_date: '2027-10-31',
  auto_renew: true,
  renewal_term_months: 12,
  notice_period_days: 30,
  metadata: { crm_stage: 'won' },
  external_references: [{ system: 'crm', id: '98765' }],
});

// 2. Read or synchronize the portfolio. `updated_at` has second precision.
const current = await client.contracts.get(document.id);
const endingSoon = await client.contracts.list({
  status: ['active'],
  ending_within_days: 30,
  sort: 'end_date',
  expand: 'document',
});

// 3. Use the value you read to reject a concurrent edit with HTTP 409.
if (current.resource === 'document_contract') {
  await client.contracts.set(document.id, {
    notice_period_days: 60,
    updated_at: current.updated_at,
  });
}

// 4. A signed amendment is another document linked to the root contract.
const amendment = await client.documents.upload({ filePath: './amendment.pdf' });
await client.contracts.set(amendment.id, {
  parent_document_id: document.id,
  relation_type: 'amendment',
  value: 130000,
  end_date: '2028-06-30',
});
// Send and sign `amendment` through the ordinary assignment flow. Its delta is
// applied to the root after certification; inspect the complete family here:
const family = await client.contracts.listRelated(amendment.id);

// 5. Start a new term directly, or close the lifecycle.
const renewed = await client.contracts.renew(document.id, {
  term: family.term,
  value: 135000,
  updated_at: family.updated_at,
});
await client.contracts.terminate(document.id, {
  reason: 'Replaced by a new agreement',
  updated_at: renewed.updated_at,
});
```

Writes need `documents:write` for OAuth and a workspace plan with contract
tracking. Reads need `documents:read` and continue working after the plan lapses.
The hourly lifecycle emits renewal-notice, expiring, expired, and renewed
notifications; configure the owner preferences and subscribe to the matching
webhook events when your integration must react:

```ts
await client.users.updateNotificationPreferences({
  ContractRenewalNotice: true,
  ContractExpiring: true,
  ContractExpired: true,
  ContractRenewed: true,
});

await client.webhooks.createEndpoint({
  url: 'https://example.com/webhooks/assinafy',
  email: 'operations@example.com',
  events: [
    'document_contract_updated',
    'document_contract_renewal_notice',
    'document_contract_expiring',
    'document_contract_expired',
    'document_contract_renewed',
    'document_contract_terminated',
    'document_contract_amended',
    'document_contract_amendment_updated',
  ],
});
```

`set()`, `renew()`, and `terminate()` are not automatically retried. A lost
response is safe to resolve by reading the contract again: `updated_at`, the
current `term`, and the explicit renewal date provide the concurrency and
repeat protections documented by the API.

### Signers

```ts
await client.signers.create({
  full_name: 'Example Signer',
  email: 'signer@example.com',
  cpf: '123.456.789-00', // legacy compatibility input; non-digits are stripped
});
// → { id: '1000…', full_name: 'Example Signer', email: 'signer@example.com',
//     whatsapp_phone_number: null, has_accepted_terms: false }
// (note: `cpf` is accepted on input but never echoed back by the API)

// Both contacts are optional. A name-only signer cannot be notified until a
// contact is added.
await client.signers.create({ full_name: 'Contact Pending' });

await client.signers.create({
  full_name: 'Example Signer',
  email: 'signer@example.com',
});

await client.signers.get(signerId);
await client.signers.list({ page: 1, 'per-page': 50, search: 'signer' });
await client.signers.update(signerId, {
  full_name: 'Updated Signer',
  government_id: '390.533.447-05', // sent unchanged; the API normalizes formatting
});
// A new address, also replacing the links already sent to the old one; resend the notification after
await client.signers.update(signerId, { email: 'new@example.com', cancel_previous_links: true });
await client.signers.delete(signerId);

const existing = await client.signers.findByEmail('signer@example.com');
```

When an `email` is supplied, `signers.create()` is idempotent by email: it
reuses an existing signer when the same email is already present in the
workspace. Signers without email are always created fresh. See
[Paid signing branches](#paid-signing-branches) for phone-only signers.

### Assignments

To invite someone once in two capacities, use the same exact contact ID twice.
Supply distinct `sign_as` codes and identical verification, notification, step and
embedded settings. The estimate and charge count one signer. A virtual assignment
returns one signer and two items. For `collect`, set `sign_as` on each of that
contact's fields and place at least one per capacity.

```ts
const signers = (['Party', 'Witness'] as const).map(sign_as => ({ id: signerId, sign_as }));
const quote = await client.assignments.estimateCost(documentId, { signers });
if (!quote.has_sufficient_resources) throw new Error(quote.blocking_reason ?? 'Insufficient balance');
const assignment = await client.assignments.create(documentId, {
  signers, require_scroll_to_end: true, max_total_credits: quote.total_credits,
});
const capacities = await client.assignments.getSignerCapacities(documentId);
// Two rows for signerId, one per capacity.
```

Templates accept one `sign_as` per signing role. Envelopes accept one per signer
across all their documents, including later additions. Include the same capacity
when estimating cost. Omission or null means `Sign`.

Immediate and scheduled assignments accept `require_scroll_to_end`. False, null
or omission disables it. In a custom signing page, read it when opening the document.

```ts
const page = await client.signerDocuments.getAssignment(accessCode, {
  expand: ['require_scroll_to_end'],
});
// In the signer's submit handler, after verification and data confirmation
if (page.require_scroll_to_end && !reachedEnd) throw new Error('Scroll to the end first');
await client.signerDocuments.sign(page.id, assignment.id, accessCode, [], {
  scrolledToEnd: reachedEnd,
});
```

Use the actual scroll state of this document for `reachedEnd`. The declaration is
recorded on the certificate. For `signMultiple(ids, accessCode, { scrolledToEnd })`
it covers every listed document. A missing required declaration returns
`400 ScrollToEndRequired`. A closed code omits the setting and cannot sign.

Set `require_signature_image: true` to make every signer draw or upload a signature
before signing. It works on immediate and scheduled assignments, envelopes and
template documents. Virtual documents otherwise accept a signature without an image.
Certificate signers and approvers need none.

```ts
const assignment = await client.assignments.create(documentId, {
  signers: [{ id: signerId }],
  require_signature_image: true,
}, { idempotencyKey: storedKey }); // the same key after a lost response

// On your signing page, after verification and data confirmation
await client.signerDocuments.uploadSignature(accessCode, pngBytes);
await client.signerDocuments.signMultiple([documentId], accessCode);
```

Without a stored image, `sign()` and `signMultiple()` answer `400 SignatureMissing`
and sign nothing. An image the signer stored for an earlier document counts.

Set `hide_signers: true` (paid plans) so signers do not learn about each other: each
one's page, copy and messages leave the others out. The sender's name and any name
written in the document still show, and approvers and copy receivers get the whole
document, also when they are signers. Add `hide_signer_count: true` to
hide how many they are. Both work on assignments, envelopes, scheduled sends, template
documents and their estimates, but not with a digital certificate signer (`400`).

A `collect` field can carry its own name and required flag on one document:

```ts
await client.assignments.create(documentId, {
  method: 'collect',
  hide_signers: true,
  signers: [{ id: firstSignerId }, { id: secondSignerId }],
  entries: [{ page_id: pageId, fields: [
    { signer_id: firstSignerId, field_id: textFieldId, field_name: 'Job title', field_required: false,
      display_settings: { left: 100, top: 100, width: 300, height: 40, fontSize: 12 } },
    { signer_id: secondSignerId, field_id: textFieldId, // keeps the field's own name and setting
      display_settings: { left: 100, top: 200, width: 300, height: 40, fontSize: 12 } },
  ] }],
}, { idempotencyKey: storedKey });
```

```ts
// List every assignment in the workspace.
// → { data: IAssignment[], meta?: { current_page, per_page, total, last_page } }
const { data, meta } = await client.assignments.list({ page: 1, 'per-page': 20 });

// Signers may be ids or objects — the SDK normalises to the API shape.
await client.assignments.create(documentId, {
  method: 'virtual',
  signers: ['signer-1', 'signer-2'],
  message: 'Please review and sign',
  expires_at: '2027-12-31T23:59:00Z',
  copy_receivers: ['copy-recipient-signer-id'],
});

// Sequential signing: `step` controls signing order (parallel within a step).
await client.assignments.create(documentId, {
  method: 'virtual',
  signers: [
    { id: 'signer-1', step: 1 },
    { id: 'signer-2', step: 2 }, // notified only after step 1 finishes
  ],
});

// Collect fields use 150-DPI page-image pixels measured from the upper-left.
// At least one field, each with display_settings, is required; `signers` may be
// left out (the API takes them from the fields' signer_id), but estimateCost()
// and scheduledSends.createAssignment() always need them.
// `expires_at` also takes Unix seconds or null, and `max_total_credits` null.
await client.assignments.create(documentId, {
  method: 'collect',
  signers: [{ id: signerId }],
  entries: [{
    page_id: pageId,
    fields: [{
      signer_id: signerId,
      field_id: fieldId,
      display_settings: {
        left: 69, top: 282, width: 421, height: 45.86, fontSize: 22,
        fontFamily: 'Arial', backgroundColor: '#D5EBFF',
      },
    }],
  }],
});
```

To assemble an assignment body outside the client — for example, to inspect it
before sending — use the exported `buildAssignmentPayload()` helper, which
applies the same validation and normalization as `create()`.

```ts
// Estimate the cost for one signer → ICostEstimate
await client.assignments.estimateCost(documentId, { signers: [{}] }); // default Email
// → {
//   documents: 1, credits: 0, needs_extra_document: false, extra_document_cost: 0,
//   total_credits: 0, breakdown: [], document_balance: 67, credit_balance: 0,
//   has_sufficient_resources: true, blocking_reason: null, message: null
// }

// Template creation and deadline resets also accept Unix seconds.
await client.assignments.resetExpiration(documentId, assignmentId, '2027-06-30T00:00:00Z');
// The `expires_at` key is required by the contract; send `null` to remove the expiration.
// Date-only values end at 23:59 UTC; date-times without an offset are UTC.
await client.assignments.resetExpiration(documentId, assignmentId, null);

await client.assignments.resendNotification(documentId, assignmentId, signerId);
// → { is_sent: true, document_id: '…', signer_id: '…' }

const resendCost = await client.assignments.estimateResendCost(documentId, assignmentId, signerId);
// → { total, breakdown, credit_balance, has_sufficient_credits }
```

The `create` response is an `IAssignment`: `{ id, method, signers: [...],
items: [{ display_settings, ... }], signing_urls: [{ signer_id, url, embedded }], … }`.

For backwards compatibility, the SDK also accepts legacy `signer_ids` and `signerIds` payloads and rewrites them to the current `signers: [{ id }]` format expected by the API.

**Cancelling a signature request.** Cancel the document to stop a pending request and keep it, delete it to remove it as well, or have the signer decline:

```ts
await client.documents.cancel(documentId);                                  // workspace-side, keeps the document (an envelope: envelopes.cancel)
await client.documents.delete(documentId);                                  // cancels a pending document, then deletes it
await client.signerDocuments.decline(documentId, assignmentId, accessCode, 'No longer needed'); // signer-side
```

### Approvals and signer changes

On a paid plan, list distinct workspace contacts as reviewers and include at least
one signing contact ID. Reviewers receive the first invitations by `Email` (default)
or `Whatsapp`. They approve without signing. The capacity `sign_as: 'Approve'` still
creates a signature. Each copy receiver must have an email address.

```ts
const request = {
  signers: [{ id: signerId }],
  approvers: [{ id: reviewerId }],
  allow_handoff: true,
};
const estimate = await client.assignments.estimateCost(documentId, request);
const assignment = await client.assignments.create(documentId, {
  ...request, max_total_credits: estimate.total_credits,
});
```

Initially, `assignment.signing_urls` contains reviewer links. Signing starts after
everyone approves. A single rejection stops the document. After verification,
show the participant the document and use their explicit decision. Send
`scrolledToEnd: true` only when they have reached the end. For approval the SDK
places `scrolled_to_end` in the JSON body.

```ts
const participant = client.signerDocuments;
const { role, handoff } = await participant.getWorkflow(accessCode);
if (role === 'approver') {
  if (decision === 'approve') {
    await participant.approve(accessCode, { scrolledToEnd: reachedEnd });
  } else if (decision === 'decline') {
    await participant.decline(documentId, assignment.id, accessCode, reason);
  }
} else if (handoff && await confirmHandoff(handoff)) {
  await participant.handoff(accessCode, {
    document_ids: handoff.documents.map(doc => doc.id),
    full_name: recipientName, reason,
    ...(handoff.channels.includes('Email') ? { email: recipientEmail } : {}),
    ...(handoff.channels.includes('Whatsapp') ? { whatsapp_phone_number: recipientPhone } : {}),
  });
}
```

Implement `confirmHandoff` in your app. Show every pending document and collect
a new recipient for the listed channels. A verified, non-embedded Email or
WhatsApp signer can transfer once when permitted. The workspace pays for the
new invitation at the current rate of the original channel. Envelopes support handoff and
exclude reviewers. Scheduled sends inherit the same rules.

The original sender can also select an **existing** contact with the required
channels, independently of `allow_handoff`. Use the sender's API key.
OAuth application tokens receive `403`. Show the pending documents and credits
in `confirmReplacement` before proceeding.

```ts
const preview = await client.assignments.previewReplacement(documentId, signerId);
if (await confirmReplacement(preview)) {
  await client.assignments.replaceSigner(documentId, signerId, {
    signer_id: replacementId, reason, max_total_credits: preview.credits,
    document_ids: preview.documents.map(doc => doc.id),
  });
}
```

Both changes require a plain-text reason of 1–255 characters and every pending
ID in the order shown. Old pending links expire. Completed signatures remain valid.
On `409`, reload the scope and ask for confirmation again. Subscribe explicitly to
`document_approved`, `approval_rejected`, `signer_handoff` and `signer_replaced`.

### Paid signing branches

Keep the email flow as the default. Enable either branch below only after the
workspace has the required plan or feature and the returned cost estimate is
acceptable.

The verification method and the notification method are **coupled**: send one,
both, or neither — the missing side is inferred. With neither, both default
to `Email`.

| Verification | How the signer proves who they are | Allowed notification | Cost per signer |
| --- | --- | --- | --- |
| `Email` *(default)* | One-time code (OTP) by email | `Email` | Free |
| `Whatsapp` | One-time code (OTP) by WhatsApp | `Whatsapp` | Plan-specific notification cost, paid plans only |
| `DigitalCertificate` | The signer signs with their **own ICP-Brasil certificate — A1 or A3 —** through the Web PKI extension, producing a **qualified PAdES signature**; requires `method: 'virtual'` | `Email` **or** `Whatsapp` (or `Bypass`) | Use the current estimate |
| `IdDocumentFaceMatchBasic` | Hosted identity-document, face and liveness verification | `Email` **or** `Whatsapp` (or `Bypass`) | Use `estimateCost()` |
| `Bypass` | No code: your app has already authenticated the signer. Enabled per account by Assinafy | `Email`, `Whatsapp` **or** `Bypass` (sends no invitation) | The notification |

Check what the plan allows before offering a method:
`(await client.workspaces.get(accountId, { expand: 'signing_features' })).signing_features`
holds `DigitalCertificate`, `VerificationIdDocumentFaceMatchBasic`,
`WhatsappNotification`, `Embed`, `Teams` and, where available, `VerificationBypass`; a `false` feature
answers `403` with `ApiError.code === 'PlanRestricted'`.

Each signer uses one notification method. Omitting `notification_methods` or passing `[]`
lets the API infer it. With neither method set, the default is email. The SDK rejects an invalid
combination before the request; the API would answer `400`.

#### WhatsApp verification and notification

WhatsApp requires a paid subscription. Use `assignments.estimateCost()` for the current fee. Create a phone-only signer or add a phone to an existing signer,
then request the `Whatsapp` channel explicitly:

```ts
const phoneSigner = await client.signers.create({
  full_name: 'Mobile Signer',
  whatsapp_phone_number: '+5511999990000',
});

const whatsappCost = await client.assignments.estimateCost(documentId, {
  method: 'virtual',
  signers: [{ verification_method: 'Whatsapp', notification_methods: ['Whatsapp'] }],
});

const whatsappAssignment = await client.assignments.create(documentId, {
  method: 'virtual',
  signers: [{
    id: phoneSigner.id,
    verification_method: 'Whatsapp',
    notification_methods: ['Whatsapp'],
  }],
});

const notices = await client.assignments.listWhatsAppNotifications(
  documentId,
  whatsappAssignment.id,
);
// IWhatsAppNotification[]:
// [{ sent_at, header, body, buttons: [{ text, url? }], phone_number, signer_id }]
```

The high-level helper selects this paid branch for a signer that has a phone
number but no email. Button URLs can contain signer credentials; do not log or
forward them outside the signing flow.

#### ICP-Brasil digital certificate

`DigitalCertificate` requires `method: 'virtual'`, the account feature, a CPF
or CNPJ in the signer's `government_id`, and exactly one certificate signer in
that signing step. Estimates take the same `step` as creation: with two or
more certificate signers, give each its own step in both calls. The price depends on the workspace; call `estimateCost()`
and use its `total_credits` as `max_total_credits` when creating the request. A certificate flow completes the signer's
virtual item; it cannot submit placed fields through the ordinary `collect`
signing endpoint.

The SDK rejects certificate signers on a `collect` assignment in both
`create()` and `estimateCost()` before any request. Branch on
`ValidationError.errors.code ===
'digital_certificate_requires_virtual_method'`, or compare it with the
exported `DIGITAL_CERTIFICATE_REQUIRES_VIRTUAL_METHOD` constant; do not match
the human-readable message.

**A1 and A3 are certificate media**, chosen by the signer in their browser at
signing time: A1 lives in software (a file on the machine) and A3 in hardware
(a token or smartcard). The API models both with the single
`DigitalCertificate` value — there is no `A1`/`A3` field to send, and the
resulting PAdES signature is qualified in either case. Certificate signers
complete a Web PKI handshake on two routes that are not part of this SDK.

```ts
const certificateSigner = await client.signers.update(signerId, {
  government_id: '390.533.447-05',
});

const certificateCost = await client.assignments.estimateCost(documentId, {
  method: 'virtual',
  signers: [{ step: 1, verification_method: 'DigitalCertificate', notification_methods: ['Email'] }],
});

await client.assignments.create(documentId, {
  method: 'virtual',
  signers: [{
    id: certificateSigner.id,
    step: 1,
    verification_method: 'DigitalCertificate',
    notification_methods: ['Email'],
  }],
});
```

Before opening the assignment, the signer must confirm identity data and accept
terms with `confirmData(..., { has_accepted_terms: true })` or `acceptTerms()`.
The regular `sign()` endpoint rejects certificate signers; they complete the
ICP-Brasil flow through Assinafy's browser integration. After completion,
`documents.download(documentId, 'pades')` returns the qualified PAdES artifact.

### Envelopes

An envelope sends up to 20 documents to the same signers (up to 20) at once:
one invitation per signer, one signing link for all of their documents, and one
document charge for the whole envelope. Each document keeps its own assignment,
status, certificate, downloads and webhooks. Upload the documents and wait for
`metadata_ready` first; do not create assignments on them.

```ts
const body = {
  name: 'Admission kit',
  message: 'Please sign the documents below.',
  reminder: 'weekly' as const,
  signers: [{ id: anaId }, { id: bobId, verification_method: 'Whatsapp' as const }],
  documents: [
    { id: contractId, signer_ids: [anaId, bobId], expires_at: '2026-12-31' },
    { id: policyId, signer_ids: [anaId] },
  ],
};

const estimate = await client.envelopes.estimateCost(body); // ICostEstimate, documents: 1
const envelope = await client.envelopes.create(
  { ...body, max_total_credits: estimate.total_credits },
  { idempotencyKey: crypto.randomUUID() }, // safe to retry after a lost response
);
// IEnvelope: { id, name, message, documents: [{ id, position, name, status, artifacts,
//   signers: [{ id, full_name, email, whatsapp_phone_number, completed, signed_at }] }],
// Read-only members receive no signing_urls.
//   counts: { pending_signature: 2 }, signing_urls: [{ signer_id, url, embedded }], created_at }

await client.envelopes.resendNotification(envelope.id, anaId); // one reminder for every document
const trail = await client.envelopes.listActivities(envelope.id, { sort: 'id' }); // each names document_id
const zip = await client.envelopes.download(envelope.id, 'certificated');      // 1 - contract.pdf, …
```

- Envelope signers sign at once (no `step`). A `DigitalCertificate` signer
  signs only `virtual` documents, alone on each; `collect` documents need
  `entries` whose signers are exactly their `signer_ids`.
- `update()` renames, changes the message or reorders (`document_ids`) without
  sending anything. `addDocument()` adds an unassigned document for existing
  signers; `removeDocument()` cancels one and the others carry on.
- `cancel()` cancels every open document and is safe to repeat. `delete()` works
  only once every document is closed (`409 EnvelopeOpen` before); the documents
  remain. A document of an open envelope cannot be deleted on its own.
- `documents.list({ envelope_id })` and `documents.details(id, { expand:
  ['envelope'] })` find an envelope's documents and a document's envelope.
- Creating, adding and estimating need the Envelopes plan feature (`403
  PlanRestricted`).
- The envelope's `reminder` applies once per signer across all of their
  unsigned documents; a later added document inherits it.

### Embedded signing

Embedded signing shows Assinafy's signing screen in an iframe inside your app.
This SDK covers the backend half; the browser half (iframe and `postMessage`
handshake) follows the API's Embedded Signing Guide. It needs the Embed plan
feature and an API key or user token — OAuth application tokens cannot mint
sessions.

```ts
// Once per origin: exact https://host[:port], at most 10; http only for localhost.
await client.embed.addOrigin('https://app.example.com');

const assignment = await client.assignments.create(documentId, {
  method: 'virtual',
  signers: [{ id: signerId, verification_method: 'Email', embedded: true }],
});
// The embedded signer's signing_urls entry is { signer_id, url: null, embedded: true }.

// Every time the frame is shown (including reloads), on your backend:
const { url, expires_at } = await client.embed.createSession(documentId, assignment.id, signerId);
// Hand `url` to that signer's page only; it works once, within 5 minutes. Never log or store it.
```

- The signer still receives the normal invitation with the 6-digit code they
  type in the frame. With `Bypass` verification and the `Bypass` notification
  (enabled per account) nothing is sent and no code is asked.
- `createSession()` answers `409` with `ApiError.code` `document_not_ready`
  (retry shortly), `already_signed`, `document_unavailable` or
  `embed_origins_missing`, `403` for a member who is not an owner or organizer, and
  `429` after 30 sessions per signer per hour.
- Frame events are UI hints. Confirm the outcome from webhooks or by reading the
  document before unlocking anything.

### Templates

`templates.list()` is part of the current OpenAPI document. Existing
integrations can also use five template-management routes—`create`, `get`,
`update`, `delete`, and `downloadPage`—that are absent from that document. See
[compatibility notes](COMPATIBILITY.md#template-management-extensions).
Template status casing can vary; normalize with
`template.status.toLowerCase()` when branching on it.

```ts
// Create a template by uploading a PDF (multipart). The template starts in
// an uploaded state and becomes ready once its pages are processed.
const created = await client.templates.create(
  { filePath: './nda.pdf' },          // or { buffer, fileName: 'nda.pdf' }
  { name: 'NDA template' },
);
// →
// {
//   resource: 'template', id: '1032...', name: 'nda.pdf',
//   document_name: 'nda.pdf', message: null, status: 'Uploaded',
//   roles: [{ id: '1032...', name: 'TemplateEditor', assignment_type: 'Editor' }],
//   pages: [], tags: [], created_at: '2026-…', updated_at: '2026-…'
// }

const { data, meta } = await client.templates.list({ search: 'NDA', 'per-page': 20 });
const template = await client.templates.get(created.id);   // includes pages[] + default_document_tags
await client.templates.update(created.id, { name: 'NDA v2', message: 'Please sign' });
const firstPage = template.pages?.[0];
if (firstPage) await client.templates.downloadPage(created.id, firstPage.id); // → Buffer (JPEG)
await client.templates.delete(created.id);

// Create a document from an existing, configured template. Fresh uploads have
// only an Editor role; add signer roles in Assinafy's editor first.
const configured = await client.templates.get(templateId);
const signerRole = configured.roles?.find(
  (role) => typeof role.assignment_type === 'string'
    && role.assignment_type.toLowerCase() !== 'editor',
);
if (!signerRole) throw new Error('Template has no signer role');
const generated = await client.documents.createFromTemplate(
  templateId,
  [{
    role_id: signerRole.id,
    email: 'signer@example.com',
    name: 'Example Signer',
    verification_method: 'Email',
    notification_methods: ['Email'],
  }],
  { name: 'NDA - Example', message: 'Please sign at your earliest convenience.' },
);
// The response starts at status: 'uploaded' with assignment: null. Follow
// documents.get(generated.id) or webhooks for pending_signature / failed.

// Estimate the cost before creating → ICostEstimate
await client.documents.estimateCostFromTemplate(templateId, [
  { role_id: 'role_id', verification_method: 'Email', notification_methods: ['Email'] },
]);
// → { documents: 1, total_credits: 0, document_balance: 67, credit_balance: 0,
//     has_sufficient_resources: true, blocking_reason: null, breakdown: [], … }
```

Each template signer uses an existing `id` or an `email`; `id` wins when both
are sent. An email reuses the matching account signer or creates one with the
supplied `name` and optional E.164 `whatsapp_phone_number`.

Assign each signing role to a different contact, even when the capacities differ.
A signer may also receive a copy. For WhatsApp, an existing contact must already
have a number. Supplying a number with a matching email leaves the stored contact unchanged.

The server derives the assignment method from the template. A template without
placed signer fields supports `DigitalCertificate`; a template with placed
fields returns `400` because it produces a `collect` assignment. The same rule
is applied by `estimateCostFromTemplate()`.

Template creation only uploads the PDF and provisions the default editor role —
configure roles/fields in the Assinafy editor (or the web UI) afterwards.
The `download_url` values in template page objects are protected URLs; prefer
`templates.downloadPage()` so the API credential is attached.

### Tags

Workspace-scoped labels that can be attached to documents and templates. Tag names are unique per workspace (case-insensitive).

```ts
await client.tags.list({ search: 'contract' });          // ITag[]
const tag = await client.tags.create({ name: 'Contracts', color: 'ff8800' });
await client.tags.update(tag.id, { name: 'Sales Contracts' });
await client.tags.update(tag.id, { color: null });        // clear the color
await client.tags.delete(tag.id);                         // 409 if still attached
await client.tags.delete(tag.id, { force: true });        // detach everywhere, then delete
```

Attach/detach tags on a specific document via `client.documents.listTags / replaceTags / addTags / detachTag` (see [Documents](#documents)).

Attaching takes up to 1,000 tag names and creates the missing ones; detaching takes the
tag's ID.
See [document tags](COMPATIBILITY.md#document-tags).

### Workspaces

Creation and updates take `name` and `notification_sender_type`. Updates also accept
`require_mfa`. Owners can require two-factor authentication for member logins with
`await client.workspaces.update(accountId, { require_mfa: true })`. Enable it on the
owner account first to avoid `409 OwnerMfaRequired`. Read the boolean with
`workspaces.get(accountId)`. API keys and third-party OAuth grants are unaffected.
The SDK also accepts the brand colors below.

```ts
// Colours are 6-char hex WITHOUT a leading '#' (unlike tags, which strip it).
// '#ff0066' is rejected — the account endpoints want exactly 6 characters.
await client.workspaces.create({
  name: 'My Workspace',
  notification_sender_type: 'Account',
  primary_color: 'ff0066',
  secondary_color: '0066ff',
});
// → { id, name, primary_color: 'ff0066', secondary_color: '0066ff', created_at }
await client.workspaces.list();
await client.workspaces.get(accountId);
// → also { limits: { webhook_endpoints: 3 } }; with the expansion, signing_features.
const { signing_features } = await client.workspaces.get(accountId, { expand: 'signing_features' });
await client.workspaces.update(accountId, {
  name: 'Renamed',
  notification_sender_type: 'User',
  primary_color: '112233',
});

// Branding
const theme = await client.workspaces.getTheme(accountId);
const logo = await client.workspaces.downloadLogo(accountId); // Buffer
await client.workspaces.uploadLogo(accountId, { filePath: './logo.png' });
await client.workspaces.uploadLogo(accountId, {
  buffer: logoBuffer,
  fileName: 'logo.png',
  contentType: 'image/png',
});
await client.workspaces.deleteLogo(accountId);

// Latest 12 months by default; daily statistics require a YYYY-MM month.
await client.workspaces.getStats(accountId);
await client.workspaces.getStats(accountId, {
  granularity: 'daily',
  month: '2026-06',
});

// Plan meter (not for OAuth applications): balances null = unlimited.
const usage = await client.workspaces.getUsage(accountId);
// → { plan: 'Pro', type: 'plan', documents_renewal_date: '2026-12-11',
//     balances: { documents: { balance, limit, spent }, credits: { balance, limit, spent } },
//     features: [{ id, code: 'Envelopes', name }, …] }

// The person or company behind the workspace (owners; API key or user token only).
const identity = await client.workspaces.getIdentity(accountId); // every field null until saved
// The first save needs name, taxpayer_id, phone_number, email and address
// (line1, house_number, neighborhood, postal_code); later saves send only changes,
// and null clears an optional field such as company or address.line2.
await client.workspaces.updateIdentity(accountId, { phone_number: '48999999999' });

// Workspace-wide alerts, set by owners; false silences an alert for everyone.
const policy = await client.workspaces.getNotificationPolicy(accountId); // { editable, owners_receive_all, events }
await client.workspaces.updateNotificationPolicy(accountId, { events: { SignerViewed: false } });

await client.workspaces.delete(accountId);
// `force` cancels an active paid subscription as part of account deletion. It
// is not a general bypass for unrelated deletion restrictions.
await client.workspaces.delete(restrictedAccountId, { force: true });
```

### Teams

Teams split what a workspace sees. A document, envelope or template filed under a team is
seen by its members (or, with `visibility: 'sender'`, only by its sender, templates aside) and by
owners; one under no team is seen by everyone. Creating teams, adding members
and filing into a team need the Teams plan feature (`403 PlanRestricted`);
listing, removing and taking items out never do. Team management is
owners-only; OAuth applications need `teams:read` / `teams:write`.

```ts
const team = await client.teams.create({ name: 'Legal', visibility: 'team' });
await client.teams.update(team.id, { name: 'Legal and compliance' });
const { credentials } = await client.teams.addMembers(team.id, [userId]);
await client.teams.removeMember(team.id, userId);

// File new work under the team, or move existing work (null: no team).
await client.documents.upload({ filePath: './nda.pdf' }, { team_id: team.id });
await client.documents.createFromTemplate(templateId, signers, { team_id: team.id });
await client.templates.create({ filePath: './nda.pdf' }, { team_id: team.id });
await client.teams.moveTemplate(templateId, team.id); // → template with team_id
await client.teams.moveDocument(documentId, team.id);
await client.teams.moveEnvelope(envelopeId, null); // owners only
await client.teams.moveAll(team.id, null);         // → { documents: 12, envelopes: 2, templates: 3 }

// A team that still holds items answers 409 unless told where they go.
await client.teams.delete(team.id, { team_id: null });
```

Moving a template requires `templates:write` for OAuth. A creator can file it in a team
they belong to. Owners can also pass `null` to remove it from its team. Future documents
inherit that team, so omit `team_id` when sending from a filed template. A different team
returns `400`. Previously sent documents keep their team.

By default, a member's API key and their apps' OAuth grants see what the member
sees. An owner can widen a credential to every team (Teams feature) or narrow it
again, with an API key or user token:

```ts
const reach = await client.teams.getCredentialReach(userId);
// → { api_key: false, oauth_grants: [{ id, client: 'Example CRM', workspace_wide: false }] }
await client.teams.setCredentialReach(userId, { api_key: true, oauth_grants: { [grantId]: true } });
```

### Field definitions

For a `collect` assignment, use the labels on the assignment item. Editing the definition
changes the options for future assignments. A `choice` takes 2–20 distinct Windows-1252 labels
of 1–100 characters without outer spaces, control characters, angle brackets or HTML entities.
Use `menu` (default) or `radio`. Sending `display: null` resets the menu.

```ts
const plan = await client.fields.create({
  name: 'Plan', type: 'choice', choices: ['Monthly', 'Yearly'], display: 'radio',
});
const check = await client.fields.validate(plan.id, 'Monthly');
// { type: 'choice', success: true, error_message: '' }
```

For `signerDocuments.sign()`, each entry is `{ itemId, fieldId, pageId, value? }`.
Send an exact label for a choice, a boolean for a checkbox and a number or text for a numeric
field. Required checkboxes must be true. Omit the value or send null for an empty optional item.

```ts
await client.fields.create({ type: 'text', name: 'Contract Number' });
await client.fields.list({ include_inactive: true, include_standard: true });
await client.fields.get(fieldId);
await client.fields.update(fieldId, { name: 'Updated Name' });
// A signer code is sent alone. Omit it to use workspace credentials.
await client.fields.validate(fieldId, '400.676.228-36', { signerAccessCode });

// Validate multiple values at once
await client.fields.validateMultiple(
  [
    { field_id: 'f1', value: '1111111111111' },
    { field_id: 'f2', value: 'value@example.com' },
  ],
  { signerAccessCode },
);

// Catalog of every field type the platform recognises
await client.fields.listTypes();
await client.fields.delete(fieldId);
```

### Authenticated user

```ts
const user = await client.users.getCurrent();
// → { id, name, email, telephone, government_id, is_email_verified,
//     has_accepted_terms, created_at, to_be_deleted_at }

// Cross-account document funnel, latest 12 monthly periods by default.
const monthly = await client.users.getStats();
const daily = await client.users.getStats({
  granularity: 'daily',
  month: '2026-06',
});
// Each row includes period, upload/send/certification totals, notification
// counts for email/WhatsApp/bypass, verification counts for
// email/WhatsApp/bypass/digital-certificate, viewed, and completed counts.

const preferences = await client.users.getNotificationPreferences();
await client.users.updateNotificationPreferences({
  SignerDeclined: false,
  DocumentExpired: false,
  ContractExpiring: true,
  SignerEmailFailed: true,
  PlanLimitNear: true,
  PlanLimitReached: true,
});
// Updates merge: omitted keys keep their current value. Both methods return
// the complete sixteen-key notification preference map.

// Push notifications on the user's phones, separate from e-mail (not for OAuth apps).
const push = await client.users.getPushPreferences(); // every key, default true
await client.users.updatePushPreferences({ SignerViewed: false });
```

Free workspace owners can turn monthly usage notices on or off individually.
`PlanLimitNear` warns when most documents have been used and `PlanLimitReached`
when the last one is used. Each notice goes out at most once per plan month.
These keys belong only to user e-mail preferences.

### Webhooks

An account has 1 webhook endpoint, or up to 3 on paid plans. Every active
endpoint subscribed to an event receives it independently. OAuth tokens need
`account:read` to read endpoints and `webhooks:write` to change them; the
creation response includes `secret` when signing is enabled. Store it then,
including for OAuth integrations. Reading it later requires an API key; OAuth
apps with `webhooks:write` can rotate a lost secret.

```ts
const endpoint = await client.webhooks.createEndpoint({
  name: 'ERP',
  url: 'https://example.com/webhooks/assinafy',
  email: 'ops@example.com',
  events: ['document_ready', 'signer_signed_document', 'signer_rejected_document'],
  signing_enabled: true, // sign deliveries with Standard Webhooks
});
// → { id, name, url, email, events, is_active, is_held, held_since,
//     signing_enabled, secret, created_at, updated_at }

const secret = endpoint.secret; // 'whsec_…'; store securely at creation
await client.webhooks.listEndpoints();                                  // IWebhookEndpoint[]
await client.webhooks.listEndpoints(undefined, { url: 'https://example.com/webhooks/assinafy' }); // exact URL filter
await client.webhooks.getEndpoint(endpoint.id);
// Rotate at once, the old secret stopping now: rotateEndpointSecret(endpoint.id).
// Or keep the old secret signing beside the new one for 24 hours while the receiver switches:
// → { secret: 'whsec_…', previous_secret_expires_at: '2026-11-12T14:00:00Z' }
const { secret: newSecret } = await client.webhooks.rotateEndpointSecret(endpoint.id, undefined, { keep_previous: true }); // store it
// One signed `webhook_test` delivery now (also to a held endpoint); 10 per 10 minutes.
const attempt = await client.webhooks.testEndpoint(endpoint.id); // IWebhookDispatch, kind: 'manual'

await client.webhooks.listEventTypes();
const history = await client.webhooks.listDispatches({
  endpoint_id: endpoint.id,
  delivered: false,
  page: 1,
  'per-page': 20,
}); // { data: IWebhookDispatch[], meta?: PaginationMeta }
const failed = history.data.find((item) => item.event !== 'webhook_test'); // An endpoint test cannot be retried
if (failed) await client.webhooks.retryDispatch(failed.id); // IWebhookDispatch

await client.webhooks.updateEndpoint(endpoint.id, { is_active: false }); // only the fields sent
await client.webhooks.deleteEndpoint(endpoint.id);       // frees the plan slot
// Alternative when the integration kept only the registered URL:
// await client.webhooks.deleteEndpointByUrl('https://example.com/webhooks/assinafy');
```

New or changed webhook URLs must use HTTPS. `createEndpoint()` returns `403`
once the plan's limit is reached and `400`
when another endpoint of the workspace already uses the same `url`. When
`events` is omitted or empty, the SDK sends the exported
`DEFAULT_WEBHOOK_EVENTS`: `document_ready`, `document_prepared`,
`signer_signed_document`, `signer_rejected_document`, and
`document_processing_failed`. In
`updateEndpoint()`, `signing_enabled: true` generates a secret if there is none
and returns that new secret once; `false` discards it.

The earlier routes remain and act on the account's oldest endpoint:
`register()` (create or update), `get()` (`url` is `null` while there is no endpoint) and
`inactivate()`.

Assinafy delivers each event as an HTTP `POST` with
`Content-Type: application/json`, `Connection: close` and the headers
`webhook-id` (identical on every attempt of the same event to the same
endpoint — deduplicate on it), `webhook-timestamp` and, with signing on,
`webhook-signature`. Any `2xx` is success. Connection errors, timeouts, `408`,
`429`, and `5xx` responses receive up to six attempts about ten minutes apart;
other statuses are final. After ten failed deliveries in a row, `is_held`
becomes true and the oldest missed event is probed after 3, 15, and 60 minutes,
then every six hours. Success resumes delivery and replays missed events oldest
first. `retryDispatch()` sends once immediately, even while held. Dispatch
history keeps the first 2,000 response bytes for seven days.

Each history or retry result is an `IWebhookDispatch`:

```ts
type WebhookDispatchShape = {
  resource?: string;
  id: string;
  event: string | null;
  activity_id: number;
  endpoint_id?: string | null; // null once the endpoint is deleted
  endpoint: string | null;
  payload: IWebhookPayload | Record<string, unknown> | null;
  delivered: boolean;
  webhook_id?: string | null;
  attempt?: number | null;
  kind?: 'scheduled' | 'probe' | 'manual' | string;
  will_retry?: boolean;
  http_status: number | null;
  response_body: string | null;
  error: string | null;
  created_at: string;
  updated_at?: string;
};
```

Every delivery body uses this envelope:

```ts
type WebhookPayloadShape = {
  id: number;                         // internal activity ID; deduplicate on webhook-id
  event: string;
  message: string | null;
  payload: Record<string, unknown> | null;
  origin: { ip?: string; 'user-agent'?: string } | null;
  created_at: number;                 // Unix seconds
  subject: { type: 'User' | 'Signer' | 'Account' | 'Document' | 'Template'; [key: string]: unknown };
  object: { type: 'User' | 'Signer' | 'Account' | 'Document' | 'Template'; [key: string]: unknown };
  account_id: string;
};
```

Event-specific values are:

| `event` | `subject.type` | `object.type` | `payload` keys |
| --- | --- | --- | --- |
| `document_uploaded` | `User` | `Document` | — |
| `document_metadata_ready` | `User` | `Document` | — |
| `document_prepared` | `User` | `Document` | — |
| `assignment_created` | `User` | `Document` | `user_name`, `user_email`, `user_telephone` |
| `document_ready` | `Account` | `Document` | — |
| `document_processing_failed` | `Account` | `Document` | `error_message` |
| `signature_requested` | `User` | `Document` | `signer_email`, `signer_full_name`, or `signer_whatsapp_phone_number`, according to channel |
| `signature_reminder_sent` | `Document` | `Document` | `signer_full_name`, `signer_email`, `signer_whatsapp_phone_number`, `notification_method` |
| `signature_request_delivery_failed` | `Signer` | `Document` | `signer_full_name`, `signer_email`, `signer_whatsapp_phone_number`, `notification_method` (`whatsapp` or `email`) |
| `signature_request_delivered` | `Signer` | `Document` | `signer_full_name`, `signer_email`, `signer_whatsapp_phone_number`, `notification_method` (`email`) |
| `signature_request_opened` | `Signer` | `Document` | `signer_full_name`, `signer_email`, `signer_whatsapp_phone_number`, `notification_method` (`email`) |
| `signer_created` | `User` | `Signer` | `signer_full_name` |
| `signer_email_verified` | `Signer` | `Document` | `signer_email` |
| `signer_whatsapp_verified` | `Signer` | `Document` | `signer_whatsapp_phone_number` |
| `signer_data_confirmed` | `Signer` | `Document` | `signer_email` |
| `signer_viewed_document` | `Signer` | `Document` | `signer_full_name` |
| `signer_identity_verified` | `Signer` | `Document` | `signer_full_name`, `evidence` when available |
| `signer_identity_verification_failed` | `Signer` | `Document` | `signer_full_name`, `reason` |
| `signer_identity_review_required` | `Signer` | `Document` | `signer_full_name`, `reason_codes` |
| `signer_identity_review_approved` | `Signer` | `Document` | `signer_full_name`, `reviewer_id`, `reviewer_name`, `reason_codes` |
| `signer_identity_review_rejected` | `Signer` | `Document` | `signer_full_name`, `reviewer_id`, `reviewer_name`, `note` |
| `document_approved` | `Signer` | `Document` | `signer_full_name` |
| `approval_rejected` | `Signer` | `Document` | `signer_full_name`, `reason` |
| `signer_handoff` | `Signer` | `Document` | `signer_full_name`, `replacement_name`, `sender_name`, `sign_as`, `reason` |
| `signer_replaced` | `User` | `Document` | `signer_full_name`, `replacement_name`, `sender_name`, `sign_as`, `reason` |
| `signer_signed_document` | `Signer` | `Document` | `signer_full_name` |
| `signer_rejected_document` | `Signer` | `Document` | `signer_full_name` |
| `user_rejected_document` | `User` | `Document` | `user_name` |
| `document_expiring` | `Document` | `Document` | — |
| `document_expired` | `Document` | `Document` | — |
| `template_created` | `User` | `Template` | — |
| `template_processed` | `User` | `Template` | — |
| `template_processing_failed` | `Account` | `Template` | `error_message` |

`payload`, `subject`, and `object` are event-dependent. Accept unknown fields
for forward compatibility and acknowledge only after durable, idempotent
processing. Non-`2xx` responses, timeouts, and connection failures all count as
failed deliveries. `assignment_created` and `document_metadata_ready` have no
guaranteed ordering. For account entities, Assinafy removes the `integration`
property before delivery.

`signature_reminder_sent` accompanies `signature_requested` for each reminder
that went out. `signature_request_delivery_failed` reports an invitation or
reminder that WhatsApp or the e-mail service could not deliver (a bounce, a
rejection, or a spam report after delivery); the signer's
`notification_history` gives the `error_code`. `signature_request_delivered`
and `signature_request_opened` report an e-mailed invitation or reminder that
reached the mailbox or was opened (approximate: prefetching and link scanners
can count as an opening); each is sent once per message and is not listed in
document activities. `document_expiring` fires
once per deadline when it is less than 24 hours away and the remaining signers
were warned; `document_expired` fires when the deadline passed and the status
became `expired`. Reminders and both deadline events carry the document itself
as `subject`. Subscribe to these events explicitly; the default set does not
include them.

### Webhook verification

With `signing_enabled: true`, every delivery is signed following
[Standard Webhooks](https://www.standardwebhooks.com): HMAC-SHA256 over
`{webhook-id}.{webhook-timestamp}.{raw body}`, keyed with the base64 value after
the `whsec_` prefix. `verifySignature()` compares in constant time and rejects a
`webhook-timestamp` more than 5 minutes from the local clock. Pass the **raw**
body, never re-serialized JSON.

```ts
import express from 'express';

const webhookClient = new AssinafyClient({
  webhookSecret: process.env.ASSINAFY_WEBHOOK_SECRET, // 'whsec_…' from getEndpointSecret()
});

app.post('/webhooks/assinafy', express.raw({ type: 'application/json' }), (req, res) => {
  const rawBody = req.body as Buffer;
  if (!webhookClient.webhookVerifier.verifySignature(rawBody, req.headers)) {
    return res.status(401).send('Invalid signature');
  }

  const event = webhookClient.webhookVerifier.extractEvent(rawBody);
  const type = webhookClient.webhookVerifier.getEventType(event);
  const data = webhookClient.webhookVerifier.getEventData(event);
  // Deduplicate on req.headers['webhook-id'] before processing.

  switch (type) {
    case 'document_ready':             break;
    case 'signer_signed_document':     break;
    case 'signer_rejected_document':   break;
    case 'document_processing_failed': break;
  }
  res.sendStatus(200);
});
```

On Fetch runtimes (`Request`), pass `await request.text()` and
`request.headers`. The clock tolerance is the optional third argument, in
seconds. After `rotateEndpointSecret()`, update the receiver's secret at once.

### Signer-side endpoints

For building custom signer portals. Every call takes the `signer-access-code`
that Assinafy emails/whatsapps to the signer, on a transport that never carries
the workspace credentials. A code closes 30 minutes after its signer is done;
reads then return only the signer's status and every other route answers `410`.
An envelope code opens each of the envelope's documents.

```ts
await client.signerDocuments.self(accessCode); // includes language: 'pt-BR' | 'en' | null
// The signing page and messages language; available before verification and kept on the signer.
await client.signerDocuments.setLanguage(accessCode, 'en'); // { language: 'en' }
await client.signerDocuments.verifyEmail({ signerAccessCode: accessCode, verificationCode: '123456' });

await client.signerDocuments.getCurrent(signerId, accessCode, { expand: ['envelope'] });
const { data } = await client.signerDocuments.list(signerId, accessCode, { envelope_id, 'per-page': 20 });
// For is_readable === false, direct the signer to that document’s own link.
// A true flag includes identity checks still in review.
// Signer-side counterpart of documents.search(), authorised by the access code.
const found = await client.signerDocuments.search(signerId, accessCode, 'invoice');
// Only the original; an unusable code redirects, which the SDK reports as ApiError 302.
await client.signerDocuments.download(signerId, documentId, 'original', accessCode);

// The contact the signer's channel needs (it must be theirs) and the terms:
await client.signerDocuments.confirmData(documentId, accessCode, {
  email: 'me@example.com',
  has_accepted_terms: true,
}); // null (the API answers data: [])
// Alternatively, accept terms separately before getAssignment():
// await client.signerDocuments.acceptTerms(accessCode); // { full_name, email, has_accepted_terms }

// Branding for every screen, also before verification and after deletion
const theme = await client.signerDocuments.getTheme(accessCode); // { account_name, primary_color, secondary_color, logo }
const logo = await client.signerDocuments.downloadLogo(accessCode); // Buffer; 404 without a logo

// The certified copy is never downloaded with the code; it is sent to the signer.
// signable.certified_copy → { available, notification_method, resends_left }
await client.signerDocuments.resendCertifiedCopy(accessCode); // { available, notification_method, resends_left, sent_to }
// From the link in that message (token = its last path segment):
const certified = await client.signerDocuments.downloadCertifiedCopy(token); // 302 → ApiError when expired
const pades = await client.signerDocuments.downloadCertifiedCopy(token, 'pades'); // 404 if unavailable
await client.signerDocuments.resendCertifiedCopyFromLink(token);

// Signature image management ({ reuse: true } persists it for future documents)
await client.signerDocuments.uploadSignature(accessCode, pngBuffer, { imageType: 'signature', reuse: true });
await client.signerDocuments.downloadSignature(accessCode, 'signature');

// Sign / decline (records a view; an envelope code may name another of its documents)
const signable = await client.signerDocuments.getAssignment(accessCode, { documentId });
// `sign()` is for collect assignments and requires every placed field value.
await client.signerDocuments.sign(documentId, assignmentId, accessCode, [
  { itemId, fieldId, pageId, value: 'Signed by the signer' },
]);
await client.signerDocuments.decline(documentId, assignmentId, accessCode, 'Not authorized');

// `signMultiple()` is for virtual assignments only.
await client.signerDocuments.signMultiple(['doc-1', 'doc-2'], accessCode);
await client.signerDocuments.declineMultiple(['doc-1'], 'Unfavorable terms', accessCode);
```

`sign()` also requires virtual signers to have confirmed their data first, but
virtual assignments should normally use `signMultiple()`. Certificate signers
cannot use `sign()`; see [Paid signing branches](#paid-signing-branches).
A signer who already signed and calls `sign()` again gets `200` with the
current assignment, even after that signature closed the document, so it is
safe to repeat after a lost response.

## High-level helper

Uploads a PDF, reuses or creates signers by email, creates a virtual assignment
immediately, and optionally waits for processing before returning.

```ts
const result = await client.uploadAndRequestSignatures({
  source: { filePath: './contract.pdf' },
  signers: [
    { name: 'Example Signer A', email: 'signer-a@example.com' },
    { name: 'Example Signer B', email: 'signer-b@example.com' },
  ],
  message: 'Please sign',
  waitForReady: true,
  waitOptions: { maxWaitMs: 30_000, pollIntervalMs: 1_000 },
  expiresAt: '2027-12-31T00:00:00Z',
  copyReceivers: ['existing-copy-recipient-signer-id'],
});

result.document;   // fully-processed IDocumentDetailsResponse (waitForReady: true, the default);
                   // the raw IDocumentUploadResponse when waitForReady: false
result.assignment; // IAssignment
result.signer_ids; // string[]
```

`waitForReady: false` skips post-assignment polling and returns the initial
upload response. With the default `true`, the helper creates the assignment first and
then waits for the current document details. The API allows
virtual assignments in `uploaded` and `metadata_processing` and promotes them
automatically; only `collect` assignments require rendered pages.
Every signer above uses the default email channel. A phone-only signer selects
the paid WhatsApp branch described earlier. `copyReceivers` accepts existing
signer IDs, not email addresses; they receive a copy of the signed document.

The helper is not transactional. A post-assignment polling error includes the
created `documentId`, `assignmentId`, and `signerIds` in its `context` (and in
`ValidationError.errors` for timeouts); inspect those IDs before deciding
whether to retry the workflow.

## Errors

HTTP methods reject with an `AssinafyError` subclass. Synchronous helpers such
as `oauth.readAuthorizationCallback()` can throw `ValidationError` before any
request.

```ts
import { ApiError, OAuthError, ValidationError, NetworkError, AssinafyError } from '@assinafy/sdk';

try {
  await client.documents.upload({ filePath: './x.pdf' });
} catch (err) {
  if (err instanceof ValidationError) {
    console.error('Validation failed:', err.errors);
  } else if (err instanceof OAuthError) {
    // OAuthError extends ApiError; branch on the RFC 6749 code, not the message.
    console.error('OAuth error:', err.error, err.errorDescription);
  } else if (err instanceof ApiError) {
    console.error(`API error ${err.statusCode}:`, err.code, err.fieldErrors);
    // `err.code` names refusals you can act on ('PlanRestricted', 'CreditCeilingExceeded',
    // 'IdempotencyKeyInUse', 'EnvelopeOpen', …); `err.fieldErrors` lists each refused
    // field of a 400 as { field, code, message }. `err.challenge` carries the parsed
    // WWW-Authenticate header — on a 403 it names the OAuth scope that is missing.
  } else if (err instanceof NetworkError) {
    console.error('Network error:', err.message);
  } else if (err instanceof AssinafyError) {
    console.error('SDK error:', err.message, err.context);
  }
}
```

`err.challenge` is an already-parsed `IAuthenticateChallenge`. The parser used
internally is exported as `parseWwwAuthenticate()`, for reading the
`WWW-Authenticate` header of responses received outside the SDK.

Besides the codes named in each section, these refusals carry an
`ApiError.code`:

| `err.code` | Status | When |
| --- | --- | --- |
| `FreePlanSignerLimit` | `403` | A free workspace asks for more than three signers when creating or estimating an assignment, envelope, template document or scheduled send |
| `DocumentClosed` | `409` | The document closed and will not reopen; do not retry |
| `EmailVerificationRequired`, `WhatsappVerificationRequired`, `IdentityVerificationRequired`, `TermsNotAccepted` | `400` | A signer route needs that step first |
| `SignatureImageInvalid`, `SignatureImageBlank` | `400` | Signature upload: the file is not PNG or JPEG, or the image is blank |
| `InvalidEmail` | `400` | Signer create/update or `confirmData()`: the address cannot receive messages |
| `InactiveWorkspaceMember` | `403` | The member's access to the workspace was deactivated |
| `FreeWorkspaceLimit` | `403` | Creating an additional workspace without a paid plan |
| `FreePlanEmailLimit` | `429` | `scheduledSends.sendNow()` reached the free plan's daily signer e-mail limit; read `Retry-After`. Nothing is charged, the send stays pending, and the SDK never retries it automatically |
| `FreePlanEmailLimitExceeded` | `429` | The request alone invites more signers by e-mail than the free plan allows in a day; do not retry. Nothing is sent or charged |

## API host

The API is at `https://api.assinafy.com.br/v1`, the `baseUrl` default. OAuth
discovery starts from the configured `baseUrl`: the protected-resource
document (`https://api.assinafy.com.br/.well-known/oauth-protected-resource`)
names the issuer, whose metadata is at
`https://auth.assinafy.com.br/.well-known/oauth-authorization-server`, with the
consent screen at `/oauth/authorize`. Discover the issuer from the API origin
rather than hardcoding it:

```ts
const client = new AssinafyClient({ baseUrl: 'https://api.assinafy.com.br/v1' });
const metadata = await client.oauth.getAuthorizationServerMetadata();
const request = await client.oauth.createAuthorizationUrl({
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  redirectUri: 'https://myapp.example.com/oauth/callback',
  scopes: ['documents:read', 'account:read', 'offline_access'],
});
```

Keep each connection's issuer, client ID, credentials, workspace and `baseUrl`
together. Token, revocation and userinfo requests
use the configured `baseUrl`. For local testing, expose only the callback
through an HTTPS tunnel, register its exact URL and revoke tokens afterward.
See [COMPATIBILITY.md](COMPATIBILITY.md).

## Development

```bash
bun install --frozen-lockfile
bun run typecheck    # source, script, and test type checks
bun run lint
bun test             # bun:test suites
bun run test:coverage
bun run build        # tsup → dist/ (CJS + ESM + .d.ts)
bun run lint:pkg     # publint + arethetypeswrong
bun run verify       # complete local release gate
```

## Documentation

- **[README.md](README.md)** — the same complete reference in Portuguese
- [API_COVERAGE.md](API_COVERAGE.md) — operation map
- [COMPATIBILITY.md](COMPATIBILITY.md) — request and response variants
- [RELEASING.md](RELEASING.md) — publishing process
- [API documentation](https://api.assinafy.com.br/v1/docs)

## License

MIT
