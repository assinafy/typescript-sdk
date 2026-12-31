# API coverage

This ledger maps the official
[`GET /v1/docs/openapi.json`](https://api.assinafy.com.br/v1/docs/openapi.json)
contract to the public SDK API: 134 paths, 175 HTTP operations, and 78 component
schemas.

All paths below include the `/v1` prefix shown by the OpenAPI document, except
the RFC 8615 `.well-known` document, which is served at the host root. The
SDK's default `baseUrl` already ends in `/v1`, so resource implementations use
the corresponding relative path without repeating that prefix.

Each official operation’s status links to the operation's full request and response reference,
including authentication, parameters, body fields, success payloads and errors.
The SDK unwraps `data`, returns downloaded bytes as a `Buffer` and exposes
pagination headers as `meta`. See [response handling](COMPATIBILITY.md#responses).

Status meanings:

- **Covered** — a public, typed SDK method sends the operation.
- **Not exposed** — official route reserved for Assinafy's own pages and app:
  the embed session exchange and four session/password routes.
- **Compatibility extension** — route retained for existing integrations but
  absent from the current OpenAPI path set and excluded from the 175-operation
  total.

## Accounts — 15/15

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts` | `client.workspaces.list()` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts) |
| `POST` | `/v1/accounts` | `client.workspaces.create(payload, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts) |
| `GET` | `/v1/accounts/{accountId}` | `client.workspaces.get(accountId, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D) |
| `PUT` | `/v1/accounts/{accountId}` | `client.workspaces.update(accountId, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D) |
| `DELETE` | `/v1/accounts/{accountId}` | `client.workspaces.delete(accountId, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D) |
| `GET` | `/v1/accounts/{accountId}/theme` | `client.workspaces.getTheme(accountId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ftheme) |
| `GET` | `/v1/accounts/{accountId}/logo` | `client.workspaces.downloadLogo(accountId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Flogo) |
| `POST` | `/v1/accounts/{accountId}/logo` | `client.workspaces.uploadLogo(accountId, source)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Flogo) |
| `DELETE` | `/v1/accounts/{accountId}/logo` | `client.workspaces.deleteLogo(accountId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Flogo) |
| `GET` | `/v1/accounts/{accountId}/stats` | `client.workspaces.getStats(accountId, params?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fstats) |
| `GET` | `/v1/accounts/{accountId}/usage` | `client.workspaces.getUsage(accountId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fusage) |
| `GET` | `/v1/accounts/{accountId}/customer` | `client.workspaces.getIdentity(accountId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fcustomer) |
| `PUT` | `/v1/accounts/{accountId}/customer` | `client.workspaces.updateIdentity(accountId, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fcustomer) |
| `GET` | `/v1/accounts/{accountId}/notification-policy` | `client.workspaces.getNotificationPolicy(accountId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fnotification-policy) |
| `PUT` | `/v1/accounts/{accountId}/notification-policy` | `client.workspaces.updateNotificationPolicy(accountId, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fnotification-policy) |

## Assignments — 14/14

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/assignments` | `client.assignments.list(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fassignments) |
| `POST` | `/v1/documents/{documentId}/assignments` | `client.assignments.create(documentId, payload, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments) |
| `POST` | `/v1/documents/{documentId}/assignments/estimate-cost` | `client.assignments.estimateCost(documentId, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2Festimate-cost) |
| `GET` | `/v1/documents/{documentId}/signers/{signerId}/replacement` | `client.assignments.previewReplacement(documentId, signerId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fsigners%2F%7BsignerId%7D%2Freplacement) |
| `POST` | `/v1/documents/{documentId}/signers/{signerId}/replacement` | `client.assignments.replaceSigner(documentId, signerId, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fsigners%2F%7BsignerId%7D%2Freplacement) |
| `PUT` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/resend` | `client.assignments.resendNotification(documentId, assignmentId, signerId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D%2Fsigners%2F%7BsignerId%7D%2Fresend) |
| `POST` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/estimate-resend-cost` | `client.assignments.estimateResendCost(documentId, assignmentId, signerId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D%2Fsigners%2F%7BsignerId%7D%2Festimate-resend-cost) |
| `PUT` | `/v1/documents/{documentId}/assignments/{assignmentId}/reset-expiration` | `client.assignments.resetExpiration(documentId, assignmentId, expiresAt)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D%2Freset-expiration) |
| `GET` | `/v1/documents/{documentId}/assignments/{assignmentId}/whatsapp-notifications` | `client.assignments.listWhatsAppNotifications(documentId, assignmentId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D%2Fwhatsapp-notifications) |
| `GET` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification` | `client.assignments.getIdentityVerification(documentId, assignmentId, signerId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D%2Fsigners%2F%7BsignerId%7D%2Fidentity-verification) |
| `GET` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification/images/{name}` | `client.assignments.downloadIdentityVerificationImage(documentId, assignmentId, signerId, name)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D%2Fsigners%2F%7BsignerId%7D%2Fidentity-verification%2Fimages%2F%7Bname%7D) |
| `POST` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification/review` | `client.assignments.reviewIdentityVerification(documentId, assignmentId, signerId, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D%2Fsigners%2F%7BsignerId%7D%2Fidentity-verification%2Freview) |
| `GET` | `/v1/documents/{documentId}/signer-capacities` | `client.assignments.getSignerCapacities(documentId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fsigner-capacities) |
| `GET` | `/v1/documents/{documentId}/notification-history` | `client.assignments.getNotificationHistory(documentId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fnotification-history) |

## Authentication — not exposed (4)

These four published session/password routes belong to the Assinafy app.
Two-factor, social-login and API-key-management routes are app-only too and are
absent from the public OpenAPI. Integrations authenticate with an API key
(`apiKey`), created by the user in the app, or with an OAuth 2.1 access token
(`token`, from `client.oauth`).

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `POST` | `/v1/login` | — | [Not exposed](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Flogin) |
| `PUT` | `/v1/authentication/request-password-reset` | — | [Not exposed](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fauthentication%2Frequest-password-reset) |
| `PUT` | `/v1/authentication/reset-password` | — | [Not exposed](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fauthentication%2Freset-password) |
| `PUT` | `/v1/authentication/change-password` | — | [Not exposed](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fauthentication%2Fchange-password) |

## Contract lifecycle management (CLM) — 6/6

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/contracts` | `client.contracts.list(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fcontracts) |
| `GET` | `/v1/accounts/{accountId}/documents/{documentId}/contract` | `client.contracts.get(documentId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2F%7BdocumentId%7D%2Fcontract) |
| `PUT` | `/v1/accounts/{accountId}/documents/{documentId}/contract` | `client.contracts.set(documentId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2F%7BdocumentId%7D%2Fcontract) |
| `GET` | `/v1/accounts/{accountId}/documents/{documentId}/contract/related` | `client.contracts.listRelated(documentId, accountId?, params?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2F%7BdocumentId%7D%2Fcontract%2Frelated) |
| `POST` | `/v1/accounts/{accountId}/documents/{documentId}/contract/renew` | `client.contracts.renew(documentId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2F%7BdocumentId%7D%2Fcontract%2Frenew) |
| `POST` | `/v1/accounts/{accountId}/documents/{documentId}/contract/terminate` | `client.contracts.terminate(documentId, payload?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2F%7BdocumentId%7D%2Fcontract%2Fterminate) |

