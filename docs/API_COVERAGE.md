# API coverage

This ledger maps the official
[`GET /v1/docs/openapi.json`](https://api.assinafy.com.br/v1/docs/openapi.json)
contract to the public SDK API: 123 paths, 162 HTTP operations, and 67 component
schemas.

All paths below include the `/v1` prefix shown by the OpenAPI document, except
the RFC 8615 `.well-known` document, which is served at the host root. The
SDK's default `baseUrl` already ends in `/v1`, so resource implementations use
the corresponding relative path without repeating that prefix.

Status meanings:

- **Covered** — a public, typed SDK method sends the operation.
- **Not exposed** — official route reserved for Assinafy's own pages and app:
  the embed session exchange and four session/password routes.
- **Compatibility extension** — route retained for existing integrations but
  absent from the current OpenAPI path set and excluded from the 162-operation
  total.

## Accounts — 15/15

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts` | `client.workspaces.list()` | Covered |
| `POST` | `/v1/accounts` | `client.workspaces.create(payload)` | Covered |
| `GET` | `/v1/accounts/{accountId}` | `client.workspaces.get(accountId, options?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}` | `client.workspaces.update(accountId, payload)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}` | `client.workspaces.delete(accountId, options?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/theme` | `client.workspaces.getTheme(accountId)` | Covered |
| `GET` | `/v1/accounts/{accountId}/logo` | `client.workspaces.downloadLogo(accountId)` | Covered |
| `POST` | `/v1/accounts/{accountId}/logo` | `client.workspaces.uploadLogo(accountId, source)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/logo` | `client.workspaces.deleteLogo(accountId)` | Covered |
| `GET` | `/v1/accounts/{accountId}/stats` | `client.workspaces.getStats(accountId, params?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/usage` | `client.workspaces.getUsage(accountId)` | Covered |
| `GET` | `/v1/accounts/{accountId}/customer` | `client.workspaces.getIdentity(accountId)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/customer` | `client.workspaces.updateIdentity(accountId, payload)` | Covered |
| `GET` | `/v1/accounts/{accountId}/notification-policy` | `client.workspaces.getNotificationPolicy(accountId)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/notification-policy` | `client.workspaces.updateNotificationPolicy(accountId, payload)` | Covered |

## Assignments — 12/12

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/assignments` | `client.assignments.list(params?, accountId?)` | Covered |
| `POST` | `/v1/documents/{documentId}/assignments` | `client.assignments.create(documentId, payload)` | Covered |
| `POST` | `/v1/documents/{documentId}/assignments/estimate-cost` | `client.assignments.estimateCost(documentId, payload)` | Covered |
| `PUT` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/resend` | `client.assignments.resendNotification(documentId, assignmentId, signerId)` | Covered |
| `POST` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/estimate-resend-cost` | `client.assignments.estimateResendCost(documentId, assignmentId, signerId)` | Covered |
| `PUT` | `/v1/documents/{documentId}/assignments/{assignmentId}/reset-expiration` | `client.assignments.resetExpiration(documentId, assignmentId, expiresAt)` | Covered |
| `GET` | `/v1/documents/{documentId}/assignments/{assignmentId}/whatsapp-notifications` | `client.assignments.listWhatsAppNotifications(documentId, assignmentId)` | Covered |
| `GET` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification` | `client.assignments.getIdentityVerification(documentId, assignmentId, signerId)` | Covered |
| `GET` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification/images/{name}` | `client.assignments.downloadIdentityVerificationImage(documentId, assignmentId, signerId, name)` | Covered |
| `POST` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification/review` | `client.assignments.reviewIdentityVerification(documentId, assignmentId, signerId, payload)` | Covered |
| `GET` | `/v1/documents/{documentId}/signer-capacities` | `client.assignments.getSignerCapacities(documentId)` | Covered |
| `GET` | `/v1/documents/{documentId}/notification-history` | `client.assignments.getNotificationHistory(documentId)` | Covered |

## Authentication — not exposed (4)

These four published session/password routes belong to the Assinafy app.
Two-factor, social-login and API-key-management routes are app-only too and are
absent from the public OpenAPI. Integrations authenticate with an API key
(`apiKey`), created by the user in the app, or with an OAuth 2.1 access token
(`token`, from `client.oauth`).

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `POST` | `/v1/login` | — | Not exposed |
| `PUT` | `/v1/authentication/request-password-reset` | — | Not exposed |
| `PUT` | `/v1/authentication/reset-password` | — | Not exposed |
| `PUT` | `/v1/authentication/change-password` | — | Not exposed |

## Contract lifecycle management (CLM) — 6/6

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/contracts` | `client.contracts.list(params?, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/documents/{documentId}/contract` | `client.contracts.get(documentId, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/documents/{documentId}/contract` | `client.contracts.set(documentId, payload, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/documents/{documentId}/contract/related` | `client.contracts.listRelated(documentId, accountId?, params?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/documents/{documentId}/contract/renew` | `client.contracts.renew(documentId, payload, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/documents/{documentId}/contract/terminate` | `client.contracts.terminate(documentId, payload?, accountId?)` | Covered |

## Embedded signing — 6/6

Server side only: the iframe and its `postMessage` handshake run in the
browser. The session exchange is called by Assinafy's embed page with the
single-use token, and spending it from an integration would break the frame.

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/embed-origins` | `client.embed.listOrigins(accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/embed-origins` | `client.embed.addOrigin(origin, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/embed-origins/{originId}` | `client.embed.updateOrigin(originId, origin, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/embed-origins/{originId}` | `client.embed.deleteOrigin(originId, accountId?)` | Covered |
| `POST` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/embed-sessions` | `client.embed.createSession(documentId, assignmentId, signerId)` | Covered |
| `POST` | `/v1/embed/sessions/{token}/exchange` | — | Not exposed |

## Envelopes — 13/13

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/envelopes` | `client.envelopes.list(params?, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/envelopes` | `client.envelopes.create(payload, options?, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/envelopes/estimate-cost` | `client.envelopes.estimateCost(payload, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/envelopes/{envelopeId}` | `client.envelopes.get(envelopeId, accountId?)` | Covered |
| `PATCH` | `/v1/accounts/{accountId}/envelopes/{envelopeId}` | `client.envelopes.update(envelopeId, payload, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/envelopes/{envelopeId}` | `client.envelopes.delete(envelopeId, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/activities` | `client.envelopes.listActivities(envelopeId, params?, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/cancel` | `client.envelopes.cancel(envelopeId, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/documents` | `client.envelopes.addDocument(envelopeId, payload, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/documents/{documentId}` | `client.envelopes.removeDocument(envelopeId, documentId, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/download/{artifactName}` | `client.envelopes.download(envelopeId, artifactName, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/signers/{signerId}/resend` | `client.envelopes.resendNotification(envelopeId, signerId, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/signers/{signerId}/estimate-resend-cost` | `client.envelopes.estimateResendCost(envelopeId, signerId, accountId?)` | Covered |

## Scheduled sends — 5/5

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `POST` | `/v1/documents/{documentId}/scheduled-sends` | `client.scheduledSends.createAssignment(documentId, payload)` | Covered |
| `POST` | `/v1/accounts/{accountId}/scheduled-sends` | `client.scheduledSends.createEnvelope(payload, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/scheduled-sends` | `client.scheduledSends.list(params?, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/scheduled-sends/{scheduledSendId}/cancel` | `client.scheduledSends.cancel(scheduledSendId, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/scheduled-sends/{scheduledSendId}/send` | `client.scheduledSends.sendNow(scheduledSendId, accountId?)` | Covered |

## Documents — 21/21

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/documents` | `client.documents.list(params?, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/documents` | `client.documents.upload(source, options?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/documents/search` | `client.documents.search(params?, accountId?)` | Covered |
| `GET` | `/v1/documents/statuses` | `client.documents.statuses()` | Covered |
| `GET` | `/v1/documents/{documentId}` | `client.documents.details(documentId, options?)` / `get(documentId, options?)` | Covered |
| `DELETE` | `/v1/documents/{documentId}` | `client.documents.delete(documentId)` | Covered |
| `PATCH` | `/v1/documents/{documentId}` | `client.documents.rename(documentId, name)` | Covered |
| `PUT` | `/v1/documents/{documentId}/cancel` | `client.documents.cancel(documentId)` | Covered |
| `GET` | `/v1/documents/{documentId}/watchers` | `client.documents.listWatchers(documentId)` | Covered |
| `PUT` | `/v1/documents/{documentId}/watchers` | `client.documents.setWatchers(documentId, watcherIds)` | Covered |
| `GET` | `/v1/documents/{documentId}/activities` | `client.documents.activities(documentId, params?)` / `client.documents.listActivities(documentId, params?)` | Covered |
| `GET` | `/v1/documents/{documentId}/download/{artifactName}` | `client.documents.download(documentId, artifactName)` | Covered |
| `GET` | `/v1/documents/{documentSignatureHash}/verify` | `client.documents.verify(documentSignatureHash)` | Covered |
| `GET` | `/v1/documents/{documentId}/thumbnail` | `client.documents.thumbnail(documentId, options?)` | Covered |
| `GET` | `/v1/documents/{documentId}/pages/{pageId}/download` | `client.documents.downloadPage(documentId, pageId, options?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/documents/{documentId}/tags` | `client.documents.listTags(documentId, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/documents/{documentId}/tags` | `client.documents.replaceTags(documentId, tagIds, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/documents/{documentId}/tags` | `client.documents.addTags(documentId, tagIds, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/documents/{documentId}/tags/{tagId}` | `client.documents.detachTag(documentId, tagId, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/templates/{templateId}/documents` | `client.documents.createFromTemplate(templateId, signers, options?, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/templates/{templateId}/documents/estimate-cost` | `client.documents.estimateCostFromTemplate(templateId, signers, accountId?)` | Covered |

## Fields — 8/8

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/fields` | `client.fields.list(params?, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/fields` | `client.fields.create(payload, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/fields/{fieldId}` | `client.fields.get(fieldId, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/fields/{fieldId}` | `client.fields.update(fieldId, payload, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/fields/{fieldId}` | `client.fields.delete(fieldId, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/fields/{fieldId}/validate` | `client.fields.validate(fieldId, value, options?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/fields/validate-multiple` | `client.fields.validateMultiple(entries, options?)` | Covered |
| `GET` | `/v1/field-types` | `client.fields.listTypes()` | Covered |

## OAuth — 4/4

Endpoints an OAuth application calls. The token, revocation and userinfo
operations answer with flat RFC 6749 / OIDC bodies rather than the
`{ status, message, data }` envelope used everywhere else, and the SDK returns
them unwrapped. The browser-facing `/oauth/authorize` page belongs to the
authorization server (`https://auth.assinafy.com.br`), not to this API.
The token endpoint also advertises an internal-service token-exchange grant;
ordinary OAuth applications use the two SDK methods listed below.

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/.well-known/oauth-protected-resource` | `client.oauth.getProtectedResourceMetadata()` | Covered |
| `POST` | `/v1/oauth/token` | `client.oauth.exchangeCode(options)` / `client.oauth.refreshToken(options)` | Covered |
| `POST` | `/v1/oauth/revoke` | `client.oauth.revokeToken(options)` | Covered |
| `GET` | `/v1/oauth/userinfo` | `client.oauth.getUserInfo(accessToken?)` | Covered |

## Signers — 5/5

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/signers` | `client.signers.list(params?, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/signers` | `client.signers.create(payload, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/signers/{signerId}` | `client.signers.get(signerId, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/signers/{signerId}` | `client.signers.update(signerId, payload, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/signers/{signerId}` | `client.signers.delete(signerId, accountId?)` | Covered |

## Signing and public flows — 26/26

All access-code methods in this section use the auth-free transport and reject
a missing or blank code; they authenticate with the `signer-access-code` query
parameter required by the OpenAPI security scheme. The signer document list and
search also accept workspace credentials; only the explicit `listAsWorkspace` /
`searchAsWorkspace` methods send them, and never with an access code. The signer
artifact download and the certified-copy link download do not follow redirects,
so an expired link surfaces as an error instead of an HTML page. Field
validation with a signer code (see Fields) also runs on the auth-free transport.

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/public/documents/{documentId}` | `client.documents.getPublic(documentId)` | Covered |
| `PUT` | `/v1/public/documents/{documentId}/send-token` | `client.documents.sendToken(documentId, recipient)` | Covered |
| `GET` | `/v1/signers/self` | `client.signerDocuments.self(accessCode)` | Covered |
| `GET` | `/v1/signers/identity-verification` | `client.signerDocuments.getIdentityVerification(accessCode)` | Covered |
| `POST` | `/v1/signers/identity-verification` | `client.signerDocuments.startIdentityVerification(accessCode, payload)` | Covered |
| `GET` | `/v1/signers/{signerId}/document` | `client.signerDocuments.getCurrent(signerId, accessCode, options?)` | Covered |
| `GET` | `/v1/sign` | `client.signerDocuments.getAssignment(accessCode, options?)` | Covered |
| `GET` | `/v1/sign/theme` | `client.signerDocuments.getTheme(accessCode)` | Covered |
| `GET` | `/v1/sign/logo` | `client.signerDocuments.downloadLogo(accessCode)` | Covered |
| `POST` | `/v1/sign/certified-copy` | `client.signerDocuments.resendCertifiedCopy(accessCode, documentId?)` | Covered |
| `GET` | `/v1/signers/downloads/{token}` | `client.signerDocuments.downloadCertifiedCopy(token, artifact?)` | Covered |
| `POST` | `/v1/signers/downloads/{token}/resend` | `client.signerDocuments.resendCertifiedCopyFromLink(token)` | Covered |
| `POST` | `/v1/documents/{documentId}/assignments/{assignmentId}` | `client.signerDocuments.sign(documentId, assignmentId, accessCode, entries)` | Covered |
| `PUT` | `/v1/documents/{documentId}/assignments/{assignmentId}/reject` | `client.signerDocuments.decline(documentId, assignmentId, accessCode, reason)` | Covered |
| `PUT` | `/v1/signers/documents/sign-multiple` | `client.signerDocuments.signMultiple(documentIds, accessCode)` | Covered |
| `PUT` | `/v1/signers/documents/decline-multiple` | `client.signerDocuments.declineMultiple(documentIds, reason, accessCode)` | Covered |
| `POST` | `/v1/verify` | `client.signerDocuments.verifyEmail(payload)` | Covered |
| `PUT` | `/v1/documents/{documentId}/signers/confirm-data` | `client.signerDocuments.confirmData(documentId, accessCode, payload)` | Covered |
| `PUT` | `/v1/signers/accept-terms` | `client.signerDocuments.acceptTerms(accessCode)` | Covered |
| `PUT` | `/v1/signers/stop-reminders` | `client.signerDocuments.stopReminders(accessCode)` | Covered |
| `PUT` | `/v1/signers/language` | `client.signerDocuments.setLanguage(accessCode, language)` | Covered |
| `POST` | `/v1/signature` | `client.signerDocuments.uploadSignature(accessCode, image, options?)` | Covered |
| `GET` | `/v1/signature/{signatureType}` | `client.signerDocuments.downloadSignature(accessCode, signatureType)` | Covered |
| `GET` | `/v1/signers/{signerId}/documents` | `client.signerDocuments.list(signerId, accessCode, params?)` / `client.signerDocuments.listAsWorkspace(signerId, params?)` | Covered |
| `GET` | `/v1/signers/{signerId}/documents/search` | `client.signerDocuments.search(signerId, accessCode, search?, params?)` / `client.signerDocuments.searchAsWorkspace(signerId, search?, params?)` | Covered |
| `GET` | `/v1/signers/{signerId}/documents/{documentId}/download/{artifactName}` | `client.signerDocuments.download(signerId, documentId, 'original', accessCode)` | Covered |

## Tags — 4/4

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/tags` | `client.tags.list(params?, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/tags` | `client.tags.create(payload, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/tags/{tagId}` | `client.tags.update(tagId, payload, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/tags/{tagId}` | `client.tags.delete(tagId, options?)` | Covered |

## Teams — 11/11

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/teams` | `client.teams.list(accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/teams` | `client.teams.create(payload, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/teams/{teamId}` | `client.teams.update(teamId, payload, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/teams/{teamId}` | `client.teams.delete(teamId, options?, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/teams/{teamId}/members` | `client.teams.addMembers(teamId, userIds, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/teams/{teamId}/members/{userId}` | `client.teams.removeMember(teamId, userId, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/teams/{teamId}/move` | `client.teams.moveAll(teamId, targetTeamId, accountId?)` | Covered |
| `PUT` | `/v1/documents/{documentId}/team` | `client.teams.moveDocument(documentId, teamId)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/team` | `client.teams.moveEnvelope(envelopeId, teamId, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/members/{userId}/credentials` | `client.teams.getCredentialReach(userId, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/members/{userId}/credentials` | `client.teams.setCredentialReach(userId, payload, accountId?)` | Covered |

## Templates — 1/1 official

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/templates` | `client.templates.list(params?, accountId?)` | Covered |

Five additional routes are documented separately under
[Template compatibility routes](#template-compatibility-routes).

## Users — 6/6

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/users/self` | `client.users.getCurrent()` | Covered |
| `GET` | `/v1/users/self/stats` | `client.users.getStats(params?)` | Covered |
| `GET` | `/v1/users/self/notification-preferences` | `client.users.getNotificationPreferences()` | Covered |
| `PUT` | `/v1/users/self/notification-preferences` | `client.users.updateNotificationPreferences(preferences)` | Covered |
| `GET` | `/v1/users/self/push-preferences` | `client.users.getPushPreferences()` | Covered |
| `PUT` | `/v1/users/self/push-preferences` | `client.users.updatePushPreferences(preferences)` | Covered |

## Webhooks — 15/15

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/webhooks/subscriptions` | `client.webhooks.get(accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/webhooks/subscriptions` | `client.webhooks.register(payload, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/webhooks/inactivate` | `client.webhooks.inactivate(accountId?)` | Covered |
| `GET` | `/v1/webhooks/event-types` | `client.webhooks.listEventTypes()` | Covered |
| `GET` | `/v1/accounts/{accountId}/webhooks` | `client.webhooks.listDispatches(params?, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/webhooks/{historyId}/retry` | `client.webhooks.retryDispatch(historyId, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/webhooks/endpoints` | `client.webhooks.listEndpoints(accountId?, params?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/webhooks/endpoints` | `client.webhooks.createEndpoint(payload, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/webhooks/endpoints` | `client.webhooks.deleteEndpointByUrl(url, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}` | `client.webhooks.getEndpoint(endpointId, accountId?)` | Covered |
| `PUT` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}` | `client.webhooks.updateEndpoint(endpointId, payload, accountId?)` | Covered |
| `DELETE` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}` | `client.webhooks.deleteEndpoint(endpointId, accountId?)` | Covered |
| `GET` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}/secret` | `client.webhooks.getEndpointSecret(endpointId, accountId?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}/secret/rotate` | `client.webhooks.rotateEndpointSecret(endpointId, accountId?, options?)` | Covered |
| `POST` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}/test` | `client.webhooks.testEndpoint(endpointId, accountId?)` | Covered |

## Template compatibility routes

These routes are available to existing integrations but do not appear in the
current OpenAPI path set. They are excluded from the official 162-operation
coverage count.

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `POST` | `/v1/accounts/{accountId}/templates` | `client.templates.create(source, options?)` | Compatibility extension |
| `GET` | `/v1/accounts/{accountId}/templates/{templateId}` | `client.templates.get(templateId, accountId?)` | Compatibility extension |
| `PUT` | `/v1/accounts/{accountId}/templates/{templateId}` | `client.templates.update(templateId, payload, accountId?)` | Compatibility extension |
| `DELETE` | `/v1/accounts/{accountId}/templates/{templateId}` | `client.templates.delete(templateId, accountId?)` | Compatibility extension |
| `GET` | `/v1/accounts/{accountId}/templates/{templateId}/pages/{pageId}/download` | `client.templates.downloadPage(templateId, pageId, accountId?)` | Compatibility extension |

## SDK conveniences

These helpers compose or derive official operations and therefore do not add to
the endpoint count:

- `client.uploadAndRequestSignatures(options)` validates the complete input,
  uploads a document, reuses or creates signers, creates its virtual assignment
  while metadata may still be processing, and optionally polls before returning
  current document details.
- `client.documents.waitUntilReady(documentId, options?)` polls the official
  document-details operation with terminal-state and timeout handling.
- `client.documents.isFullySigned(documentId)` and
  `getSigningProgress(documentId)` derive state from document details.
- `client.signers.findByEmail(email, accountId?)` uses the official signer list.
- `client.webhookVerifier.verifySignature(rawBody, headers)` verifies the
  Standard Webhooks signature that signing-enabled endpoints send, including
  the `webhook-timestamp` replay window; `extractEvent()` parses the body.
- `client.oauth.getAuthorizationServerMetadata(issuer?)` reads the RFC 8414
  document published by the authorization server, and
  `client.oauth.createAuthorizationUrl(options)` /
  `client.oauth.readAuthorizationCallback(params, expected)` drive the
  browser-facing half of the flow. Neither host runs on this API, so they add no
  operations to the count.
- `ApiError.challenge` exposes the parsed `WWW-Authenticate` header, which names
  the scope missing from a `403 insufficient_scope`.

For request and response payload definitions, use the exported TypeScript
interfaces and each method's JSDoc examples together with the
[official API reference](https://api.assinafy.com.br/v1/docs). Response
variants that require compatibility handling are recorded in
[COMPATIBILITY.md](COMPATIBILITY.md).
