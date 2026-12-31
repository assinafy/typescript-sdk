# Changelog

All notable changes to `@assinafy/sdk` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [4.9.0] - 2026-12-31

### Added

- `FieldValue` and `IRequestOrigin` types.
- Known keys for the `terms` of a contract amendment.
- Address location and browser on the `origin` of a webhook delivery.

### Changed

- An assignment item's `signer` is typed as nullable: it is `null` once the contact is
  deleted.
- Stored field placements are typed with numbers that can come back as text, on
  assignment items and template pages.
- `copy_receivers` on an assignment is typed as a list of contacts.
- The value of an assignment item is typed as `FieldValue`.
- Method documentation covers the 1,000-name tag limit, declined identity checks when
  resending, embed session refusals and rate limits, and field type changes.

### Fixed

- `signers.create()` throws the `400` when another field is invalid. It used to return
  the existing contact with that e-mail, hiding the error.
- A webhook event's `payload` can be an empty array, and the stored `payload` of a
  dispatch is a plain object, since its dates are text.
- Upload log entries carry only the file size.

## [4.8.0] - 2026-12-29

### Added

- Keep signers from learning about each other with `hide_signers`, and hide how many
  they are with `hide_signer_count`, on assignments, envelopes, scheduled sends,
  documents created from templates and their cost estimates.
- Name a placed field and choose whether it is required on one document with
  `field_name` and `field_required`.
- Pass `{ idempotencyKey }` when uploading documents and creating workspaces, signers,
  fields, tags and teams, so a repeated request returns the first result.
- Replace links already sent to a contact's old address with `cancel_previous_links`
  on `signers.update()`.
- Sort tags, include usage details in `documents.listTags()`, and include default
  document tags in `templates.list()`.
- Pass `embedded`, `hide_signers` and `hide_signer_count` to
  `documents.estimateCostFromTemplate()`.
- Send numbers and `true` as template editor values.

### Changed

- `documents.addTags()` and `replaceTags()` are documented to take tag names, which is
  how the API reads them. Missing tags are created. `detachTag()` still takes an ID.
- `documents.getPublic()` is typed as the name, page count and sender the API returns.
  Page counts there and in `sendToken()` are strings.
- `IWebhookDispatch.event` can be `null`.

### Fixed

- Accept `null` for `allow_handoff`, credit ceilings, template document names and
  messages, signer contacts, team visibility and contract `updated_at`.
- Estimate a `collect` assignment without field placements.
- Accept `null` colors when creating a workspace.
- A `429` with `FreePlanEmailLimitExceeded` is thrown at once, since no wait lifts it.
- Price assignments whose signing steps have gaps.
- `signers.create()` sends the request before looking for an existing contact, so an
  idempotency key always returns its own signer and an OAuth token with only
  `documents:write` can create one. When several contacts share the email, the `400`
  is thrown instead of picking one.
- `signers.findByEmail()` throws the `404` of an unknown workspace.
- `documents.waitUntilReady()` waits as long as a `429` asks.
- `uploadAndRequestSignatures()` accepts signers with different emails and one phone.
- A `collect` request needs a field for each listed signer, and envelope fields need
  `display_settings`, before it can be scheduled.
- `documents.cancel()` and expanded contract documents are typed without the pages and
  assignment the API leaves out.
- The order of a contract's dates is checked by the API, which knows whether the
  document is a contract or an amendment.
- `fields.validateMultiple()` accepts an empty list, `tags.update()` an empty color and
  signers a seven-digit international phone.

## [4.7.0] - 2026-12-24

### Added

- Require a drawn or uploaded signature image with `require_signature_image` on
  assignments, envelopes, scheduled sends and documents created from templates.
- Pass `{ idempotencyKey }` to `assignments.create()` so a repeated request returns
  the first assignment instead of sending and charging again.
- Filter a signer's documents by status and method, sort them and page through
  `signerDocuments.search()`. Workspace requests can also filter by `tags`, and
  `documents.search()` accepts `method` and `tags`.
- Choose who hears about undeliverable signer e-mails with `SignerEmailFailed`
  in notification preferences and workspace policies.

### Changed

- Require axios 1.23.0 or later, which stops leaving timeout listeners on pooled
  keep-alive sockets.

### Fixed

- Accept deadlines and send times without seconds, with offsets such as `-0300`,
  at `24:00`, and with fractional Unix seconds.
- Return from `documents.waitUntilReady()` while a document is being certificated.
- Read OAuth callbacks from a request path such as `/oauth/callback?code=...`, and
  keep tokens out of the error raised for an incomplete token response.
- Verify webhooks when the configured secret has surrounding whitespace.
- Refuse a contract update that carries only `updated_at` before sending it.

## [4.6.0] - 2026-12-22

### Added

- Request approval before signing with `approvers` on assignments and cost estimates.
  Verified reviewers can use `signerDocuments.getWorkflow()` and `approve()`.
- Allow one signer handoff with `allow_handoff` on assignments and envelopes,
  including scheduled sends. Use `signerDocuments.handoff()` to transfer pending documents.
- Preview and replace a pending signer with `assignments.previewReplacement()`
  and `assignments.replaceSigner()`, with an optional invitation cost ceiling.
- Subscribe to `document_approved`, `approval_rejected`, `signer_handoff` and `signer_replaced`.

### Fixed

- Reject missing array entries and nested list filters before sending a request.
- Use the same signer access code for field validation and transport selection.
- Send only supported webhook settings and keep explicit event selections on updates.
- Send the validated field values, credit ceilings and scheduled times even when
  the caller supplies them through property getters.

## [4.5.0] - 2026-12-18

### Added

- Manage document retention with `client.retention`. Owners can set the workspace
  period, keep individual documents and restore hidden documents before erasure.
- Request `awaiting_certification` in document searches, read `is_readable` on
  signer-code lists and check `erased_at` when verifying a document hash.
- Configure monthly Free plan notices with `PlanLimitNear` and `PlanLimitReached`.

### Fixed

- Statistics queries now reject array values for `month` before sending the request.

## [4.4.0] - 2026-12-17

### Added

- File templates under a team on upload or with `teams.moveTemplate()`.
  Future documents inherit the template's team.
- Set `require_scroll_to_end` on immediate or scheduled assignments. Read
  the requirement with `getAssignment()` and submit the signer's declaration
  with `sign()` or `signMultiple()`.
- Use `sign_as` for template roles, envelope signers and collect fields.
- Read and update the workspace's `require_mfa` policy for member logins.

### Fixed

- Assignment estimates keep contact IDs and embedded settings so a signer
  acting in two capacities is priced once. A single certificate signer can
  now occupy both capacities in one step.

## [4.3.0] - 2026-12-14

### Added

- Define single-choice fields with `choices` and a `menu` or `radio` layout.
  Signing accepts checkbox booleans, numeric values and empty optional items.
- Use `documents.delete(id, { unassigned_only: true })` to prevent deletion
  from cancelling an existing assignment.
- Request tag usage counts with `tags.list({ expand })` and check team
  availability through `signing_features.Teams`.

### Fixed

- Automatic retries skip GET requests when the URL cannot be parsed.
- An empty notification list now lets the API infer the channel.
- Template creation and expiration resets accept Unix seconds and clearing
  values. Envelope deadlines also accept fractional seconds.
- Envelope reads account for omitted `signing_urls` for read-only members.
  Check for the property before using a link.

## [4.2.0] - 2026-12-11

### Added

- `client.teams`: list, create, update and delete teams, add and remove
  members, move everything a team holds, file a document or envelope under a
  team (or none), and read or set how far a member's API key and OAuth grants
  reach.
- `documents.upload()` and `documents.createFromTemplate()` accept `team_id`;
  documents and envelopes carry `team_id`.
- `workspaces.getIdentity()` and `workspaces.updateIdentity()` read and save
  the person or company behind a workspace.
- `signerDocuments.setLanguage()` sets the signer's language (`pt-BR` or `en`)
  with their access code; signers and the current user expose `language`.
- Webhook event types `signature_request_delivered` and
  `signature_request_opened`; `signature_request_delivery_failed` also covers
  e-mail.
- OAuth scopes `teams:read` and `teams:write`.
- `workspaces.getUsage()` returns the plan `type` and its `features`.

### Changed

- Collect assignments may omit `signers` (the API takes them from the placed
  fields) and must place at least one field, each with `display_settings`;
  virtual assignments, scheduled assignments and cost estimates still require
  signers. A `signers`, `signer_ids` or `signerIds` value that is not an array
  is rejected.
- Assignment creation accepts `expires_at` as Unix seconds or `null`, and
  `max_total_credits: null`.
- The endpoint map and manuals cover the 162-operation public API.
- ESLint and the Node.js type definitions use their current compatible
  releases; the GitHub Actions setup-node pin is updated.