## Embedded signing — 6/6

Server side only: the iframe and its `postMessage` handshake run in the
browser. The session exchange is called by Assinafy's embed page with the
single-use token, and spending it from an integration would break the frame.

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/embed-origins` | `client.embed.listOrigins(accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fembed-origins) |
| `POST` | `/v1/accounts/{accountId}/embed-origins` | `client.embed.addOrigin(origin, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fembed-origins) |
| `PUT` | `/v1/accounts/{accountId}/embed-origins/{originId}` | `client.embed.updateOrigin(originId, origin, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fembed-origins%2F%7BoriginId%7D) |
| `DELETE` | `/v1/accounts/{accountId}/embed-origins/{originId}` | `client.embed.deleteOrigin(originId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fembed-origins%2F%7BoriginId%7D) |
| `POST` | `/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/embed-sessions` | `client.embed.createSession(documentId, assignmentId, signerId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D%2Fsigners%2F%7BsignerId%7D%2Fembed-sessions) |
| `POST` | `/v1/embed/sessions/{token}/exchange` | — | [Not exposed](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fembed%2Fsessions%2F%7Btoken%7D%2Fexchange) |

## Envelopes — 13/13

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/envelopes` | `client.envelopes.list(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes) |
| `POST` | `/v1/accounts/{accountId}/envelopes` | `client.envelopes.create(payload, options?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes) |
| `POST` | `/v1/accounts/{accountId}/envelopes/estimate-cost` | `client.envelopes.estimateCost(payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2Festimate-cost) |
| `GET` | `/v1/accounts/{accountId}/envelopes/{envelopeId}` | `client.envelopes.get(envelopeId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D) |
| `PATCH` | `/v1/accounts/{accountId}/envelopes/{envelopeId}` | `client.envelopes.update(envelopeId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=patch&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D) |
| `DELETE` | `/v1/accounts/{accountId}/envelopes/{envelopeId}` | `client.envelopes.delete(envelopeId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D) |
| `GET` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/activities` | `client.envelopes.listActivities(envelopeId, params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D%2Factivities) |
| `PUT` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/cancel` | `client.envelopes.cancel(envelopeId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D%2Fcancel) |
| `POST` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/documents` | `client.envelopes.addDocument(envelopeId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D%2Fdocuments) |
| `DELETE` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/documents/{documentId}` | `client.envelopes.removeDocument(envelopeId, documentId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D%2Fdocuments%2F%7BdocumentId%7D) |
| `GET` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/download/{artifactName}` | `client.envelopes.download(envelopeId, artifactName, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D%2Fdownload%2F%7BartifactName%7D) |
| `PUT` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/signers/{signerId}/resend` | `client.envelopes.resendNotification(envelopeId, signerId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D%2Fsigners%2F%7BsignerId%7D%2Fresend) |
| `POST` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/signers/{signerId}/estimate-resend-cost` | `client.envelopes.estimateResendCost(envelopeId, signerId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D%2Fsigners%2F%7BsignerId%7D%2Festimate-resend-cost) |

## Scheduled sends — 5/5

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `POST` | `/v1/documents/{documentId}/scheduled-sends` | `client.scheduledSends.createAssignment(documentId, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fscheduled-sends) |
| `POST` | `/v1/accounts/{accountId}/scheduled-sends` | `client.scheduledSends.createEnvelope(payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fscheduled-sends) |
| `GET` | `/v1/accounts/{accountId}/scheduled-sends` | `client.scheduledSends.list(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fscheduled-sends) |
| `PUT` | `/v1/accounts/{accountId}/scheduled-sends/{scheduledSendId}/cancel` | `client.scheduledSends.cancel(scheduledSendId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fscheduled-sends%2F%7BscheduledSendId%7D%2Fcancel) |
| `PUT` | `/v1/accounts/{accountId}/scheduled-sends/{scheduledSendId}/send` | `client.scheduledSends.sendNow(scheduledSendId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fscheduled-sends%2F%7BscheduledSendId%7D%2Fsend) |

