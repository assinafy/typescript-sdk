# @assinafy/sdk

*[Leia em português](README.md) · English*

Official TypeScript SDK for the [Assinafy API](https://api.assinafy.com.br/v1/docs), with Node.js
and Bun support, complete types, and ESM/CJS builds.

The SDK maps all 175 operations in the published OpenAPI document (170 with methods; the embed
session exchange and four login/password routes belong to the Assinafy app), plus compatibility extensions
maintained by the API. The complete reference, including payloads, responses, errors, and examples
for every resource, is in the **[English manual](docs/README.en.md)**.

## Requirements

- Node.js 22+ or Bun 1.4.5
- HTTPS with TLS 1.2 or higher

## Installation

```bash
npm install @assinafy/sdk
# or
bun add @assinafy/sdk
```

## Quick start

```ts
import { AssinafyClient, type WebhookHeaders } from '@assinafy/sdk';

const client = new AssinafyClient({
  apiKey: process.env.ASSINAFY_API_KEY!,
  accountId: process.env.ASSINAFY_ACCOUNT_ID!,
  webhookSecret: process.env.ASSINAFY_WEBHOOK_SECRET!,
});

const result = await client.uploadAndRequestSignatures({
  source: { filePath: './contract.pdf' },
  signers: [
    {
      name: 'Example Signer',
      email: 'signer@example.com',
    },
  ],
  message: 'Please sign this contract',
});

// Store these IDs server-side. Run the handler when the webhook arrives.
const documentId = result.document.id;
const assignmentId = result.assignment.id;

async function downloadSigned(rawBody: Buffer, headers: WebhookHeaders) {
  const verifier = client.webhookVerifier;
  if (!verifier.verifySignature(rawBody, headers)) throw new Error('Invalid signature');
  const event = verifier.extractEvent(rawBody);
  if (event?.event !== 'document_ready' || event.object?.['id'] !== documentId) return;
  const document = await client.documents.details(documentId);
  if (document.status !== 'certificated') return;
  return client.documents.download(documentId);
}
```

Enable signed deliveries for `document_ready` and store the endpoint secret on the server.
Pass the raw body and headers to `downloadSigned`. Deduplicate deliveries by `webhook-id`
and save the returned PDF `Buffer` with the request IDs.

To delete only an unassigned draft, use `client.documents.delete(documentId, { unassigned_only: true })`.
An existing assignment stays active and the API returns `409 DocumentAssigned`.

The helper uploads the PDF, creates or reuses the signers, and requests their signatures. To
control each step independently, follow the [complete document flow](docs/README.en.md#document-lifecycle).

## Authentication

| Credential | Use |
| --- | --- |
| `apiKey` | Server-to-server automation in your own workspace; the user creates it in the Assinafy app |
| `token` | OAuth access token for a workspace connected to your application |
| No credential | Public reads, signer access codes, and OAuth endpoints |

```ts
const withApiKey = new AssinafyClient({
  apiKey: process.env.ASSINAFY_API_KEY!,
  accountId: process.env.ASSINAFY_ACCOUNT_ID!,
});

const withOAuth = new AssinafyClient({
  token: process.env.ASSINAFY_ACCESS_TOKEN!,
  accountId: process.env.ASSINAFY_ACCOUNT_ID!,
});
```

Applications connected to other people's workspaces must use OAuth 2.1 with PKCE S256. See the
[OAuth guide](docs/README.en.md#oauth-applications) for discovery, authorization, callback
validation, refresh-token rotation, and revocation.

## Configuration

| Option | Default | Purpose |
| --- | --- | --- |
| `apiKey` | — | `X-Api-Key` credential |
| `token` | — | `Authorization: Bearer` credential |
| `accountId` | — | Default workspace |
| `baseUrl` | `https://api.assinafy.com.br/v1` | API URL |
| `webhookSecret` | — | Standard Webhooks signature verification |
| `timeout` | `30000` | Timeout in milliseconds |
| `maxRetries` | `2` | Safe retries for HTTP 429 |
| `logger` | no-op | Optional logger |

The [configuration manual](docs/README.en.md#configuration) explains retries, rate limits, and
factories.

## Integration flow

1. Configure the client with an API key or complete the OAuth flow.
2. Create or find the signers.
3. Upload the PDF and wait for metadata processing.
4. Estimate the cost and create the assignment with the required verification and notification,
   or send several documents to the same signers at once with `client.envelopes`.
   For [approvals and signer changes](docs/README.en.md#approvals-and-signer-changes),
   include `approvers` or `allow_handoff` in the estimate and request.
5. Deliver the active participant's URL, or show the signing screen inside your app with `client.embed`, and
   authenticate webhooks before processing events.
6. Observe completion and download the signed document or certificate.
7. Track contract terms with `client.contracts`; defer a request with `client.scheduledSends`
   and monitor its `pending`, `sent` or `failed` state; cancel a document and keep it with
   `client.documents.cancel()`.
8. Split what each group sees with `client.teams` (Teams plan feature) and file documents or
   templates with `team_id` on upload. Use `teams.moveTemplate()` to change the team for future sends.

WhatsApp, ID-document and face biometrics, ICP-Brasil digital certificates, and per-account
`Bypass` verification have specific prerequisites; `workspaces.get(id, { expand:
'signing_features' })` reports which ones the plan enables. The SDK represents A1 and A3 as `DigitalCertificate`; the signer selects the medium
in their browser. See the [signing branches](docs/README.en.md#paid-signing-branches).

For a signer acting in two capacities, include the same contact ID and two distinct
`sign_as` values in both the estimate and the assignment. To require scrolling, set
`require_scroll_to_end: true` on creation. A custom signing page must read that
setting and wait for the signer to reach the end before confirming it.
Set `require_signature_image: true` to require a drawn or uploaded signature, and pass
`{ idempotencyKey }` to creation calls to retry safely after a lost response.
Set `hide_signers: true` to keep signers from learning about each other (paid plans).
See [assignment examples](docs/README.en.md#assignments).

## API resources

| Resource | Area |
| --- | --- |
| `client.documents` | Uploads, reads, artifacts, tags, watchers, cancellation, and template creation |
| `client.signers` | Signer registration, lookup, and updates |
| `client.assignments` | Requests, estimates, approvals, signer replacement, reminders, notifications and identity review |
| `client.envelopes` | Several documents to the same signers, one invitation and one charge |
| `client.embed` | Embed origins and single-use sessions for in-app signing |
| `client.scheduledSends` | Deferred assignments and envelopes |
| `client.teams` | Teams, members, document, envelope and template filing, and credential reach |
| [`client.retention`](docs/README.en.md#document-retention) | Owner settings, permanent exemptions, hidden documents and restoration |
| `client.contracts` | Terms, families, renewals, and contract termination |
| `client.templates`, `client.tags`, `client.fields` | Reusable content and fields |
| `client.workspaces`, `client.users` | Workspace, account identity, branding, usage, notification policy, and preferences |
| `client.oauth` | OAuth 2.1 authorization, tokens, and user info |
| `client.webhooks`, `client.webhookVerifier` | Endpoints, deliveries, and event authentication |
| `client.signerDocuments` | Signer access, approval, handoff, language and reminder preferences |

See the [resource reference](docs/README.en.md#resource-reference) and the
[operation-by-operation map](docs/API_COVERAGE.md). The TypeScript declarations and JSDoc shipped
with the package document the complete payloads.

## Documentation

- [Manual completo em português](docs/README.md)
- [Complete manual in English](docs/README.en.md)
- [API coverage](docs/API_COVERAGE.md)
- [Compatibility notes](docs/COMPATIBILITY.md)
- [Release process](docs/RELEASING.md)
- [Official API documentation](https://api.assinafy.com.br/v1/docs)

## Development

```bash
bun install --frozen-lockfile
bun run verify
bun run audit
bun run audit:api
```

`bun run verify` runs type checks, lint, tests, coverage, build, and package validation.

## License

Distributed under the [MIT License](LICENSE).