### Deprecated

- `ISignerIdentityReview.provider` is no longer returned by the API.

## [4.1.0] - 2026-12-08

### Added

- Assignment, envelope, scheduled-send, and high-level upload workflows accept
  `reminder: 'daily' | 'weekly' | null` for automatic e-mail reminders.
- `signerDocuments.stopReminders()` lets a signer stop automatic reminders with
  their access code.

### Changed

- The endpoint map and manuals cover the 148-operation public API.
- Axios, typescript-eslint, the Bun toolchain, and the minimatch override use
  their current compatible releases.

## [4.0.2] - 2026-12-02

### Changed

- The endpoint map and manuals now reflect the current 147-operation public
  OpenAPI document; app-only two-factor, social-login and API-key-management
  routes remain outside the SDK.

### Fixed

- `WebhookVerifier.verifySignature()` rejects webhook signing secrets that are
  not canonical base64 instead of decoding them permissively.

## [4.0.1] - 2026-12-01

### Breaking changes

- `client.auth` (`AuthenticationResource`) is removed: login, two-factor
  login, social login, password change and reset, and API key reading,
  creation and deletion belong to the Assinafy app. So are the two-factor
  methods of `client.users` (`getMfa()`, `startTotpEnrollment()`,
  `confirmTotpEnrollment()`, `regenerateRecoveryCodes()`, `deleteMfaMethod()`)
  and their types (`ILoginResponse`, `IApiKeyResponse`,
  `IMaskedApiKeyResponse`, `IMfaStatus`, `IMfaMethod`, `ITotpEnrollment`,
  `IMfaRecoveryCodes`, `IMfaReauth`, `IConfirmTotpPayload`). Authenticate with
  an API key, which the user creates in the app, or an OAuth access token from
  `client.oauth`.
- `documents.sendToken()` takes no `channel` argument and `SendTokenChannel` is
  removed: the API accepts only e-mail, which the SDK always sends.
- `webhooks.get()` returns `IWebhookSubscription` and never `null`: a workspace
  without an endpoint answers a blank subscription with `url: null`, and a
  `404` (an unknown workspace) is thrown as an `ApiError`.
- `IWebhookEndpoint.url` and `email` are `string | null`.
- The `metadata` option of `documents.upload()` and
  `uploadAndRequestSignatures()`, and signer `metadata` on `signers.create()`,
  `ICreateSignerPayload`, `ISigner` and `IUploadAndRequestSignaturesSigner`, are
  removed: the API never stored them.
- `signerDocuments.uploadSignature()` accepts only `contentType: 'image/png'` or
  `'image/jpeg'`; the free-form overload and `ILegacyUploadSignatureOptions` are
  removed (the API refuses any other image with `400 SignatureImageInvalid`).
- `IResendCostEstimate` is the compact `{ total, breakdown, credit_balance,
  has_sufficient_credits }` the API returns; `ILegacyResendCostEstimate` is
  removed.
- The aliases `ILegacyConfirmSignerDataPayload` (use
  `IConfirmSignerDataPayload`), `IPaginatedResponse` (use `PaginatedResult`)
  and the `IFieldValidationResult` base (use `IFieldValidationResponse` /
  `IFieldValidationMultipleResult`) are removed.
- `IScheduledSend.next_attempt_at` and `IOAuthAuthorizationCallback.issuer` are
  required, as the API always returns them.
- `signers.create()` recovers a concurrent duplicate only from the API's `400`
  (it never answers `409` for one).
- `workspaces.uploadLogo()` labels only PNG, JPEG and WebP files with their
  media type; the API detects the format from the bytes.
- Several `ValidationError` messages changed wording.
- Only a `POST` opts into `429` replay with an `Idempotency-Key`; a `PUT` or
  `PATCH` never is, and a
  `429` whose `Retry-After` exceeds the 30-second retry cap is thrown at once
  instead of retried early.
- `documents.createFromTemplate()` requires a non-blank `name` with each
  `email` signer entry, and `documents.setWatchers()` counts duplicate entries
  toward its limit of 10, as the API does.

### Added

- `documents.cancel()` (`PUT /v1/documents/{documentId}/cancel`) cancels a
  document out for signature and keeps it, its files and its history.
- Document and template uploads accept DOC, DOCX and ODT besides PDF, checked
  by extension and leading bytes; the file keeps its real extension.
- Webhook events `signature_reminder_sent`, `signature_request_delivery_failed`,
  `document_expiring` and `document_expired`.
- `IScheduledSend.next_attempt_at`, set while the free plan's daily signer
  e-mail limit postpones a pending send.
- `IAuthenticatedUser.is_mfa_enabled` and
  `IDocumentUploadResponse.verification_code` / `verification_url`.
- `tags.list()` forwards `page` and `per-page`.
- Envelope and scheduled-envelope document `expires_at` accepts Unix seconds.
- `webhooks.updateEndpoint()` accepts `name: null` to clear the label.
- JSDoc lists the refusal codes `FreePlanSignerLimit`, `FreePlanEmailLimit`,
  `FreeWorkspaceLimit`, `DocumentClosed`, `EmailVerificationRequired`,
  `WhatsappVerificationRequired`, `IdentityVerificationRequired`,
  `TermsNotAccepted`, `SignatureImageInvalid`, `SignatureImageBlank` and
  `InvalidEmail` on the methods that return them.

### Fixed

- Assignment copy receivers (`copy_receivers`, `uploadAndRequestSignatures()`'s
  `copyReceivers` and scheduled assignments) are sent as `copy_receiver_ids`,
  the field the API reads, so they are no longer dropped.
- A redirect hook passed to the SDK's transports gets only plain values and a
  copy of the headers, never a live routing object: only the path and ordinary
  headers carry over, and a change to the next hop's destination is refused. A
  per-request `beforeRedirect` (even `null`) or `sensitiveHeaders` can no longer
  remove the redirect guard or the stripping of `Authorization` and `X-Api-Key`;
  only axios's `http` adapter (resolved as axios resolves it) follows redirects
  automatically, so the `fetch` adapter or any other adapter gets
  `maxRedirects: 0`; and a request configured for axios's non-legacy
  interceptor ordering is refused, so the SDK's checks always run after caller
  interceptors.
- Credentialed requests refuse `socketPath`, `transport`, `lookup` and a `Host`
  or `:authority` header, which would send them to another socket behind the
  configured API origin.
- A file-path upload rechecks the 25 MB limit on the bytes actually read.
- `signerDocuments.sign()` accepts `[]` for a virtual assignment.
- WhatsApp numbers accept the Brazilian forms the API normalizes, such as
  `(48) 99999-0000`, besides E.164.
- `users.updateNotificationPreferences()` leaves unknown keys to the API, so
  keys the API adds later can be set.
- OAuth authorization requests refuse a `state` over 2048 or a `nonce` over 255
  characters before the authorization server would strand the user.
- Scheduled sends, watchers, signer capacities, notification history and
  envelope reminder estimates are documented as part of the published API.
- The build embeds only the package version for the `User-Agent`.

### Changed

- `@types/bun` 1.4.5, `@types/node` 22.20.7 and ESLint 10.16; the ESLint
  config uses `defineConfig`. ESLint's `cross-spawn` is pinned to 7.1.2.

## [3.1.0] - 2026-11-24

### Added

- Scheduled assignments and envelopes through `client.scheduledSends`, including
  listing, cancellation and immediate dispatch.
- Document watchers, signer capacities, notification delivery/open history and
  envelope reminder cost estimates.
- Typed PNG/JPEG signature-image upload options.

### Fixed

- Preserve and validate assignment `sign_as` on creation and cost estimation.
- Use current cost estimates for certificate pricing in integration guidance.
- Require Axios 1.21.1, including its updated redirect dependency minimum.
- Reject malformed webhook signature entries with extra comma-separated data.

### Changed

- GitHub builds and releases use Node.js 26 LTS, retaining Node.js 22/24 support.
- Keep local maintenance utilities outside version control; CI uses tracked
  contract and packed-consumer tests.

## [3.0.2] - 2026-11-12

### Fixed

- `contracts.set()` accepts `auto_renew: null`, as the API does: a contract
  resets auto-renewal to `false`, and a pending amendment drops it from its
  terms. `IDocumentContractInput.auto_renew` is `boolean | null`.
- `assignments.estimateCost()` and `documents.estimateCostFromTemplate()` send
  each signer's `step`, which the API reads to keep every `DigitalCertificate`
  signer alone in its step, so estimates with several certificate signers in
  their own steps succeed. Assignment estimates check the signing order as
  creation does. `IAssignmentCostSigner` and `ITemplateCostSigner` accept `step`.

## [3.0.1] - 2026-11-11

### Fixed

- `DigitalCertificate` and `IdDocumentFaceMatchBasic` signers accept the
  `Bypass` notification on assignment, template and envelope requests and cost
  estimates, as the API does.