## Document retention — 6/6

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/document-retention` | `client.retention.getPeriod(accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocument-retention) |
| `PUT` | `/v1/accounts/{accountId}/document-retention` | `client.retention.setPeriod(period, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocument-retention) |
| `GET` | `/v1/documents/{documentId}/retention` | `client.retention.get(documentId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fretention) |
| `PUT` | `/v1/documents/{documentId}/retention/keep` | `client.retention.keep(documentId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fretention%2Fkeep) |
| `GET` | `/v1/accounts/{accountId}/document-retention/hidden` | `client.retention.listHidden(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocument-retention%2Fhidden) |
| `PUT` | `/v1/accounts/{accountId}/document-retention/hidden/{documentId}/restore` | `client.retention.restore(documentId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocument-retention%2Fhidden%2F%7BdocumentId%7D%2Frestore) |

## Documents — 21/21

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/documents` | `client.documents.list(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments) |
| `POST` | `/v1/accounts/{accountId}/documents` | `client.documents.upload(source, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments) |
| `GET` | `/v1/accounts/{accountId}/documents/search` | `client.documents.search(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2Fsearch) |
| `GET` | `/v1/documents/statuses` | `client.documents.statuses()` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2Fstatuses) |
| `GET` | `/v1/documents/{documentId}` | `client.documents.details(documentId, options?)` / `get(documentId, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D) |
| `DELETE` | `/v1/documents/{documentId}` | `client.documents.delete(documentId, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D) |
| `PATCH` | `/v1/documents/{documentId}` | `client.documents.rename(documentId, name)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=patch&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D) |
| `PUT` | `/v1/documents/{documentId}/cancel` | `client.documents.cancel(documentId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fcancel) |
| `GET` | `/v1/documents/{documentId}/watchers` | `client.documents.listWatchers(documentId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fwatchers) |
| `PUT` | `/v1/documents/{documentId}/watchers` | `client.documents.setWatchers(documentId, watcherIds)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fwatchers) |
| `GET` | `/v1/documents/{documentId}/activities` | `client.documents.activities(documentId, params?)` / `client.documents.listActivities(documentId, params?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Factivities) |
| `GET` | `/v1/documents/{documentId}/download/{artifactName}` | `client.documents.download(documentId, artifactName)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fdownload%2F%7BartifactName%7D) |
| `GET` | `/v1/documents/{documentSignatureHash}/verify` | `client.documents.verify(documentSignatureHash)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentSignatureHash%7D%2Fverify) |
| `GET` | `/v1/documents/{documentId}/thumbnail` | `client.documents.thumbnail(documentId, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fthumbnail) |
| `GET` | `/v1/documents/{documentId}/pages/{pageId}/download` | `client.documents.downloadPage(documentId, pageId, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fpages%2F%7BpageId%7D%2Fdownload) |
| `GET` | `/v1/accounts/{accountId}/documents/{documentId}/tags` | `client.documents.listTags(documentId, accountId?, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2F%7BdocumentId%7D%2Ftags) |
| `PUT` | `/v1/accounts/{accountId}/documents/{documentId}/tags` | `client.documents.replaceTags(documentId, tagNames, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2F%7BdocumentId%7D%2Ftags) |
| `POST` | `/v1/accounts/{accountId}/documents/{documentId}/tags` | `client.documents.addTags(documentId, tagNames, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2F%7BdocumentId%7D%2Ftags) |
| `DELETE` | `/v1/accounts/{accountId}/documents/{documentId}/tags/{tagId}` | `client.documents.detachTag(documentId, tagId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fdocuments%2F%7BdocumentId%7D%2Ftags%2F%7BtagId%7D) |
| `POST` | `/v1/accounts/{accountId}/templates/{templateId}/documents` | `client.documents.createFromTemplate(templateId, signers, options?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ftemplates%2F%7BtemplateId%7D%2Fdocuments) |
| `POST` | `/v1/accounts/{accountId}/templates/{templateId}/documents/estimate-cost` | `client.documents.estimateCostFromTemplate(templateId, signers, accountId?, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ftemplates%2F%7BtemplateId%7D%2Fdocuments%2Festimate-cost) |

