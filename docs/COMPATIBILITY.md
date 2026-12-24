# API compatibility

The SDK targets the official Assinafy contract at
[`/v1/docs/openapi.json`](https://api.assinafy.com.br/v1/docs/openapi.json).
New integrations should send the published request shape. Compatibility paths
are narrow, typed, and used only when a caller selects one or when a validation
response unambiguously requests an older shape.

The SDK also includes the production contract additions for:

- the `pades` document artifact;
- `DigitalCertificate` verification on direct and template assignment creation
  and cost estimation (templates with placed signer fields return `400`);
- typed `display_settings` for collect fields;
- signer `government_id` updates;
- signature-image `reuse`;
- the documented `400` response from `GET /sign`; and
- the dedicated `SignerSelf` response fields.

Older signer-self responses can omit `has_signature`, `has_initial`, and
`is_signature_reusable`; assignment signers can omit `notification_history`.
Those fields are optional in the SDK response types.

## Responses

The [operation map](API_COVERAGE.md) links to each HTTP request and response.
For `{ "status": 200, "message": "", "data": { "period": "P6M" } }`,
`client.retention.getPeriod()` returns `{ period: "P6M" }`. List methods return
`{ data, meta }` with pagination from the response headers. Acknowledgements
resolve to `void` and binary downloads return a `Buffer`. OAuth token responses
and user info are flat objects. Inspect `ApiError.statusCode`, `code` and
`fieldErrors` when a request fails. An unknown workspace returns `404`.
For workspace lists, send scalar filters. The SDK handles documented array
options such as tag expansions and contract statuses before serialization.

## Approval and signer changes

Use [the participant workflow](README.en.md#approvals-and-signer-changes)
with a verified access code. The SDK sends the code in the query without workspace
credentials. Approval sends `scrolled_to_end` in JSON. Signing sends it in the
query. Only the original sender can preview or replace a signer with an existing
workspace contact. Use the sender's API key. OAuth applications receive `403`
even with both document scopes.

## Contract lifecycle management (CLM)

The API exposes the six contract lifecycle operations under
`/v1/accounts/{accountId}` through `client.contracts`. They track terms on an
existing document, link signed amendment/renewal/termination instruments, run
the hourly renewal and expiration lifecycle, and expose portfolio filters.
OAuth reads require `documents:read`; writes require `documents:write` plus a
workspace plan with contract tracking.

Owner assignment is optional. Integrations that do not manage ownership can
omit `owner_id` without discovering or supplying workspace member IDs.
Workspace membership is never available to OAuth tokens, including those with
`account:read`: the member directory includes other members' and pending
invitees' emails, roles, and session-only data. Adding it to that scope would
expand existing grants without renewed consent.

For an explicit "assign to me" action, `client.oauth.getUserInfo()` calls
`GET /v1/oauth/userinfo` with the `openid` scope. Its `sub` is the signed-in
user's ID in the format accepted by `owner_id`; this does not enumerate other
members. Assignment to someone else by email is not a supported contract field.

An amendment's `apply_error` is human-readable text, not a stable code. Do not
parse it to select localized guidance. The published causes are a missing
contract-tracking plan, a parent that cannot accept the delta, an earlier signed
instrument still pending, a later signed instrument already applied, and an
unexpected failure. Refusals of the contract routes themselves carry a
machine-readable `ApiError.code` (`ContractChanged`, `NoContractTerms`,
`PlanRestricted`) and, for a `400`, `ApiError.fieldErrors`.

A workspace whose plan does not include contract tracking receives `403`; the
SDK does not reinterpret it. Read operations remain available after a plan
lapses; writes are plan-gated. Signed amendments wait and the lifecycle catches
up after the plan returns, as defined by the API's integration guide.

`documents.details()` can expose `has_contract` only in a workspace context and
only when contract tracking is available. A missing key means unknown, not
false. The sixteen notification preferences include
`ContractRenewalNotice`, `ContractExpiring`, `ContractExpired`, and
`ContractRenewed`. Contract changes also use the typed
`document_contract_*` webhook event names; obtain the current subscribable
catalog with `webhooks.listEventTypes()`.

`DocumentStatsRow` separates notification-channel counters from verification
method counters. Notification counters are not mutually exclusive.
`signature_requests_verification_{email,whatsapp,bypass,digital_certificate}`
are mutually exclusive and sum to `signature_requests` minus the
`IdDocumentFaceMatchBasic` requests, which have no counter. Older unsuffixed email
and WhatsApp counters remain optional.

## OAuth uses separate API and authorization hosts

The flow deliberately spans two hosts, which no other part of this SDK does:

```text
GET   https://api.assinafy.com.br/.well-known/oauth-protected-resource   # host root, NOT /v1
GET   https://auth.assinafy.com.br/.well-known/oauth-authorization-server
GET   https://auth.assinafy.com.br/oauth/authorize                       # browser only
POST  https://api.assinafy.com.br/v1/oauth/token
POST  https://api.assinafy.com.br/v1/oauth/revoke
GET   https://api.assinafy.com.br/v1/oauth/userinfo
```

`getProtectedResourceMetadata()` therefore builds its URL from the configured
base URL's **origin**, not from `baseUrl` itself, and
`getAuthorizationServerMetadata()` issues a cross-host request on the
credential-free transport.

Discover the issuer from the API origin instead of hardcoding it: without an
argument, `getAuthorizationServerMetadata()` and `createAuthorizationUrl()`
read the protected-resource document of the configured `baseUrl` and use the
authorization server it names.

```ts
const client = new AssinafyClient({ baseUrl: 'https://api.assinafy.com.br/v1' });
const metadata = await client.oauth.getAuthorizationServerMetadata();
const request = await client.oauth.createAuthorizationUrl({
  clientId: process.env.ASSINAFY_CLIENT_ID!,
  redirectUri: 'https://myapp.example.com/oauth/callback',
  scopes: ['documents:read', 'account:read', 'offline_access'],
});
```

Keep each connection's issuer, client, credentials, workspace ID and `baseUrl`
together. Token, revocation and userinfo requests use the
configured `baseUrl`. Use a temporary HTTPS tunnel for local callbacks and
register its exact callback URL before starting the connection.

Response shapes diverge from the rest of the API on purpose:

| Operation | Success body | Error body |
| --- | --- | --- |
| Discovery documents | bare metadata object (RFC 8615) | — |
| `POST /oauth/token`, `POST /oauth/revoke` | flat, no envelope (RFC 6749 §5.1) | flat `{ error, error_description }` (§5.2) |
| `GET /oauth/userinfo` | flat claims object (OIDC Core §5.3.2) | the usual `{ status, message, data }` envelope |

Both JSON and `application/x-www-form-urlencoded` bodies are accepted by the
token and revocation endpoints, and the production OpenAPI document lists both.
The SDK sends `application/x-www-form-urlencoded`: the encoding RFC 6749 and
RFC 7009 define and the OAuth Integration Guide uses.

The RFC 8707 `resource` indicator defaults to the configured API origin, and is
omitted when that origin is a loopback `http://` host — the shape used by mock
servers and the packed-consumer smoke test, which has no valid resource
identifier.

## List pagination

Two behaviours observed on document and signer lists are silent rather than
loud, so neither surfaces as an error a caller could react to:

- Only the hyphenated `per-page` is read. `per_page` is accepted and discarded,
  and the response falls back to the default of 20 rows. The SDK normalizes
  `per_page` to `per-page` on every list method, and an explicit `per-page`
  wins if both are supplied.
- `per-page` is capped at **50** (default 20) on document and signer lists. A
  request for 100 returns 50 rows with a `200`, so page-size arithmetic based
  on the requested value is wrong by half. That maximum is exported as
  `MAX_LIST_PAGE_SIZE`.

```ts
import { MAX_LIST_PAGE_SIZE } from '@assinafy/sdk';

const { data, meta } = await client.documents.list({ 'per-page': MAX_LIST_PAGE_SIZE });
// meta is read from the X-Pagination-* response headers, so it reports the
// page size the server actually applied — prefer it over the requested value.
```

`signers.findByEmail()` pins this maximum when scanning matching signer pages.
`retention.listHidden()` accepts 100 rows per page and defaults to 20.

### Document activities

`GET /v1/documents/{documentId}/activities` is paginated: 20 entries
per page by default, with `page`, `per-page` (at most 50, as above), and `sort`
(`-id` for newest first, the default; `id` for oldest first). A page beyond the
end returns an empty `data` array. `envelopes.listActivities()` reads an
envelope's trail the same way.

`documents.activities(documentId, params?)` continues to return
`IDocumentActivity[]`, normalizing an absent body to `[]`. It accepts `per_page`
as an alias for `per-page`, with the hyphenated form taking precedence. It makes
one request. Use `documents.listActivities()` to receive `{ data, meta }`, with
`current_page`, `per_page`, `total` and `last_page` parsed from the
`X-Pagination-*` headers. `meta` is absent when the server sends no pagination
headers.

```ts
import type { IDocumentActivity } from '@assinafy/sdk';

const events: IDocumentActivity[] = [];
for (let page = 1; ; page++) {
  const { data, meta } = await client.documents.listActivities('document-id', {
    page, 'per-page': 50, sort: 'id',
  });
  events.push(...data);
  // A response without pagination headers has no meta: stop after it.
  if (!meta?.last_page || page >= meta.last_page || data.length === 0) break;
}
```

The change from an unpaged history to a default page of 20 affects
existing clients even without an SDK upgrade: a successful request no longer
implies a complete activity log. SDK 2.9.1 and earlier cannot request later
pages through `activities()`. Integrations that need the full history must
upgrade to SDK 2.10.0 or later and explicitly traverse
pages. This SDK change does not automatically fetch the entire history.

## Assignment list account context

`GET /v1/assignments` takes the workspace in the camel-case `accountId` query
parameter (required unless an OAuth token names it) even though most
account-scoped routes place it in the path. The SDK always sends it, from the
optional method argument or the client default:

```ts
const page = await client.assignments.list(
  { page: 1, 'per-page': 20 },
  'account-id',
);
// Request query: ?page=1&per-page=20&accountId=account-id
// Response: { data: IAssignment[], meta?: PaginationMeta }
```

If neither source supplies an account ID, the SDK throws `ValidationError`
before making the request.

## Template management extensions

The public reference includes listing templates and moving them between teams.

```text
GET /v1/accounts/{accountId}/templates
PUT /v1/accounts/{accountId}/templates/{templateId}/team
```

Use `teams.moveTemplate(templateId, teamId)` with `templates:write` for OAuth.
Future documents inherit the template's team. A conflicting team on creation
returns `400`. Owners can remove the filing with an explicit null team ID.

Existing integrations can also use these routes:

```text
POST   /v1/accounts/{accountId}/templates
GET    /v1/accounts/{accountId}/templates/{templateId}
PUT    /v1/accounts/{accountId}/templates/{templateId}
DELETE /v1/accounts/{accountId}/templates/{templateId}
GET    /v1/accounts/{accountId}/templates/{templateId}/pages/{pageId}/download
```

They map to `templates.create`, `get`, `update`, `delete`, and `downloadPage`
and are excluded from the official operation count. Template status casing can
vary, so normalize before branching:

```ts
if (template.status.toLowerCase() === 'ready') {
  // rendered pages are available
}
```

A page object's `download_url` is protected by account authentication. Prefer
`templates.downloadPage(templateId, pageId)` so the SDK attaches credentials
and returns the JPEG bytes as a `Buffer`.

## Public send-token request

The operation requires both `channel` and `recipient`; `email` is the only
channel, and the response `data` is `{ document, channel, recipient }`:

```http
PUT /v1/public/documents/{documentId}/send-token
Content-Type: application/json

{ "channel": "email", "recipient": "signer@example.com" }
```

```ts
const { recipient } = await client.documents.sendToken(documentId, 'signer@example.com');
```

## Document tags

The published contract specifies existing tag IDs for replace and attach.
**Check the IDs in the response.** Some servers resolve each supplied string
as a name and can create a new tag named after the ID. If the IDs differ,
stop and inspect `listTags()` before making another change. Detach uses the
actual ID returned for the attachment.

```ts
const tag = await client.tags.create({ name: 'Contracts', color: '#ff8800' });
await client.documents.addTags(documentId, [tag.id]);
await client.documents.replaceTags(documentId, [tag.id]);
const result = await client.documents.detachTag(documentId, tag.id);
// result → { detached: true }
```

The API accepts a tag color with or without a leading `#` and returns the
stored six-character value without it. Unknown tag names are not the normal
attachment input; create or list the tag first and send its ID. An empty array
passed to `replaceTags` detaches every tag. The SDK sends the supplied strings
unchanged; it does not retry a successful mutation or translate names to IDs.
Use `tags.list({ expand: ['in_use', 'documents_count', 'templates_count', 'default_for_templates_count'] })`
for usage details. Team visibility affects document counts.

## Account branding fields

The official account create/update request schemas define `name` and
`notification_sender_type`. Updates also accept a boolean `require_mfa` for
member logins. Enabling it requires two-factor authentication on the owner's
own account (`409 OwnerMfaRequired`). The response includes `primary_color` and
`secondary_color`. The SDK also retains those two color fields as optional
create/update inputs. Account colors must be six hexadecimal characters without
a leading `#`. `getTheme`, `downloadLogo`, `uploadLogo`, and `deleteLogo` are
official operations.

`workspaces.delete(accountId, { force: true })` requests cancellation of an
active paid subscription as part of account deletion. It is not a general
override for unrelated deletion restrictions.

## Field definitions

Create requires `type` and `name`. Create and update accept nullable `regex`,
`is_required`, `is_active`, `choices` and `display`. Standard fields are fixed. Other pre-defined
fields allow changes to `is_active` and `is_required`. A choice field requires 2–20 distinct labels.
The layout defaults to `menu` and can be set to `radio`. Updating the labels
leaves existing assignment items with the choices originally offered.

Field validation authenticates with the workspace credentials or with a signer
access code. With `signerAccessCode`, `fields.validate()` and
`validateMultiple()` send the code as the `signer-access-code` query on the
credential-free transport, so it never travels with the API key or token.

## Signer request extensions

The official signer schemas use `full_name`, `email`, `whatsapp_phone_number`,
and `government_id` on both create and update. `government_id` is sent as given:
the API strips formatting itself and keeps the letters of an alphanumeric CNPJ
(`12.ABC.345/01DE-35` is stored as `12ABC34501DE35`). Three older integration
inputs remain accepted:

- `phone` is normalized to `whatsapp_phone_number` before transmission;
- `cpf` is normalized to digits and forwarded.

New integrations should use the official fields, including `government_id`. `cpf` is not an alias for the official update field, and signer
responses do not return it.

On update, `null` or `''` clears `email`, `whatsapp_phone_number` (stored as
`null`) and `government_id`; `full_name` cannot be cleared. Changing the e-mail
or phone of a signer who has not verified yet issues new codes, and an open
embed frame then reports `session_expired`.

## Digital certificate and collect placement

`DigitalCertificate` requires the account feature, a CPF or CNPJ stored in the
signer's `government_id`, and exactly one certificate signer in that signing
step. Read the current cost estimate for verification and notification fees.
Notification methods are `Email`, `Whatsapp` or `Bypass`. It also requires
`method: virtual`: certificate completion completes a virtual item, while the
ordinary field-signing endpoint refuses certificate signers. The SDK rejects a
certificate/`collect` combination before assignment creation or cost
estimation with `ValidationError.errors.code` set to
`digital_certificate_requires_virtual_method`.

Both cost estimates apply the one-certificate-signer-per-step rule too, and
the API reads each signer's `step`, even on template estimates where the
schema omits it. Signers without a `step` share one step. The SDK forwards
`step` on assignment and template estimates, so send the creation steps when
estimating. Assignment estimates check the signing order locally, as creation
does.

Template role IDs do not reveal which entries are signers, editors or copy
receivers. The SDK validates each entry's channel and positive `step`, then
lets the API enforce role-aware signing order. The server derives the method:
a fieldless template supports `DigitalCertificate`, while placed signer fields
produce `collect` and return `400`. A template signer can identify an existing
signer by `id`, or use `email` to reuse or create one; `id` wins when both are
sent.

## Identity document and face verification

`IdDocumentFaceMatchBasic` requires the **ID Document + Face Match** feature and
a valid CPF in the signer's `government_id` (a CNPJ is not sufficient). It
accepts either notification channel. Use assignment or template cost estimation
for its current per-signer fee before creating the assignment.

`signerDocuments.self()` exposes `verification_method` before verification.
For this method, obtain explicit biometric consent and call
`startIdentityVerification(accessCode, { consent: true })`; preserve the entire
returned bearer URL, including its fragment, and keep it out of logs and
browser storage. `getIdentityVerification()` returns `can_start`, `status`,
`url`, `expires_at`, and `completed_at`. Only no session or an `Expired` session
allows another start. `expires_at` is the capture-link expiry, not a processing
or review deadline. `Declined` and `Abandoned` require a new document/assignment.

`InReview` permits signing but holds certification. Once everyone has signed,
the document is `pending_identity_review`. Account reviewers use
`assignments.getIdentityVerification()`, `downloadIdentityVerificationImage()`
and `reviewIdentityVerification()`. Evidence images are available only while
the review is open and must not be cached. Approval permits certification after
all reviews are approved; rejection cancels the document and notifies signers
and copy receivers. The optional nullable note (2000 characters maximum) is
recorded in activity and sent to the provider, but hidden from signers.

For a `collect` assignment, each field can include `display_settings`.
`left`, `top`, `width`, `height`, and `fontSize` are required; `fontFamily` and
`backgroundColor` are optional. Values use Assinafy's 150-DPI page-image pixels
from the upper-left corner and must stay within the page.

## Document responses and artifacts

`documents.rename()` can return a document without `pages` or `assignment`.
`IRenameDocumentResponse` therefore keeps those two properties optional while
retaining the other document fields.

`documents.details()` returns `decline_reason` only when the access token
belongs to the document creator. Do not infer the absence of a decline merely
because that field is missing for another authenticated user.

Owner downloads accept `original`, `certificated`, `certificate-page`, `pades`,
and `bundle`; a signer with an access code can download only `original` (the
certified copy is sent to them instead):

- `pades` exists only when the document had an ICP-Brasil certificate signer;
- `bundle` is a ZIP containing `original`, `certificated`, and
  `certificate-page`, plus `pades` when it exists; and
- a generated artifact can return `404` until processing or certification is
  complete.

Document and page download URLs in JSON responses are protected. Prefer the
typed download methods so credentials are applied and binary data is returned
as a `Buffer`. `thumbnail()` and `downloadPage()` accept `{ artifact:
'certificated' }` for the signed render (`404` until certified, `503` with
`Retry-After` while it is produced). `details()` accepts `expand:
['envelope_id', 'envelope']`; those keys never appear in lists or webhooks.

## Signer-side preconditions

The production signer `confirm-data` body contains `email`,
`whatsapp_phone_number` and `has_accepted_terms`: the signer sends the contact
their channel needs, saved only when they have none. It answers `data: []`, so
`confirmData()` resolves to `null`; older API versions read `full_name` and
`government_id` and return the signer, so the SDK still forwards those fields.
A certificate signer must confirm data and accept terms before
`getAssignment()`; either send `has_accepted_terms: true` with `confirmData()`
or call `acceptTerms()` first. The `has_accepted_terms` query on
`getAssignment()` is too late to open that gate for a certificate signer.

Signer reads return `ISigningDocument`. A code closes 30 minutes after its
signer is done (with every document of an envelope); reads then return only
`id`, `name`, `status`, `current_signer`, `certified_copy` and `envelope`, with
`is_signer_access_closed: true`, and every other signer route answers `410`.
An envelope code opens another of its documents with `getAssignment(code, {
documentId })`, and `expand: ['envelope']` names the envelope. On an open
code, `expand: ['require_scroll_to_end']` reads the scroll requirement.
If required, the page waits until the signer reaches the end before supplying
`{ scrolledToEnd: true }` to `sign` or `signMultiple`. The latter declaration
covers all listed documents.

A document sent with `require_signature_image: true` answers `400
SignatureMissing` until its signer uploads a signature image. The assignment
response does not return this setting, so keep what you sent.

`getAssignment()` uses `GET /sign`, but the API records the signer as having
viewed the assignment. The SDK therefore excludes this request from automatic
HTTP 429 replay.

A checkbox takes a boolean, a choice takes an exact label, and numeric items
accept numbers or text. Null or omission leaves an optional field empty.
`sign()` sends an array of `{ itemId, fieldId, pageId, value? }` for collect
assignments, or `[]` for a virtual assignment, whose entries the API ignores. A virtual signer must confirm their data
before signing and should use `signMultiple()`, which accepts only virtual
documents. Certificate signers cannot use `sign()`; they complete the
certificate-start and certificate-complete browser flow.

Signature image upload sends raw image bytes: PNG by default
(`Content-Type: image/png`), or JPEG with `contentType: 'image/jpeg'`.
The upload always replaces the stored image of that type; `reuse: true` marks
it reusable on later documents. Other media types remain a deprecated overload. The API answers `400` with
`SignatureImageInvalid` for a file that is not PNG or JPEG and
`SignatureImageBlank` for a blank image.

## Uploads and expiration reset

Document and template upload accept PDF, DOC, DOCX or ODT, at most 25 MB and
2,000 pages. The multipart body carries `file` and optional `team_id`. The filename keeps
the real extension, which the API uses to recognise the format.

Assignment expiration accepts an ISO-8601 date (ending at 23:59 UTC), a
date-time without an offset (UTC), an offset-aware date-time or Unix seconds. The
reset-expiration schema requires the `expires_at` key itself; send `null` to
remove the expiration. The SDK always sends that key. After a `503`, read the
document before trying again because the deadline may already have changed.

## Resend-cost responses

Both reminder estimates answer the compact `ResendCostEstimate`
(`IResendCostEstimate`): `total`, the `breakdown`, a nullable `credit_balance`
and `has_sufficient_credits`.

## Authenticated-user response variants

`GET /users/self` returns `{ user, accounts }`. The SDK also accepts a bare
`AuthUser` and returns the user as `IAuthenticatedUser` in both cases.
Use `workspaces.list()` to retrieve the accounts.