## [3.0.0] - 2026-11-11

### Breaking changes

These follow what the API now accepts and returns; code that compiled against
2.x may need the change shown.

- `signerDocuments.download(signerId, documentId, artifactName, signerAccessCode)`
  requires the access code and accepts only `'original'`; the API refuses other
  artifacts and answers a request without a usable code with a redirect, which
  now throws `ApiError` (`302`). Pass the signer's code; send the certified copy
  with `resendCertifiedCopy()`.
- `signerDocuments.confirmData()` resolves to `ISigner | null` (`null` when the
  API returns no signer, as production does). Stop reading the signer from it.
- `signerDocuments.getAssignment()` and `getCurrent()` return `ISigningDocument`:
  document fields other than `id`, `name` and `status` are optional, because a
  closed access code returns only those plus `current_signer`,
  `certified_copy` and `envelope`. Check `is_signer_access_closed` first. Its
  `assignment` has no `signers`, `signing_urls`, `copy_receivers` or `summary`,
  which signer reads never return.
- `signerDocuments.acceptTerms()` returns `IAcceptTermsResult | null` instead of
  `void` (`null` from API versions that acknowledge without data).
- `ISigningUrl.url` is `string | null`: `null` for embedded and WhatsApp-only
  signers.
- `IWhatsAppNotification.sent_at` is an ISO-8601 string instead of a number.
- `IAccountTheme.logo` is `string | null`; `secondary_color` is `string`.
- `ICostEstimate.document_balance` and `credit_balance`, and the compact
  resend-cost `credit_balance`, are `number | null` (`null` when unlimited).
- `IAssignment.sender_email` is `string | null`.
- `IDocumentActivity.origin.ip` is `string | null` (`null` when the request
  carried no client address).
- `AssignmentVerificationMethod` and `AssignmentNotificationMethod` include
  `'Bypass'`, and `INotificationHistoryEntry.status` includes `'delivered'` and
  `'opened'`; exhaustive `switch` statements need the new cases.
- `ILegacyConfirmSignerDataPayload` is an alias of `IConfirmSignerDataPayload`,
  which now has `whatsapp_phone_number`.

### Added

- Envelopes through `client.envelopes`: send up to 20 documents to the same
  signers with one invitation per signer and one document charge; estimate the
  cost, rename or reorder, add and remove documents, remind a signer, cancel,
  delete, read the activity trail, and download an artifact zip.
- Embedded signing through `client.embed`: manage the origins allowed to frame
  the signing page and mint single-use sessions for signers created with
  `embedded: true`.
- `Bypass` verification and notification methods for accounts that have the
  feature, and `embedded` signers on assignments, template documents and
  envelopes. Embedded signers use `Email`, `Whatsapp` or `Bypass` verification.
- `max_total_credits` on assignment, template document and envelope creation,
  and `idempotencyKey` on template document and envelope creation.
- `workspaces.get(accountId, { expand: 'signing_features' })`, the workspace
  `limits`, `workspaces.getUsage()`, `getNotificationPolicy()` and
  `updateNotificationPolicy()`.
- `users.getPushPreferences()` and `updatePushPreferences()`.
- `webhooks.testEndpoint()`, overlapping secret rotation with
  `rotateEndpointSecret(endpointId, accountId?, { keep_previous: true })`,
  delivery `duration_ms`, and the `webhook_test` delivery event type.
- Signer-side `getTheme()`, `downloadLogo()`, `resendCertifiedCopy()`,
  `downloadCertifiedCopy()` and `resendCertifiedCopyFromLink()`;
  `getAssignment()` options for `expand: ['envelope']` and another envelope
  document; `getCurrent()` envelope expansion; `envelope_id` filters on signer
  document lists and searches.
- `documents.details()` / `get()` envelope expansion, `envelope_id` filters on
  document lists and searches, and signed renders with `thumbnail()` /
  `downloadPage()` `{ artifact: 'certificated' }`.
- `contracts.listRelated(documentId, accountId?, { expand: 'document' })`.
- `ApiError.code` and `ApiError.fieldErrors` expose the refusal code and the
  fields a `400` refused.
- `signers.update()` clears `email`, `whatsapp_phone_number` and
  `government_id` with `null` or an empty string.

### Changed

- `signerDocuments.confirmData()` sends `whatsapp_phone_number` as a regular
  field.
- Response types add `embedded` on signing URLs, typed notification failure
  codes, `certificated_at` on verification, and verification fields on
  document lists.
- The resend-cost estimate documents the compact `total` /
  `has_sufficient_credits` shape that production returns.

### Fixed

- Field validation with a signer access code no longer sends the workspace
  credentials with the code, and `signerDocuments.listAsWorkspace()` never
  forwards a signer access code passed through its list parameters.
- Signer artifact and certified-copy downloads throw `ApiError` (`302`) instead
  of returning the expired-link page as file bytes.
- Webhook signature verification rejects signature values that are not
  canonical base64.

## [2.11.0] - 2026-11-02

### Added

- Template document creation accepts either an existing signer `id` or an
  `email` that reuses or creates the signer, with optional `name` and E.164
  `whatsapp_phone_number`.
- Template creation and cost estimation support `DigitalCertificate` for
  templates without placed signer fields; templates that produce `collect`
  assignments remain rejected by the API.
- Webhook endpoint and delivery types expose hold state, attempt identity,
  attempt kind, and whether another retry will follow. Endpoint updates expose
  a newly generated signing secret when they turn signing on.

### Changed

- Assignment deadlines accept date-only values, date-times interpreted as UTC
  when no offset is present, and offset-aware date-times.
- New or changed webhook endpoint URLs require HTTPS. OAuth applications with
  `webhooks:write` can rotate a signing secret, while reading it remains
  API-key-only.
- Webhook delivery guidance covers the six-attempt retry policy, endpoint hold
  probes, oldest-first recovery, and seven-day history retention.

### Fixed

- Signer decline reasons count Unicode characters rather than UTF-16 code
  units, allowing the documented 2,000-character limit for astral characters.
- Development tooling resolves `minimatch` 11.0.3, which prevents unbounded
  glob-part amplification on attacker-controlled patterns.

## [2.10.0] - 2026-10-29

### Added

- `documents.listActivities(documentId, params?)` returns activity entries
  with pagination metadata from the response headers. Use it to read the full
  history; an unpaged response has no metadata.

### Fixed

- `documents.activities(documentId, params?)` accepts `page`, `per-page`
  (or `per_page`), and `sort`, allowing callers to fetch beyond the
  default 20 activity entries. Existing calls still return an array, and an
  unpaged activity log remains compatible.

## [2.9.1] - 2026-10-28

### Fixed

- Live smoke tests accept all 13 notification preference fields, including the
  four contract lifecycle notification settings.

## [2.9.0] - 2026-10-28

### Added

- Contract lifecycle management (CLM) through `client.contracts`: list tracked
  contracts, read terms and related instruments, create or update terms, renew
  a term, and terminate a contract. Request and response types include contract
  status, counterparties, dates, values, owners, metadata, external references,
  amendments, optimistic concurrency, filters, and pagination.
- Known webhook event types for contract updates, notices, expiration, renewal,
  termination, and signed amendments.

### Changed

- User notification preferences include the four contract lifecycle settings:
  `ContractRenewalNotice`, `ContractExpiring`, `ContractExpired`, and
  `ContractRenewed`.
- Document details expose `has_contract`, `verification_code`, and
  `verification_url`; assignment signing URLs use the exported `ISigningUrl`
  shape.
- The runtime dependency baseline is Axios 1.21.0.
- Development and CI use Bun 1.4.4.

### Fixed

- Updated `follow-redirects` to 1.16.2 so sensitive headers remain protected
  across redirects, including array-form and regular-expression edge cases.

## [2.8.1] - 2026-10-19

### Fixed

- Reject `DigitalCertificate` signers unless an assignment is explicitly
  `virtual`, before direct creation or cost estimation can invite or charge for
  an unusable `collect` assignment. Template creation and estimation reject
  certificate signers until the API enforces its server-derived method. All
  paths expose the stable
  `digital_certificate_requires_virtual_method` validation code.

## [2.8.0] - 2026-10-16

### Added

- Identity-document and face verification: `IdDocumentFaceMatchBasic` on
  assignment and template creation and cost estimation,
  `signerDocuments.getIdentityVerification()` and
  `startIdentityVerification()`, and account-side
  `assignments.getIdentityVerification()`,
  `downloadIdentityVerificationImage()` and `reviewIdentityVerification()`.
  Includes typed provider state, evidence, decisions, webhook events and the
  `pending_identity_review` document status.
- `webhooks.deleteEndpointByUrl()` deletes an endpoint using its exact
  registered URL. `listEndpoints()` accepts an optional second argument
  `{ url }` to filter by that URL.