## Fields — 8/8

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/fields` | `client.fields.list(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ffields) |
| `POST` | `/v1/accounts/{accountId}/fields` | `client.fields.create(payload, accountId?, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ffields) |
| `GET` | `/v1/accounts/{accountId}/fields/{fieldId}` | `client.fields.get(fieldId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ffields%2F%7BfieldId%7D) |
| `PUT` | `/v1/accounts/{accountId}/fields/{fieldId}` | `client.fields.update(fieldId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ffields%2F%7BfieldId%7D) |
| `DELETE` | `/v1/accounts/{accountId}/fields/{fieldId}` | `client.fields.delete(fieldId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ffields%2F%7BfieldId%7D) |
| `POST` | `/v1/accounts/{accountId}/fields/{fieldId}/validate` | `client.fields.validate(fieldId, value, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ffields%2F%7BfieldId%7D%2Fvalidate) |
| `POST` | `/v1/accounts/{accountId}/fields/validate-multiple` | `client.fields.validateMultiple(entries, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ffields%2Fvalidate-multiple) |
| `GET` | `/v1/field-types` | `client.fields.listTypes()` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Ffield-types) |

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
| `GET` | `/.well-known/oauth-protected-resource` | `client.oauth.getProtectedResourceMetadata()` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2F.well-known%2Foauth-protected-resource) |
| `POST` | `/v1/oauth/token` | `client.oauth.exchangeCode(options)` / `client.oauth.refreshToken(options)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Foauth%2Ftoken) |
| `POST` | `/v1/oauth/revoke` | `client.oauth.revokeToken(options)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Foauth%2Frevoke) |
| `GET` | `/v1/oauth/userinfo` | `client.oauth.getUserInfo(accessToken?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Foauth%2Fuserinfo) |

## Signers — 5/5

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/signers` | `client.signers.list(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fsigners) |
| `POST` | `/v1/accounts/{accountId}/signers` | `client.signers.create(payload, accountId?, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fsigners) |
| `GET` | `/v1/accounts/{accountId}/signers/{signerId}` | `client.signers.get(signerId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fsigners%2F%7BsignerId%7D) |
| `PUT` | `/v1/accounts/{accountId}/signers/{signerId}` | `client.signers.update(signerId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fsigners%2F%7BsignerId%7D) |
| `DELETE` | `/v1/accounts/{accountId}/signers/{signerId}` | `client.signers.delete(signerId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fsigners%2F%7BsignerId%7D) |

## Signing and public flows — 30/30

All access-code methods in this section use the auth-free transport and reject
a missing or blank code; they authenticate with the `signer-access-code` query
parameter required by the OpenAPI security scheme. The signer document list and
search also accept an API key or user token; only the explicit `listAsWorkspace` /
`searchAsWorkspace` methods send them, and never with an access code. The signer
artifact download and the certified-copy link download do not follow redirects,
so an expired link surfaces as an error instead of an HTML page. Field
validation with a signer code (see Fields) also runs on the auth-free transport.

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/public/documents/{documentId}` | `client.documents.getPublic(documentId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fpublic%2Fdocuments%2F%7BdocumentId%7D) |
| `PUT` | `/v1/public/documents/{documentId}/send-token` | `client.documents.sendToken(documentId, recipient)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fpublic%2Fdocuments%2F%7BdocumentId%7D%2Fsend-token) |
| `GET` | `/v1/signers/self` | `client.signerDocuments.self(accessCode)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsigners%2Fself) |
| `GET` | `/v1/signers/workflow` | `client.signerDocuments.getWorkflow(accessCode)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsigners%2Fworkflow) |
| `POST` | `/v1/signers/approve` | `client.signerDocuments.approve(accessCode, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fsigners%2Fapprove) |
| `POST` | `/v1/signers/handoff` | `client.signerDocuments.handoff(accessCode, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fsigners%2Fhandoff) |
| `GET` | `/v1/signers/identity-verification` | `client.signerDocuments.getIdentityVerification(accessCode)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsigners%2Fidentity-verification) |
| `POST` | `/v1/signers/identity-verification` | `client.signerDocuments.startIdentityVerification(accessCode, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fsigners%2Fidentity-verification) |
| `GET` | `/v1/signers/{signerId}/document` | `client.signerDocuments.getCurrent(signerId, accessCode, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsigners%2F%7BsignerId%7D%2Fdocument) |
| `GET` | `/v1/sign` | `client.signerDocuments.getAssignment(accessCode, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsign) |
| `GET` | `/v1/sign/theme` | `client.signerDocuments.getTheme(accessCode)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsign%2Ftheme) |
| `GET` | `/v1/sign/logo` | `client.signerDocuments.downloadLogo(accessCode)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsign%2Flogo) |
| `POST` | `/v1/sign/certified-copy` | `client.signerDocuments.resendCertifiedCopy(accessCode, documentId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fsign%2Fcertified-copy) |
| `GET` | `/v1/signers/downloads/{token}` | `client.signerDocuments.downloadCertifiedCopy(token)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsigners%2Fdownloads%2F%7Btoken%7D) |
| `GET` | `/v1/signers/downloads/{token}/pades` | `client.signerDocuments.downloadCertifiedCopy(token, 'pades')` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsigners%2Fdownloads%2F%7Btoken%7D%2Fpades) |
| `POST` | `/v1/signers/downloads/{token}/resend` | `client.signerDocuments.resendCertifiedCopyFromLink(token)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fsigners%2Fdownloads%2F%7Btoken%7D%2Fresend) |
| `POST` | `/v1/documents/{documentId}/assignments/{assignmentId}` | `client.signerDocuments.sign(documentId, assignmentId, accessCode, entries, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D) |
| `PUT` | `/v1/documents/{documentId}/assignments/{assignmentId}/reject` | `client.signerDocuments.decline(documentId, assignmentId, accessCode, reason)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fassignments%2F%7BassignmentId%7D%2Freject) |
| `PUT` | `/v1/signers/documents/sign-multiple` | `client.signerDocuments.signMultiple(documentIds, accessCode, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fsigners%2Fdocuments%2Fsign-multiple) |
| `PUT` | `/v1/signers/documents/decline-multiple` | `client.signerDocuments.declineMultiple(documentIds, reason, accessCode)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fsigners%2Fdocuments%2Fdecline-multiple) |
| `POST` | `/v1/verify` | `client.signerDocuments.verifyEmail(payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fverify) |
| `PUT` | `/v1/documents/{documentId}/signers/confirm-data` | `client.signerDocuments.confirmData(documentId, accessCode, payload)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fsigners%2Fconfirm-data) |
| `PUT` | `/v1/signers/accept-terms` | `client.signerDocuments.acceptTerms(accessCode)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fsigners%2Faccept-terms) |
| `PUT` | `/v1/signers/stop-reminders` | `client.signerDocuments.stopReminders(accessCode)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fsigners%2Fstop-reminders) |
| `PUT` | `/v1/signers/language` | `client.signerDocuments.setLanguage(accessCode, language)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fsigners%2Flanguage) |
| `POST` | `/v1/signature` | `client.signerDocuments.uploadSignature(accessCode, image, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Fsignature) |
| `GET` | `/v1/signature/{signatureType}` | `client.signerDocuments.downloadSignature(accessCode, signatureType)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsignature%2F%7BsignatureType%7D) |
| `GET` | `/v1/signers/{signerId}/documents` | `client.signerDocuments.list(signerId, accessCode, params?)` / `client.signerDocuments.listAsWorkspace(signerId, params?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsigners%2F%7BsignerId%7D%2Fdocuments) |
| `GET` | `/v1/signers/{signerId}/documents/search` | `client.signerDocuments.search(signerId, accessCode, search?, params?)` / `client.signerDocuments.searchAsWorkspace(signerId, search?, params?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsigners%2F%7BsignerId%7D%2Fdocuments%2Fsearch) |
| `GET` | `/v1/signers/{signerId}/documents/{documentId}/download/{artifactName}` | `client.signerDocuments.download(signerId, documentId, 'original', accessCode)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fsigners%2F%7BsignerId%7D%2Fdocuments%2F%7BdocumentId%7D%2Fdownload%2F%7BartifactName%7D) |

## Tags — 4/4

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/tags` | `client.tags.list(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ftags) |
| `POST` | `/v1/accounts/{accountId}/tags` | `client.tags.create(payload, accountId?, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ftags) |
| `PUT` | `/v1/accounts/{accountId}/tags/{tagId}` | `client.tags.update(tagId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ftags%2F%7BtagId%7D) |
| `DELETE` | `/v1/accounts/{accountId}/tags/{tagId}` | `client.tags.delete(tagId, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ftags%2F%7BtagId%7D) |

