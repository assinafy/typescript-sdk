export { AssinafyClient } from './client';
export type { ClientConfigInput } from './client';
export * from './types';
export * from './errors';
export { DocumentResource } from './resources/documents';
export type { DocumentUploadSource, IDocumentUploadOptions } from './resources/documents';
/** The API's hard 25 MB upload limit — check a file against it before uploading. */
export { MAX_UPLOAD_BYTES } from './resources/upload';
/** Standard list page size limit. The hidden document list accepts up to 100. */
export { MAX_LIST_PAGE_SIZE } from './utils';
export { SignerResource } from './resources/signers';
export { WorkspaceResource } from './resources/workspaces';
export type { AccountLogoUploadSource } from './resources/workspaces';
export {
    AssignmentResource,
    buildAssignmentPayload,
    DIGITAL_CERTIFICATE_REQUIRES_VIRTUAL_METHOD,
} from './resources/assignments';
export { WebhookResource, DEFAULT_WEBHOOK_EVENTS } from './resources/webhooks';
export { TemplateResource } from './resources/templates';
export { TagResource } from './resources/tags';
export { OAuthResource } from './resources/oauth';
export { FieldsResource } from './resources/fields';
export { SignerDocumentsResource } from './resources/signer-documents';
export { UserResource } from './resources/users';
export { ContractResource } from './resources/contracts';
export { RetentionResource } from './resources/retention';
export { EnvelopeResource } from './resources/envelopes';
export { EmbedResource } from './resources/embed';
export { ScheduledSendResource } from './resources/scheduled-sends';
export { TeamResource } from './resources/teams';
export { WebhookVerifier } from './support/webhook-verifier';
export type { WebhookHeaders } from './support/webhook-verifier';
/** Parsed `WWW-Authenticate` challenge exposed on {@link ApiError.challenge}. */
export type { IAuthenticateChallenge } from './support/headers';
/** Rate-limit headers exposed on {@link ApiError.rateLimit}. */
export type { IRateLimitInfo } from './support/headers';
export { parseWwwAuthenticate } from './support/headers';
/** User-Agent sent by every SDK HTTP transport. */
export { SDK_USER_AGENT } from './support/transport';