- `webhooks.createEndpoint()` returns `IWebhookEndpointCreateResponse`,
  exposing the signing `secret` supplied at creation so OAuth applications can
  store it without calling the API-key-only secret endpoint.

### Fixed

- Reject dot-segment resource IDs before URL normalization can change the
  requested route, and prevent redirect hooks from changing the destination
  after credential checks.
- Reject invalid webhook timestamp tolerances instead of accepting stale
  signed deliveries with a non-finite replay window.
- Search every matching signer page for an exact email so idempotent creation
  reuses an existing signer beyond the first 50 substring matches.
- Let the API validate template signing order using its role definitions, so
  copy receivers and editors are not counted as certificate signing peers.
- Return processed documents waiting for identity review from
  `documents.waitUntilReady()`.
- Correct digital-certificate pricing to 0.5 credits plus notification in
  method references and integration examples, and fix optional-page access in
  TypeScript examples.

## [2.7.1] - 2026-10-12

### Added

- `signerDocuments.listAsWorkspace()` and `searchAsWorkspace()` list and
  search a signer's documents with the client's API key or OAuth token. They
  never send a signer access code.
- `ApiError.rateLimit` exposes the `X-Rate-Limit-Limit`,
  `X-Rate-Limit-Remaining`, `X-Rate-Limit-Reset` and `Retry-After` headers of
  the failed response (new exported type `IRateLimitInfo`).
- `IOAuthTokenResponse.issued_token_type` and `ITemplateListItem.resource`,
  as published in the API contract.

### Changed

- **`documents.sendToken()` follows the published contract**: it always sends
  `{ "channel": "email", "recipient": "…" }` and resolves with the response
  `data` (`{ document, channel, recipient }`, new type `ISendTokenResult`)
  instead of `void`. The legacy `{ email }` body and its automatic retry are
  gone. `SendTokenChannel` is now `'email'`; passing `'whatsapp'` or a
  non-email recipient is rejected with a `ValidationError` before any request,
  because the endpoint accepts only the email channel.
- `signerDocuments.decline()` and `declineMultiple()` reject a decline reason
  longer than 2000 characters, the documented limit.
- `WebhookVerifier.verifySignature()` reads `webhook-*` headers from a plain
  object regardless of letter case.

## [2.7.0] - 2026-10-10

### Changed

- The `documents.sendToken()` reference documents the published
  `{ recipient, channel }` body and its `email` channel. The two-argument form
  keeps sending `{ email }` and retries the documented shape when a deployment
  requires `recipient`/`channel`.
- `assignments.resetExpiration()` documents that the `expires_at` key is always
  sent and that `null` removes the expiration.
- `AssinafyClient.fromConfig()` resolves `max_retries` before `maxRetries`,
  like every other snake_case/camelCase option pair.
- The document lifecycle walkthrough in both READMEs starts at workspace
  selection and verifies the webhook signature before processing completion
  events and downloading artifacts.
- The READMEs document `MAX_UPLOAD_BYTES`, `buildAssignmentPayload()`,
  `DEFAULT_WEBHOOK_EVENTS`, `parseWwwAuthenticate()` and `ClientConfigInput`.

### Fixed

- `ApiError.fromResponse()` falls back to a non-empty message when the error
  body carries empty `message` and `error` strings.
- `serializeJsonRecord()` keeps its specific "must serialize to a JSON object"
  message instead of the generic serialization failure.
- JSDoc corrections: a `buildAssignmentPayload()` example that mixed stepped
  and unstepped signers, a duplicated request-body block in
  `auth.linkSocialLogin()`, the `mfa_token` note placement in `auth.login()`,
  the request-body placement in `oauth.revokeToken()`, `fs.promises.writeFile`
  in the binary-download examples, and the parameter list of the two-argument
  `documents.sendToken()` overload.

## [2.6.0] - 2026-10-07

### Added

- Multiple webhook endpoints: `webhooks.listEndpoints()`, `createEndpoint()`,
  `getEndpoint()`, `updateEndpoint()` and `deleteEndpoint()`. Accounts have one
  endpoint, or up to three on paid plans.
- Webhook signatures: `webhooks.getEndpointSecret()` and
  `rotateEndpointSecret()`, and `webhookVerifier.verifySignature()`, which
  verifies the Standard Webhooks `webhook-signature` header with a
  `webhook-timestamp` replay window. Accepts Node/Express header objects and
  Fetch `Headers`.
- `webhooks.listDispatches()` accepts an `endpoint_id` filter; dispatch records
  carry `endpoint_id`.
- Two-factor authentication: `auth.verifyMfa()` completes a login that returned
  an `mfa_token`, and `users.getMfa()`, `startTotpEnrollment()`,
  `confirmTotpEnrollment()`, `regenerateRecoveryCodes()` and
  `deleteMfaMethod()` manage authenticator apps and recovery codes.
- `signers.create()` accepts `government_id`, and signer responses type the
  returned `government_id`.

### Changed

- The subscription methods (`webhooks.register()`, `get()`, `inactivate()`)
  are documented as acting on the account's oldest endpoint.

### Deprecated

- `webhookVerifier.verify()`; use `verifySignature()`.

### Fixed

- Signer `government_id` is sent as given instead of being reduced to digits,
  so alphanumeric CNPJs keep their letters. The API normalizes the formatting.

## [2.5.2] - 2026-10-05

### Fixed

- OAuth callbacks reject repeated protocol parameters before exchanging a code.
- API errors preserve authentication challenges and decoded binary error bodies
  when a custom transport resolves a non-success response. OAuth errors retain
  the authentication challenge when converted to `OAuthError`.
- OAuth setup uses discovery and keeps client registration, issuer and API
  requests in the same environment.
- Resource reference documentation includes JSON request payloads alongside
  response examples; upload examples describe filename handling accurately.

### Security

- Update the development dependency override for `brace-expansion` to 5.0.12.

## [2.5.1] - 2026-09-28

### Fixed

- JSDoc reference corrections: missing response payloads and examples added to
  public methods (`OAuthError.upgrade()`, `parseWwwAuthenticate()`,
  `signerDocuments.search()`, `signerDocuments.confirmData()`,
  `signerDocuments.getAssignment()`, `users.updateNotificationPreferences()`),
  and stale `@throws` clauses corrected on `documents.details()` and
  `signerDocuments.getCurrent()`. No behavior changes.
- `README.en.md` reaches parity with the pt-BR README: the Environments
  section (base URL and explicit `issuer`/`authorizationEndpoint`
  configuration), the verification/notification channel table with per-signer
  costs, and the A1/A3 certificate-media note.
- The two browser URL helpers (`auth.getSocialLoginUrl()`,
  `auth.getSocialLoginCallbackUrl()`) are listed in the coverage ledger's
  compatibility extensions.
- OAuth callback examples use reserved example domains, and the CONTRIBUTING
  live-test examples point at a dedicated test workspace.

## [2.5.0] - 2026-09-25

### Added

- `IDocumentVerification.agreement_code`: the agreement code printed on the
  document certificate, returned by `documents.verify()` (`null` when the hash
  does not verify).

### Changed

- `oauth.exchangeCode()`, `oauth.refreshToken()` and `oauth.revokeToken()` send
  `application/x-www-form-urlencoded` bodies, the encoding RFC 6749 and RFC 7009
  define. The fields are unchanged.
- `oauth.readAuthorizationCallback()` always checks `iss`. When the stored
  request carries no `issuer`, the callback must come from
  `https://auth.assinafy.com.br`; pass the stored request for any other
  authorization server.

### Security

- `oauth.refreshToken()` rejects a successful response that carries no
  replacement `refresh_token` instead of returning it: the token that was sent
  has already been retired, so the connection must be re-established.
- Migration: callers of `oauth.readAuthorizationCallback()` that stored only
  `state` now get the production issuer check; callbacks without `iss` are
  refused. Store and pass the whole authorization request.

### Fixed

- The OAuth documentation describes the refresh-token lifetime correctly: a
  refresh token is valid for 30 days and every refresh returns a new one with a
  fresh 30 days, so a connection only expires after 30 days without a refresh.
- The README OAuth example revokes the most recently saved refresh token, and
  the docs say never to resend a refresh token after an ambiguous timeout.

## [2.4.2] - 2026-09-23

### Changed

- The manual live suite requires `--confirm-production` for `--all` on every configured host.
- Public examples use production URLs.

## [2.4.1] - 2026-09-23

### Added

- OAuth's `webhooks:write` scope is available in `OAuthScope` and documented for
  webhook subscription updates and inactivation.

## [2.4.0] - 2026-09-21

### Fixed