## Teams — 12/12

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/teams` | `client.teams.list(accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fteams) |
| `POST` | `/v1/accounts/{accountId}/teams` | `client.teams.create(payload, accountId?, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fteams) |
| `PUT` | `/v1/accounts/{accountId}/teams/{teamId}` | `client.teams.update(teamId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fteams%2F%7BteamId%7D) |
| `DELETE` | `/v1/accounts/{accountId}/teams/{teamId}` | `client.teams.delete(teamId, options?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fteams%2F%7BteamId%7D) |
| `POST` | `/v1/accounts/{accountId}/teams/{teamId}/members` | `client.teams.addMembers(teamId, userIds, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fteams%2F%7BteamId%7D%2Fmembers) |
| `DELETE` | `/v1/accounts/{accountId}/teams/{teamId}/members/{userId}` | `client.teams.removeMember(teamId, userId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fteams%2F%7BteamId%7D%2Fmembers%2F%7BuserId%7D) |
| `PUT` | `/v1/accounts/{accountId}/teams/{teamId}/move` | `client.teams.moveAll(teamId, targetTeamId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fteams%2F%7BteamId%7D%2Fmove) |
| `PUT` | `/v1/documents/{documentId}/team` | `client.teams.moveDocument(documentId, teamId)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fdocuments%2F%7BdocumentId%7D%2Fteam) |
| `PUT` | `/v1/accounts/{accountId}/envelopes/{envelopeId}/team` | `client.teams.moveEnvelope(envelopeId, teamId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fenvelopes%2F%7BenvelopeId%7D%2Fteam) |
| `PUT` | `/v1/accounts/{accountId}/templates/{templateId}/team` | `client.teams.moveTemplate(templateId, teamId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ftemplates%2F%7BtemplateId%7D%2Fteam) |
| `GET` | `/v1/accounts/{accountId}/members/{userId}/credentials` | `client.teams.getCredentialReach(userId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fmembers%2F%7BuserId%7D%2Fcredentials) |
| `PUT` | `/v1/accounts/{accountId}/members/{userId}/credentials` | `client.teams.setCredentialReach(userId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fmembers%2F%7BuserId%7D%2Fcredentials) |

## Templates — 1/1 official

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/templates` | `client.templates.list(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Ftemplates) |

Five additional routes are documented separately under
[Template compatibility routes](#template-compatibility-routes).

## Users — 6/6

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/users/self` | `client.users.getCurrent()` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fusers%2Fself) |
| `GET` | `/v1/users/self/stats` | `client.users.getStats(params?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fusers%2Fself%2Fstats) |
| `GET` | `/v1/users/self/notification-preferences` | `client.users.getNotificationPreferences()` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fusers%2Fself%2Fnotification-preferences) |
| `PUT` | `/v1/users/self/notification-preferences` | `client.users.updateNotificationPreferences(preferences)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fusers%2Fself%2Fnotification-preferences) |
| `GET` | `/v1/users/self/push-preferences` | `client.users.getPushPreferences()` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fusers%2Fself%2Fpush-preferences) |
| `PUT` | `/v1/users/self/push-preferences` | `client.users.updatePushPreferences(preferences)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Fusers%2Fself%2Fpush-preferences) |

## Webhooks — 15/15

| Method | Path | SDK method | Status |
| --- | --- | --- | --- |
| `GET` | `/v1/accounts/{accountId}/webhooks/subscriptions` | `client.webhooks.get(accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fsubscriptions) |
| `PUT` | `/v1/accounts/{accountId}/webhooks/subscriptions` | `client.webhooks.register(payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fsubscriptions) |
| `PUT` | `/v1/accounts/{accountId}/webhooks/inactivate` | `client.webhooks.inactivate(accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Finactivate) |
| `GET` | `/v1/webhooks/event-types` | `client.webhooks.listEventTypes()` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fwebhooks%2Fevent-types) |
| `GET` | `/v1/accounts/{accountId}/webhooks` | `client.webhooks.listDispatches(params?, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks) |
| `POST` | `/v1/accounts/{accountId}/webhooks/{historyId}/retry` | `client.webhooks.retryDispatch(historyId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2F%7BhistoryId%7D%2Fretry) |
| `GET` | `/v1/accounts/{accountId}/webhooks/endpoints` | `client.webhooks.listEndpoints(accountId?, params?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fendpoints) |
| `POST` | `/v1/accounts/{accountId}/webhooks/endpoints` | `client.webhooks.createEndpoint(payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fendpoints) |
| `DELETE` | `/v1/accounts/{accountId}/webhooks/endpoints` | `client.webhooks.deleteEndpointByUrl(url, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fendpoints) |
| `GET` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}` | `client.webhooks.getEndpoint(endpointId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fendpoints%2F%7BendpointId%7D) |
| `PUT` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}` | `client.webhooks.updateEndpoint(endpointId, payload, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=put&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fendpoints%2F%7BendpointId%7D) |
| `DELETE` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}` | `client.webhooks.deleteEndpoint(endpointId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=delete&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fendpoints%2F%7BendpointId%7D) |
| `GET` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}/secret` | `client.webhooks.getEndpointSecret(endpointId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fendpoints%2F%7BendpointId%7D%2Fsecret) |
| `POST` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}/secret/rotate` | `client.webhooks.rotateEndpointSecret(endpointId, accountId?, options?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fendpoints%2F%7BendpointId%7D%2Fsecret%2Frotate) |
| `POST` | `/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}/test` | `client.webhooks.testEndpoint(endpointId, accountId?)` | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=post&path=%2Fv1%2Faccounts%2F%7BaccountId%7D%2Fwebhooks%2Fendpoints%2F%7BendpointId%7D%2Ftest) |

## Template compatibility routes

These routes are available to existing integrations but do not appear in the
current OpenAPI path set. They are excluded from the official 175-operation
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
  `client.documents.getSigningProgress(documentId)` derive state from document details.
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