- **`assignments.estimateCost` now sends `signers` for `collect` too.** The
  published contract marks `signers` as required only for `virtual`, but the
  API rejects *any* estimate without it — `collect` requests came back as
  `400 Pelo menos um signatários precisa ser informado.` Pricing is per signer
  in both modes (`Whatsapp` costs 0.45 credits per signer,
  `DigitalCertificate` two), so a signer-less body could never be priced.

### Changed

- `IEstimateAssignmentCostPayload.signers` is now required. TypeScript callers
  that omitted it for `collect` will stop compiling; those calls were already
  failing at runtime, so no working code changes behaviour. Pass one descriptor
  per signer —
  `{}` prices the default Email channel:

  ```ts
  await client.assignments.estimateCost(documentId, {
    method: 'collect',
    signers: [{}, { verification_method: 'Whatsapp' }],
    entries,
  });
  ```

- `buildAssignmentEstimatePayload` throws `ValidationError` for an empty
  signer list in either mode, so JavaScript callers get a local error instead
  of an opaque upstream rejection. The message is now method-neutral:
  `At least one signer is required for a cost estimate`.

## [2.3.0] - 2026-09-20

### Added

- **OAuth 2.1 support — `client.oauth`.** Applications that act inside *other
  people's* workspaces can now run the whole authorization-code flow through
  the SDK instead of assembling it by hand:
  - `createAuthorizationUrl(options)` mints a fresh PKCE verifier (S256), a
    `state` and, for `openid`, a `nonce`, then builds the consent URL. It
    returns everything the callback and token exchange need, so nothing has to
    be re-derived later.
  - `readAuthorizationCallback(params, expected)` validates the redirect before
    anything on it is trusted: `state` in constant time, then `iss` (RFC 9207).
    A declined consent surfaces as an `OAuthError`, not a silent success. It
    accepts an Express `req.query`, a `URLSearchParams`, a `URL`, a full
    callback URL or a bare query string.
  - `exchangeCode(options)`, `refreshToken(options)` and `revokeToken(options)`
    call `POST /oauth/token` and `POST /oauth/revoke` on a credential-free
    transport, so an integrator's own `X-Api-Key` is never sent to a route that
    authenticates the application.
  - `getUserInfo(accessToken?)` reads the OpenID Connect claims.
  - `getProtectedResourceMetadata()` (RFC 9728, served at the API host root)
    and `getAuthorizationServerMetadata(issuer?)` (RFC 8414) discover the
    endpoints instead of hardcoding them, and the second one rejects a document
    whose `issuer` disagrees with where it was fetched from.
- **`OAuthError`** — the OAuth endpoints answer with a flat
  `{ error, error_description }` body rather than the `{ status, message, data }`
  envelope, so the RFC 6749 code is exposed as `error` and the explanation as
  `errorDescription`. It extends `ApiError`, so existing `catch` blocks keep
  matching.
- **`ApiError.challenge`** — the parsed `WWW-Authenticate` header, when the API
  sends one. On a `403` it names the scope the token is missing
  (`insufficient_scope`), which is the only way to tell "reconnect asking for
  more" apart from a permission an OAuth token can never hold. The parser is
  also exported as `parseWwwAuthenticate`.
- Both READMEs document the complete OAuth flow: registering the application,
  the scope catalogue, workspace binding, refresh-token rotation, revocation,
  and what each failure means.

### Changed

- **Signer verification and notification channels are now validated as a
  pair.** The API couples them — the verification code travels on the
  notification channel — so `Email` verification only allows `Email`
  notification, `Whatsapp` only `Whatsapp`, and `DigitalCertificate` either
  one. Exactly one notification method is allowed per signer. The SDK rejected
  unknown channel names but let an impossible pairing (and an empty or
  two-element `notification_methods`) through to a `400`. The rule now lives in
  `validateAssignmentSignerOptions()` and therefore applies to assignment
  creation, cost estimation and template-driven document creation alike; the
  duplicate one-method check in the template path was removed.
  - A payload the API would have rejected now fails locally with a
    `ValidationError` naming the pairing.
- `AssignmentVerificationMethod` and `AssignmentNotificationMethod` document
  the channel matrix, its costs and its prerequisites. ICP-Brasil **A1** and
  **A3** are recorded explicitly as certificate media — a file in software or a
  token/smartcard, chosen by the signer in the browser — both modelled by the
  single `DigitalCertificate` value, with no separate field to send.
- `docs/API_COVERAGE.md` maps the four new OAuth operations, bringing the
  ledger to 93 of 93.
- The Portuguese README is now the complete reference rather than a summary
  pointing at the English one: installation through the end-to-end signature
  flow, every resource, errors, environments and development.

## [2.2.0] - 2026-08-27

### Security

- **`baseUrl` now requires `https` for any remote host.** Every request on the
  authenticated transport carries the caller's `X-Api-Key` or bearer token, so
  a plaintext `http://` base URL put a long-lived credential on the wire in
  cleartext. `http` remains accepted when the host is loopback (`localhost`,
  the `127.0.0.0/8` block, or `::1`) so local mock servers and the packed
  consumer smoke test keep working; anything else is rejected with a
  `ValidationError` at construction time. `SECURITY.md` already required HTTPS
  endpoints — the client now enforces it rather than trusting configuration.
  - Callers pointing at a remote `http://` host must switch to `https://`.

### Fixed

- **`signers.findByEmail()` requested 100 rows per page and received 50.** The
  API clamps `per-page` to 50 and answers `200`, so the lookup scanned half the
  window its documentation claimed. It now pins the real maximum, and the
  method and `signers.list()` documentation state the clamp instead of naming
  100 as the API maximum. `documents.list()` carried the same incorrect claim.
- **Unstructured error bodies were reported as the generic "API request
  failed".** A gateway or proxy in front of the API answers with `text/plain`
  or HTML rather than the Assinafy JSON envelope. `ApiError.fromResponse()`
  only read `message`/`error` off an object, so exactly the failures with no
  structured body to explain them lost their only explanation. A non-JSON body
  is now used as the message, with whitespace collapsed and the text capped at
  500 characters; the untouched body remains on `ApiError.responseData`.

### Added

- **`MAX_LIST_PAGE_SIZE`** — the largest page any list endpoint returns (50).
  Exported so callers can size pagination loops against the value the server
  actually honours rather than the one they request.

### Changed

- The email and E.164 phone-number patterns had five and two copies across the
  resource files. They are now `isEmail()`, `assertEmail()`, and
  `isE164PhoneNumber()` in `src/utils.ts`, so the accepted shape of a contact
  value is defined in one place. Validation behaviour and error messages are
  unchanged.
- `decodeBinaryErrorBody()` returns a non-JSON binary body as a string instead
  of wrapping it in `{ message }`, so both unstructured-body paths converge on
  the single rule in `ApiError.fromResponse()`.
- CI reads the Bun version from `package.json`'s `packageManager` field
  instead of repeating the literal, so every CI workflow moves together when
  that field is bumped.
- README gained a contents map linking the setup, end-to-end workflow, and
  per-resource sections; list examples use the `per-page` spelling the API
  reads and document the page-size clamp.

## [2.1.2] - 2026-08-26

### Added

- `SDK_USER_AGENT` — every transport, including public and signer-access-code
  requests, now identifies itself as `Assinafy-Typescript-SDK/v<VERSION>`.
- `scripts/node-consumer-smoke.mjs`, exercised by CI and the release workflow:
  it installs the packed tarball into an isolated consumer and drives the real
  Node HTTP, auth, and multipart paths through both CJS and ESM entrypoints.
- A manual integration workflow with `read-only` and
  `disposable-full` modes, gated on a protected environment.

### Security

- Requests on the authenticated transport are pinned to the configured API
  origin. A cross-origin URL is rejected before dispatch, and `Authorization`
  and `X-Api-Key` are marked redirect-sensitive so the redirect stack strips
  them.
- Cross-origin redirects are blocked unless they are a `GET`/`HEAD` to an
  `https` target whose source URL carries no sensitive query parameter.
- Public, login, and signer-access-code flows run on a transport whose
  credential headers are removed at construction, so a configured API key
  cannot reach a public endpoint.
- `AxiosError` is no longer attached as an SDK error `cause`. It retains the
  full request config, including credentials and body, which error reporters
  commonly serialize. Transport failures now carry a sanitized cause with
  credential-shaped values redacted from the message.
- Caller-supplied loggers receive an allowlist of numeric operational counters
  only. Logger exceptions and rejected promises are swallowed so telemetry
  cannot change request semantics.

### Fixed

- `AssinafyClient.create()` no longer let its options bag override the
  `apiKey`/`accountId` passed positionally, and it rejects missing or malformed
  credentials instead of constructing an unusable client.
- Constructor options are validated up front: a non-object bag, a blank
  credential, or an invalid `timeout`/`maxRetries` throws `ValidationError`.
- `uploadAndRequestSignatures()` validates every signer before uploading, so an
  invalid later signer no longer leaves an orphaned document behind, and it no
  longer waits for `metadata_ready` before creating a virtual assignment.
- HTTP 429 replay is limited to `GET`, `HEAD`, `OPTIONS`, and `DELETE`, with
  `GET /sign` excluded because that read records a signer view.

## [2.1.1] - 2026-08-06

Maintenance only. The published `dist/` is byte-identical to 2.1.0; no runtime,
type, or API surface changed.

### Changed

- Dependabot no longer proposes `typescript` 7.x. TypeScript 7 is the native
  rewrite: the `typescript` entrypoint exports only `{version,
  versionMajorMinor}` and the compiler API moved to `typescript/unstable/*`
  with a different shape. That breaks `tsup --dts` (bundled `rollup-plugin-dts`
  reads `ts.sys.useCaseSensitiveFileNames` at module load) and falls outside
  `typescript-eslint`'s `>=4.8.4 <6.1.0` peer range. The ignore is documented
  in `.github/dependabot.yml` and should be removed once both support TS 7.

## [2.1.0] - 2026-08-06

### Added

- Full typed coverage of the current official OpenAPI contract: **89/89
  operations across 68 paths**, including account theme/logo/statistics, OAuth
  URL helpers/linking, authenticated-user profile/statistics, and all signer
  response/acknowledgement shapes.
- A complete endpoint ledger (`docs/API_COVERAGE.md`),
  compatibility record, and a scheduled OpenAPI operation-drift gate.
- Strict test-source typechecking and enforced Bun coverage floors. The suite
  now executes every public HTTP wrapper and covers the production source at
  more than 95% of functions and 98% of lines.
- SHA-pinned CI workflows. Release tags now build one immutable tarball,
  verify its checksum, and publish that same file to npm (OIDC trusted
  publishing) and GitHub Packages.

### Fixed

- Public/login/signer-code requests now use a credential-free transport, so
  account API keys and Bearer tokens cannot leak onto public routes.
- The high-level upload workflow validates every signer before uploading and
  always waits for document metadata before creating an assignment; opting out
  only skips the final presentation re-fetch.
- `sendToken(documentId, email)` now sends the official `{ email }` request and
  uses the legacy `{ recipient, channel }` form only explicitly or after a
  narrowly matched compatibility error.
- Empty success acknowledgements resolve to `void`, malformed list envelopes
  throw instead of silently becoming `[]`, and API response types were aligned
  with nullable/variant wire shapes.
- Automatic `429` replay is now limited to idempotent HTTP methods. `POST` and
  `PATCH` require an explicit non-empty `Idempotency-Key`.
- Configuration, upload files/PDF content, dynamic paths, polling values,
  signer updates, webhook inputs/events, and pagination metadata receive strict
  validation; diagnostic logging and network-error causes no longer expose
  request credentials or user payloads.
- Restored the official name-only signer request and account
  `notification_sender_type` field. Both are now represented exactly as the
  OpenAPI defines them.
- Restored the official public, code-free signer artifact download while
  retaining an optional access-code argument for legacy deployments, and made
  owner-only assignment-signer fields optional in signer-context responses.

### Security

- Updated the dependency graph and overrides to **zero known advisories**.
- Removed arbitrary-ref/manual publishing, pinned current actions to immutable
  commit SHAs, set least-privilege permissions/timeouts, and removed the
  long-lived npm publish token in favor of OIDC.
- Clarified that webhook HMAC verification is an opt-in utility: the current
  Assinafy OpenAPI document does not specify a signing header or algorithm.

### Additional fixes (completed 2026-07-19)

#### Fixed

- **`signerDocuments.acceptTerms()` and `signerDocuments.verifyEmail()` were
  unauthenticated.** Both sent the `signer-access-code` in the JSON request body,
  but the API's `signerAccessCode` security scheme is a **query** parameter — so
  every call was rejected with `401`. They now pass the code as
  `?signer-access-code=…` (matching every other signer-side method), and
  `verifyEmail` sends only `verification-code` in the body.
- **`uploadAndRequestSignatures()` returned a stale document.** With
  `waitForReady` enabled (the default) it still returned the pre-processing
  upload snapshot (`status: 'uploaded'`, empty `pages`, no `assignment`). It now
  returns the document re-fetched after the assignment is created, so `status`,
  `pages`, and the embedded `assignment` are current.
- **README workspace example used an invalid colour.** `primary_color:
  '#ff0066'` is rejected by the account endpoints, which require exactly 6 hex
  characters with **no** leading `#`. Fixed the example and
  documented the format on the payload types.

#### Added

- **`workspaces.delete(accountId, { force: true })`** — send the documented
  `force` flag (in the request body) to override deletion restrictions.
- **`signerDocuments.uploadSignature(..., { reuse: true })`** — expose the API's
  `reuse` query flag to persist a signature for reuse on future documents.
- **`confirmData()` now accepts the documented `full_name` and `government_id`**
  fields (additive; `undefined` values are stripped).
- **`IDocumentUploadResponse.signing_url`** — the upload endpoint always returns
  it (previously missing from the type).
- **`IAssignmentEntry`** — a typed shape for `collect`-method assignment
  `entries` (was `unknown[]`).
- Request/response payload examples on **every** public method, and expanded
  unit-test coverage across all resources.

#### Changed

- **`IDocumentUploadResponse.declined_by`** is now typed `ISigner | null` (was
  `string | null`), matching the sibling document response types and the API.
- Workspace `events` on webhook registration and `socialLogin.provider` now use
  the open-enum (`… | AnyString`) convention, keeping literal autocomplete while
  accepting server-controlled strings.
- **Tooling / CI:** GitHub Actions are pinned to commit SHAs (with a
  `dependabot.yml` to keep them and npm deps current); the release workflow pins
  an exact Bun version for reproducible, provenance-signed publishes; `scripts/`
  is now linted and typechecked; the redundant `.npmignore` and the stale,
  CI-unused `package-lock.json` were removed (the repo is Bun-first).

#### Compatibility notes

- The SDK exposes the official `notification_sender_type` account field on
  both creation and update.
- The live list API clamps `per-page` to **50**. `sendToken` uses the current
  official `{ email }` body first and retains the older `{ recipient, channel }`
  form as an explicit, narrowly scoped compatibility path.

## [2.0.0] - 2026-07-15

### Removed (breaking)

- **`webhooks.delete()`** — `DELETE /accounts/{id}/webhooks/subscriptions`
  returns `404`; the endpoint does not exist. Use **`webhooks.inactivate()`**
  (`PUT /accounts/{id}/webhooks/inactivate`) to stop deliveries; the
  subscription is retained and re-enabled by calling `webhooks.register()` again
  with `is_active: true`. The method never functioned, so no working runtime
  behaviour changes.

### Fixed

- **`per_page` was silently ignored on every list call.** The API reads only
  `per-page`; `per_page` is accepted and discarded, so the response fell back to
  20 items. Every list
  method's documentation advertised `per_page`, so paging appeared to work while
  quietly returning the wrong page size. Both spellings are now honoured —
  `per_page` is normalised to `per-page`, and an explicit `per-page` wins.
  - `signers.findByEmail` asked for `per_page: 100` and therefore received 20.
    It now requests the API's **maximum page size of 50** (larger values are
    silently clamped to 50 by the server).
- **Failed artifact downloads reported "API request failed".** Downloads are
  issued with `responseType: 'arraybuffer'`, which axios also applies to error
  responses, so JSON error bodies arrived as a Buffer and the real message was
  discarded. `download`, `thumbnail`, `downloadPage`, `templates.downloadPage`
  and the signer-side downloads now surface what the server actually said (e.g.
  "Artefato não está disponível." when requesting `certificated` before signing).
- **`signers.create` could not recover from a duplicate-email race.** It caught
  `409`, but this API answers a duplicate email with **400**, so the recovery
  path never ran. It now handles both and still rethrows unrelated 4xx.
- **`waitUntilReady` reported auth and not-found failures as a timeout.** The
  poll loop swallowed every `ApiError`, so an invalid API key, a wrong account,
  or a deleted document burned the full `maxWaitMs` and then threw
  `ValidationError('Timeout waiting for document to be ready')`. Because
  `uploadAndRequestSignatures` awaits it by default, a bad key hung the SDK's
  flagship helper for 30 s and then misreported the cause. A 4xx now surfaces
  immediately; 5xx and 429 still retry as before.
- **`toSdkError` dropped `cause` when a non-`Error` value was thrown.** The
  cause was passed into the `context` parameter instead of `options`, so
  `error.cause` was `undefined` exactly where the original throw was least
  identifiable. It now populates `cause` and leaves `context` empty.
- **`templates.create(source, { name })` silently ignored `name`.** The API
  derives a template's display name from the filename of the uploaded `file`
  part, not from a `name` field, so every template was named after the uploaded
  file regardless of the option. `name` is now applied.
  - `.pdf` is appended when absent: `'NDA template'` → `'NDA template.pdf'`.
  - Accents are transliterated by the API: `'Contrato de Serviço'` is stored as
    `'Contrato de Servico.pdf'`.
  - Callers who passed `name` and relied on the previous filename-derived result
    will now get the name they asked for.

### Added

- **`documents.upload(source, { name })`** — uploaded documents could not
  previously be named. Same semantics as `templates.create`.
- **`documents.search(params, accountId?)`** — `GET /accounts/{id}/documents/search`.
  A lighter-weight `list`: same item shape, without the expanded
  `assignment`/`pages`. Supports `search`, `status`, `page`, `per-page`.
- **`documents.rename(documentId, name)`** — `PATCH /documents/{id}`. Returns
  `400` while the document is still in `metadata_processing`, so await
  `waitUntilReady()` first on a fresh upload; passing `name` to `upload()`
  avoids both the round-trip and the wait.
- **`assignments.list(params, accountId?)`** — `GET /assignments`, paginated via
  `page` / `per-page`.
- **`signerDocuments.search(signerId, accessCode, search?)`** —
  `GET /signers/{id}/documents/search`, the signer-side counterpart of
  `documents.search`.
- **`IPage`** — a real type for document/template `pages[]`:
  `{ id, number, height, width, download_url?, fields? }`.
- **`MAX_UPLOAD_BYTES`** is now exported, so callers can check a file against the
  API's 25 MB limit before uploading.
- **`AnyString`** — used to keep editor autocomplete on fields like
  `AssignmentVerificationMethod` and `SendTokenChannel`. `'Email' | 'Whatsapp' |
  string` collapses to plain `string` and loses the suggestions; these now read
  `'Email' | 'Whatsapp' | AnyString`. Any string is still accepted, so values the
  API adds later keep type-checking.

### Changed (breaking)

- **Node.js 22+ is now required** (`engines: >=22`, was `>=20`). Node 20 reached
  end-of-life in April 2026. The SDK is tested on Node 22 and 24 against the
  built CJS and ESM artifacts.
- **`exports` now declares per-condition `types`**, so ESM consumers resolve
  `dist/index.d.mts` instead of the CJS-flavoured `dist/index.d.ts`.

### Internal

- Compiled against ES2022 with `noUncheckedIndexedAccess`, `isolatedModules` and
  `verbatimModuleSyntax` enabled (each produced zero errors). ES2022 also lets
  the error classes pass `cause` through the native `Error` constructor instead
  of assigning it behind a cast.
- `src` is now typechecked against `@types/node` rather than `bun-types`. The
  package ships to Node but was type-checked against Bun's globals, so a
  Bun-only API would have compiled cleanly and failed at runtime for consumers.
- `documents.upload` and `templates.create` were byte-for-byte the same
  load → validate → build-form → POST → assert-id sequence over different paths;
  both now share `BaseResource.uploadPdf`.

### Heads-up for upgraders (type-level — no runtime break)

- **`ITemplateDetailsResponse.pages` and `IDocumentDetailsResponse.pages` are
  now `IPage[]`** (were `unknown[]`). This fixes the documented
  `template.pages![0].id` pattern, which previously failed to compile with
  `TS2571: Object is of type 'unknown'`. Code that cast `pages` to a local shape
  can drop the cast.
- **`IWebhookDispatch.created_at` / `updated_at` are now `string`** (were
  `number`). The API sends ISO-8601 (`'2026-07-15T20:04:36Z'`), so arithmetic on
  these was always operating on a string.
- **`ITemplateListItem` gained `pages` and lost `resource` / `account_id`.** The
  list endpoint does return `pages` — so `template.pages` no longer fails to
  compile — and never returned the other two. `ITemplateDetailsResponse.account_id`
  was likewise a phantom and is gone.
- **`documents.rename` now returns `IRenameDocumentResponse`**
  (`Omit<IDocumentDetailsResponse, 'pages' | 'assignment'>`). The endpoint does
  not return either field, so the old type promised a required `pages` array
  that was `undefined` at runtime.
- **`ICreateAssignmentPayload.copy_receivers` is documented as unreliable.** On
  some plans the API accepts it and persists nothing — `[]` from
  `create`, `list` and `details().assignment`, for both emails and signer IDs.
  Kept (it may be plan-gated) but do not assume a CC was delivered.

## [1.5.0] - 2026-06-05

Adds template management, aligns types with response payloads, and updates the toolchain.

### Removed

- **`assignments.cancel`** — it called
  `POST /accounts/{id}/signature-requests/{id}/cancel`, which is undocumented and
  returns `404` on the live API. There is no workspace-side cancel
  endpoint — cancel by deleting the document (`documents.delete`, when its status
  is deletable) or via the signer-side decline
  (`signerDocuments.decline(documentId, assignmentId, accessCode, reason)`).
  The method never functioned, so no working runtime behaviour changes.

### Heads-up for upgraders (type-level / advisory — no runtime break)

- **`IAssignment.signing_urls` is now `Array<{ signer_id, url }>`** (was
  `Record<string, string>`) — matching the live/doc payload. TypeScript code that
  indexed it as a map (`signing_urls[signerId]`) should switch to finding the
  entry by `signer_id`.
- **`IWebhookSubscription` no longer declares `id` / `created_at`** — the API
  returns `{ events, is_active, url, email, updated_at }` (one subscription per
  workspace, keyed by URL).
- **Recommended Node is now 20+** (`engines` updated; Node 18 is end-of-life).
  Advisory only — `engines` does not block installs on older runtimes.

### Added

- **`TemplateResource.create`** — `POST /accounts/{id}/templates` (multipart PDF
  upload). Returns the template object (status `Uploaded` → `Ready`).
- **`TemplateResource.update`** — `PUT /accounts/{id}/templates/{id}` (`name`,
  `message`).
- **`TemplateResource.delete`** — `DELETE /accounts/{id}/templates/{id}`.
- **Automatic 429 retry.** The client retries rate-limited requests up to
  `maxRetries` times (default `2`), honoring `Retry-After` /
  `X-Rate-Limit-Reset`. Configure via the new `maxRetries` client option; set
  `0` to disable.
- Exported `DEFAULT_WEBHOOK_EVENTS` (the default `webhooks.register` event set).
- New types: `ICostEstimate`, `IResendCostEstimate`, `IAssignmentSigner`,
  `IAssignmentItem`, `IUpdateTemplatePayload`.

### Changed

- `assignments.estimateCost` / `documents.estimateCostFromTemplate` now return
  the typed `ICostEstimate`; `assignments.estimateResendCost` returns
  `IResendCostEstimate` (was `Record<string, unknown>`).
- `IAssignment.items` / `.signers` are now fully typed (`IAssignmentItem[]` /
  `IAssignmentSigner[]`); `IDocumentListItem` exposes the `artifacts`,
  `signing_url`, `pages`, `assignment`, `decline_reason`, `declined_by` fields
  the API actually returns; `IDocumentUploadResponse.assignment` is optional;
  `IWorkspaceResponse` colors are nullable; `IDocumentDetailsResponse` gains
  `template_id`.
- Multipart upload helpers (`loadSource` / `validateUpload` / `buildUploadForm`)
  were extracted into `src/resources/upload.ts` and shared by document and
  template uploads (DRY).
- `scripts/live-smoke.ts` honors `ASSINAFY_BASE_URL` (so it can target a
  configured API URL) and now exercises the template lifecycle in `--upload` mode.

### Tooling

- ESLint upgraded to v9 (flat config, `eslint.config.mjs`) with
  `typescript-eslint` v8.
- CI/release workflows hardened: least-privilege `permissions`, `concurrency`
  cancellation, `oven-sh/setup-bun@v2`, `--frozen-lockfile` installs, Node 22
  for publishing, and npm provenance (`--provenance` + `id-token: write`).
- esbuild pinned via `overrides` to keep the bun + npm lockfiles reproducible.


## [1.4.0] - 2026-05-27

Adds tags and fixes signer creation and response types.

### Added

- **`TagResource`** (new — `client.tags`): `list` (with `search`), `create`,
  `update` (rename / recolor, `color: null` clears), and `delete`
  (`{ force: true }` detaches everywhere first). Covers
  `GET/POST/PUT/DELETE /accounts/{id}/tags`.
- **`DocumentResource` tag methods**: `listTags`, `replaceTags`, `addTags`,
  `detachTag` — the `GET/PUT/POST /accounts/{id}/documents/{id}/tags` and
  `DELETE /accounts/{id}/documents/{id}/tags/{tag_id}` endpoints.
- **Sequential signing**: `step` is now accepted on assignment signer objects
  (`assignments.create` / `estimateCost`) and on template signers
  (`documents.createFromTemplate`).
- `documents.createFromTemplate` options now accept `tags` (tag names attached
  to the created document).
- New types: `ITag`, `IInlineTag`, `ICreateTagPayload`, `IUpdateTagPayload`, and
  `IDocumentListParams` (typed `status` / `method` / `tags` filters).

### Changed

- **Signer `email` is now optional.** The API accepts WhatsApp-only signers, so
  `signers.create` requires *at least one* of `email` / `whatsapp_phone_number`
  (or the `phone` alias). The idempotent-by-email reuse only runs when an email
  is supplied; WhatsApp-only signers are always created fresh. `ISigner.email`
  is now `string | null`.
- `assignments.resetExpiration` accepts `string | null` — passing `null` clears
  the expiration (previously the value was silently dropped).
- Document/template types now expose the `tags` (and template
  `default_document_tags`) arrays returned by the API; `IDocumentActivity.origin`
  is typed as the `{ ip, user-agent }` object the API actually returns, with the
  event `payload` snapshot added.


## [1.3.0] - 2026-05-12

### Added

- **`AuthenticationResource`** (new — `client.auth`): `login`, `socialLogin`,
  `createApiKey`, `getApiKey`, `deleteApiKey`, `changePassword`,
  `requestPasswordReset`, `resetPassword`.
- **`FieldsResource`** (new — `client.fields`): full CRUD for field definitions,
  plus `validate`, `validateMultiple`, and `listTypes`.
- **`SignerDocumentsResource`** (new — `client.signerDocuments`) for signer-side
  flows authenticated by `signer-access-code`: `self`, `acceptTerms`,
  `verifyEmail`, `confirmData`, `getCurrent`, `list`, `download`, `signMultiple`,
  `declineMultiple`, `uploadSignature`, `downloadSignature`, `getAssignment`,
  `sign`, `decline`.
- **`DocumentResource`**: `statuses`, `getPublic`, `sendToken` (the
  `/documents/statuses`, `/public/documents/{id}`, and `/public/documents/{id}/send-token`
  endpoints).
- **`AssignmentResource`**: `listWhatsAppNotifications`
  (`GET /documents/{id}/assignments/{id}/whatsapp-notifications`).
- **`TemplateResource`**: `downloadPage`
  (`GET /accounts/{id}/templates/{id}/pages/{page_id}/download`).
- New types: `IDocumentStatusInfo`, `IPublicDocumentInfo`, `SendTokenChannel`,
  `ILoginResponse`, `IApiKeyResponse`, `IMaskedApiKeyResponse`,
  `IFieldDefinition`, `ICreateFieldPayload`, `IUpdateFieldPayload`,
  `IFieldType`, `IFieldValidationResult`, `IFieldValidateMultipleEntry`,
  `IWhatsAppNotification`, `ISignFieldEntry`. Added `has_signature`,
  `has_initial`, and `resource` fields to `ISigner`.
- `ClientConfigInput` and `buildAssignmentPayload` are now re-exported from
  the package entry point for advanced use cases.
- Live smoke-test script (`scripts/live-smoke.ts`) covering every read-only
  endpoint plus optional `--write` and `--upload` modes.


## [1.2.0] - 2026-05-06

Adds the Template resource and missing Document operations, and expands the
signer fields with `cpf` and `whatsapp_phone_number`.

### Added

- **`TemplateResource`** (new class exposed as `client.templates`):
  - `list(params?, accountId?)` — `GET /accounts/{accountId}/templates`
  - `get(templateId, accountId?)` — `GET /accounts/{accountId}/templates/{templateId}`
- **`DocumentResource`**:
  - `createFromTemplate(templateId, signers, options?, accountId?)` — `POST /accounts/{accountId}/templates/{templateId}/documents`
  - `estimateCostFromTemplate(templateId, signers, accountId?)` — `POST /accounts/{accountId}/templates/{templateId}/documents/estimate-cost`
  - `verify(hash)` — `GET /documents/{hash}/verify`
- **`cpf` field** in `ICreateSignerPayload`, `IUpdateSignerPayload`, `ISigner`, and `IUploadAndRequestSignaturesSigner`. The `normaliseSignerPayload` helper strips non-digit characters before sending.
- New types: `ITemplateListItem`, `ITemplateListResponse`, `ITemplateDetailsResponse`, `ITemplateRole`, `ITemplateSigner`, `ICreateDocumentFromTemplateOptions`.
- `TemplateResource` exported from `index.ts`.

## [1.1.1] - 2026-04-28

### Changed

- Renamed package to `@assinafy/sdk` and configured dual-publish to npmjs.com and GitHub Packages.

## [1.1.0] - 2026-04-25

### Added

- `AssignmentResource.estimateCost`, `resendNotification`, `estimateResendCost`, `resetExpiration`, `cancel`.
- `DocumentResource.thumbnail`, `downloadPage`, `activities`, `isFullySigned`, `getSigningProgress`, `waitUntilReady`.
- `WorkspaceResource.update`, `delete`.
- `WebhookResource.inactivate`, `listEventTypes`, `listDispatches`, `retryDispatch`.
- High-level `uploadAndRequestSignatures` helper on `AssinafyClient`.
- `PaginatedResult<T>` with parsed `X-Pagination-*` header meta.

[Unreleased]: https://github.com/assinafy/typescript-sdk/compare/v4.7.0...HEAD
[4.7.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v4.7.0
[4.6.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v4.6.0
[4.5.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v4.5.0
[4.4.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v4.4.0
[4.3.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v4.3.0
[4.2.0]: https://github.com/assinafy/typescript-sdk/compare/v4.1.0...v4.2.0
[4.1.0]: https://github.com/assinafy/typescript-sdk/compare/v4.0.2...v4.1.0
[4.0.2]: https://github.com/assinafy/typescript-sdk/compare/v4.0.1...v4.0.2
[4.0.1]: https://github.com/assinafy/typescript-sdk/releases/tag/v4.0.1
[3.1.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v3.1.0
[3.0.2]: https://github.com/assinafy/typescript-sdk/compare/v3.0.1...v3.0.2
[3.0.1]: https://github.com/assinafy/typescript-sdk/compare/v3.0.0...v3.0.1
[3.0.0]: https://github.com/assinafy/typescript-sdk/compare/v2.11.0...v3.0.0
[2.11.0]: https://github.com/assinafy/typescript-sdk/compare/v2.10.0...v2.11.0
[2.10.0]: https://github.com/assinafy/typescript-sdk/compare/v2.9.1...v2.10.0
[2.9.1]: https://github.com/assinafy/typescript-sdk/compare/v2.9.0...v2.9.1
[2.9.0]: https://github.com/assinafy/typescript-sdk/compare/v2.8.1...v2.9.0
[2.8.1]: https://github.com/assinafy/typescript-sdk/compare/v2.8.0...v2.8.1
[2.8.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v2.8.0
[2.7.1]: https://github.com/assinafy/typescript-sdk/compare/v2.7.0...v2.7.1
[2.7.0]: https://github.com/assinafy/typescript-sdk/compare/v2.6.0...v2.7.0
[2.6.0]: https://github.com/assinafy/typescript-sdk/compare/v2.5.2...v2.6.0
[2.5.2]: https://github.com/assinafy/typescript-sdk/compare/v2.5.1...v2.5.2
[2.5.1]: https://github.com/assinafy/typescript-sdk/compare/v2.5.0...v2.5.1
[2.5.0]: https://github.com/assinafy/typescript-sdk/compare/v2.4.2...v2.5.0
[2.4.2]: https://github.com/assinafy/typescript-sdk/compare/v2.4.1...v2.4.2
[2.4.1]: https://github.com/assinafy/typescript-sdk/compare/v2.4.0...v2.4.1
[2.4.0]: https://github.com/assinafy/typescript-sdk/compare/v2.3.0...v2.4.0
[2.3.0]: https://github.com/assinafy/typescript-sdk/compare/v2.2.0...v2.3.0
[2.2.0]: https://github.com/assinafy/typescript-sdk/compare/v2.1.2...v2.2.0
[2.1.2]: https://github.com/assinafy/typescript-sdk/compare/v2.1.1...v2.1.2
[2.1.1]: https://github.com/assinafy/typescript-sdk/compare/v2.1.0...v2.1.1
[2.1.0]: https://github.com/assinafy/typescript-sdk/compare/v2.0.0...v2.1.0
[2.0.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v2.0.0
[1.5.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v1.5.0
[1.4.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v1.4.0
[1.3.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v1.3.0
[1.2.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v1.2.0
[1.1.1]: https://github.com/assinafy/typescript-sdk/releases/tag/v1.1.1
[1.1.0]: https://github.com/assinafy/typescript-sdk/releases/tag/v1.1.0
