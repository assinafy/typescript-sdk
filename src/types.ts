/** Document lifecycle states emitted by the API. */
export type DocumentStatus =
    | 'uploading'
    | 'uploaded'
    | 'metadata_processing'
    | 'metadata_ready'
    | 'pending_signature'
    | 'pending_identity_review'
    | 'expired'
    | 'certificating'
    | 'certificated'
    | 'rejected_by_signer'
    | 'rejected_by_user'
    | 'failed';

/** Artifact names available for document download. */
export type DocumentArtifactName =
    | 'original'
    | 'certificated'
    | 'certificate-page'
    | 'pades'
    | 'bundle';

/** Server-defined signature image category, with known values suggested. */
export type SignatureImageType = 'signature' | 'initial' | AnyString;

/**
 * Any string, while keeping editor autocomplete for the literals it is unioned
 * with.
 *
 * `'Email' | 'Whatsapp' | string` collapses to plain `string`, so the literals
 * vanish from autocomplete. `'Email' | 'Whatsapp' | AnyString` keeps them
 * suggested while staying assignable from any string, so a value the API adds
 * later still type-checks.
 *
 * This deliberately does **not** reject unknown strings — these fields carry
 * server-controlled vocabularies, so forward-compatibility is worth more than
 * rejecting a typo at compile time.
 */
export type AnyString = string & {};

/** Assignment methods supported by the API. */
export type AssignmentMethod = 'virtual' | 'collect';

/**
 * How a signer proves who they are before signing.
 *
 * | Value | How the signer is verified | Requirements | Cost per signer |
 * | --- | --- | --- | --- |
 * | `Email` | One-time code sent by e-mail (the default). | An `email`. | 0 credits |
 * | `Whatsapp` | One-time code sent over WhatsApp. | A `whatsapp_phone_number`; paid plan. | Use the current cost estimate |
 * | `DigitalCertificate` | The signer signs with their own ICP-Brasil certificate — **A1** (software, a file on the machine) or **A3** (hardware, a token or smartcard) — through the Web PKI browser extension, producing a qualified PAdES signature. | `method: 'virtual'`; Digital Certificate feature (Standard/Pro); `government_id`; the signer must be alone in their signing step. | Use the current cost estimate |
 * | `IdDocumentFaceMatchBasic` | Hosted identity-document and face verification, with explicit biometric consent. | ID Document + Face Match feature; valid CPF in `government_id`; account approval for any `InReview` result before certification. | Use cost estimation for current pricing. |
 * | `Bypass` | No verification code. Enabled per account by Assinafy (`signing_features.VerificationBypass`); typically for `embedded` signers your app has already authenticated. | The Verification Bypass feature (`403 PlanRestricted` otherwise). | Notification only. |
 *
 * A1 and A3 are certificate *media*, chosen by the signer in their browser at
 * signing time. The API models both as the single `DigitalCertificate` value —
 * there is no separate `A1`/`A3` field to send, and the resulting PAdES
 * signature is qualified either way.
 *
 * Verification is coupled to {@link AssignmentNotificationMethod}: the
 * verification code travels on the notification channel, so `Email` pairs only
 * with `Email` and `Whatsapp` only with `Whatsapp`. `DigitalCertificate`
 * and `IdDocumentFaceMatchBasic` carry no OTP and may be announced over either
 * channel; those and `Bypass` may also use the `Bypass` notification, which
 * sends no invitation. The SDK rejects an invalid pairing before the request; the API
 * answers `400`. `embedded` signers use `Email`, `Whatsapp` or `Bypass`.
 *
 * Send neither field to get `Email`/`Email`; send one and the other is
 * inferred from it. An empty notification list also requests inference.
 */
export type AssignmentVerificationMethod =
    | 'Email'
    | 'Whatsapp'
    | 'DigitalCertificate'
    | 'IdDocumentFaceMatchBasic'
    | 'Bypass';

/** Provider session state; `InReview` permits signing but holds certification. */
export type IdentityVerificationStatus =
    | 'Pending'
    | 'InReview'
    | 'Approved'
    | 'Declined'
    | 'Expired'
    | 'Abandoned';

/** Evidence names accepted by the account review image endpoint. */
export type IdentityVerificationImageName = 'document_front' | 'document_back' | 'document_pdf' | 'face';

/** Signer-facing identity verification state, including an optional live capture link. */
export interface ISignerIdentityVerification {
    /** True before a session exists or when the last session is Expired. */
    can_start: boolean;
    status: IdentityVerificationStatus | AnyString | null;
    /** Bearer link: preserve its fragment, never log it or persist it in browser storage. */
    url: string | null;
    /** Capture-link expiry, not a deadline for processing or account review. */
    expires_at: string | null;
    completed_at: string | null;
}

/** Explicit biometric-processing consent; never infer it from another action. */
export interface IStartIdentityVerificationPayload {
    consent: true;
}

/** A newly opened identity verification provider session. */
export interface ISignerIdentityVerificationSession {
    id: string;
    /** Open as-is, including any fragment; treat it as a credential. */
    url: string;
    expires_at: string | null;
}

/** Account review decision. Rejection cancels the document and notifies its recipients. */
export interface IReviewIdentityVerificationPayload {
    decision: 'Approved' | 'Rejected';
    /** Up to 2000 characters; recorded in activity and sent to the provider, hidden from signers. */
    note?: string | null;
}

/** Account-visible identity review summary; contains no image bytes or biometrics. */
export interface ISignerIdentityReview {
    id: string;
    status: IdentityVerificationStatus | AnyString;
    /** @deprecated No longer returned: which service checked the identity is not exposed. */
    provider?: 'AssinafyVerify' | AnyString;
    verification_method: 'IdDocumentFaceMatchBasic' | AnyString;
    reason_codes: Array<{ code: string; description: string }>;
    evidence_available: boolean;
    expected: { name: string | null; cpf: string | null } | null;
    document: { type: string | null; name: string | null; cpf: string | null } | null;
    matches: { cpf: boolean | null; name: number | null; birth_date: boolean | null } | null;
    checks: Array<{ name: string; result: string; score: number | null; reasons: string[] }>;
    /** Evidence available only while `InReview`; empty after the decision. */
    images: IdentityVerificationImageName[];
    ruleset_version: string | null;
    evidence_sha256: string | null;
    reviewed_by: { id: string; name: string } | null;
    reviewed_at: string | null;
    review_note: string | null;
    completed_at: string | null;
}

/**
 * How the signing invitation reaches the signer. Exactly one per signer.
 *
 * | Value | Requirements | Cost per signer |
 * | --- | --- | --- |
 * | `Email` | An `email`. | 0 credits |
 * | `Whatsapp` | A `whatsapp_phone_number`; paid plan. | Use the current cost estimate |
 * | `Bypass` | Sends nothing; with `Bypass`, `DigitalCertificate` or `IdDocumentFaceMatchBasic` verification. Your app delivers the link, e.g. an embed session. | — |
 *
 * Notifications are charged when the assignment is created and again on every
 * resend. See {@link AssignmentVerificationMethod} for the pairing rules.
 */
export type AssignmentNotificationMethod = 'Email' | 'Whatsapp' | 'Bypass';

/** Minimal logger contract (compatible with console, pino, winston, etc.). */
export interface Logger {
    debug: (message: string, context?: Record<string, unknown>) => void;
    info: (message: string, context?: Record<string, unknown>) => void;
    warn: (message: string, context?: Record<string, unknown>) => void;
    error: (message: string, context?: Record<string, unknown>) => void;
}

/** Client configuration options. */
export interface AssinafyClientOptions {
    /** Assinafy API key. Preferred authentication method (sends `X-Api-Key` header). */
    apiKey?: string;
    /**
     * Access token. If provided (and `apiKey` is not), the client will send
     * `Authorization: Bearer <token>` instead.
     */
    token?: string;
    /** Default account (workspace) ID applied to account-scoped endpoints. */
    accountId?: string;
    /**
     * Override the API base URL. Defaults to https://api.assinafy.com.br/v1.
     * Must be absolute HTTP(S) without credentials, a query, or a fragment.
     */
    baseUrl?: string;
    /**
     * Webhook endpoint signing secret (`whsec_…`, from
     * `webhooks.getEndpointSecret()`). Enables
     * `webhookVerifier.verifySignature()`.
     */
    webhookSecret?: string;
    /** Request timeout in milliseconds. Defaults to 30_000. */
    timeout?: number;
    /**
     * Max automatic retries on HTTP 429 (rate limit), honoring `Retry-After`.
     * Automatic retries are limited to replay-safe GET, HEAD, OPTIONS, and
     * DELETE requests. `GET /sign` is excluded because it records a signer
     * view. An explicit `Idempotency-Key` opts POST requests into SDK replay;
     * callers must confirm server-side deduplication for the target route.
     * Defaults to `2`. Set to `0` to disable retrying.
     */
    maxRetries?: number;
    /** Optional logger. Defaults to a no-op logger. */
    logger?: Logger;
}

/**
 * Payload for creating a signer.
 *
 * The official schema requires only `full_name`. Contact fields are optional;
 * name-only signers cannot receive a signing notification until updated.
 */
export interface ICreateSignerPayload {
    full_name: string;
    email?: string | null;
    whatsapp_phone_number?: string | null;
    /** Compatibility alias normalized to `whatsapp_phone_number` before sending. */
    phone?: string;
    /** Compatibility input the API ignores; use `government_id`. Non-digits are stripped. */
    cpf?: string;
    /**
     * CPF (11 digits) or CNPJ (14 characters, letters allowed). Sent as given;
     * the API strips formatting and returns the normalized value.
     */
    government_id?: string | null;
}

/** Options of a creation route that deduplicates retries. */
export interface IIdempotencyOptions {
    /** New for each item you mean to create; a retry with the same key returns the first one. */
    idempotencyKey?: string;
}

/** Payload for updating a signer. */
export interface IUpdateSignerPayload {
    /** Cannot be cleared. */
    full_name?: string;
    /** `null` or `''` clears it. */
    email?: string | null;
    /** `null` or `''` clears it (stored as `null`). */
    whatsapp_phone_number?: string | null;
    /** Compatibility alias normalized to `whatsapp_phone_number` before sending. */
    phone?: string | null;
    /** Compatibility input the API ignores; use `government_id`. Non-digits are stripped. */
    cpf?: string;
    /**
     * CPF (11 digits) or CNPJ (14 characters, letters allowed). Sent as given;
     * the API strips formatting and returns the normalized value. `null` or `''`
     * clears it.
     */
    government_id?: string | null;
    /**
     * With a new email or WhatsApp number, also replace the links already sent
     * to the old one that open with no code to type, except those of a request the
     * signer already finished. Not while clearing it.
     */
    cancel_previous_links?: boolean | null;
}

/** Signer object as returned by the API. */
export interface ISigner {
    resource?: string;
    id: string;
    full_name: string;
    email: string | null;
    whatsapp_phone_number?: string | null;
    /**
     * Accepted on create/update payloads but **never echoed back** on any signer
     * response — present here only so response objects stay assignable from inputs.
     */
    cpf?: string | null;
    /** Normalized CPF or CNPJ, e.g. `'39053344705'` or `'12ABC34501DE35'`. */
    government_id?: string | null;
    has_accepted_terms?: boolean;
    /** Only returned by `GET /signers/self`. */
    has_signature?: boolean;
    /** Only returned by `GET /signers/self`. */
    has_initial?: boolean;
    /** Only returned by `GET /signers/self`. */
    is_signature_reusable?: boolean;
    /** Language of the signing page and messages; `null` until chosen. */
    language?: SignerLanguage | null;
}

/**
 * Language of the signing page and of the messages a signer or user receives:
 * `pt-BR` or `en` as documented; open, since the API may return another
 * language it supports.
 */
export type SignerLanguage = 'pt-BR' | 'en' | AnyString;

/** Signer profile returned by the signer-code-authenticated `GET /signers/self`. */
export interface ISignerSelf extends ISigner {
    /** Available before verification so the signing UI can select OTP, certificate or identity capture. */
    verification_method?: AssignmentVerificationMethod | AnyString;
    /** Optional for compatibility with API versions that omit this field. */
    has_signature?: boolean;
    /** Optional for compatibility with API versions that omit this field. */
    has_initial?: boolean;
    /** Optional for compatibility with API versions that omit this field. */
    is_signature_reusable?: boolean;
}

/** Official identity fields accepted by the signer `confirm-data` operation. */
export interface IConfirmSignerDataPayload {
    /**
     * Required when the signer is verified or notified by e-mail. Saved when
     * the signer has none; otherwise it must be theirs.
     */
    email?: string;
    /**
     * Required when the signer is verified or notified by WhatsApp (E.164).
     * Saved when the signer has none; otherwise it must be theirs.
     */
    whatsapp_phone_number?: string;
    /**
     * Accept terms atomically with the confirmation. Required before opening a
     * DigitalCertificate assignment unless `acceptTerms()` was called.
     */
    has_accepted_terms?: boolean;
    /** @deprecated Ignored by production; read only by older API versions. */
    full_name?: string;
    /** @deprecated Ignored by production; read only by older API versions. */
    government_id?: string;
}

/** Options for uploading a signature image (PNG or JPEG). */
export interface IUploadSignatureOptions {
    imageType?: SignatureImageType;
    /** Raw image media type; defaults to image/png. */
    contentType?: 'image/png' | 'image/jpeg';
    /**
     * Mark the signer's stored image reusable on future documents. The upload
     * always replaces the stored image of that type; omitting `reuse` leaves
     * the flag as it was.
     */
    reuse?: boolean;
}

/** Signer returned after create or update. */
export type ICreateSignerResponse = ISigner;

/** Pagination metadata extracted from `X-Pagination-*` response headers. */
export interface PaginationMeta {
    current_page?: number;
    last_page?: number;
    per_page?: number;
    total?: number;
}

/** Shape returned by every paginated list call in the SDK. */
export interface PaginatedResult<T> {
    data: T[];
    meta?: PaginationMeta;
}


/** Paginated signer-list response. */
export type ISignerListResponse = PaginatedResult<ISigner>;

/** Sender-stated capacity printed on the certificate page; it does not change verification. */
export type SignerCapacity =
    | 'Sign' | 'Approve' | 'Acknowledge' | 'Party' | 'Witness' | 'Intervening' | 'Receipt'
    | 'IssuerEndorserGuarantor' | 'IssuerEndorserGuarantorSurety' | 'Surety' | 'PartySurety'
    | 'JointDebtor' | 'PartyJointDebtor' | 'ContractingParty' | 'ContractedParty'
    | 'Landlord' | 'Tenant' | 'Buyer' | 'Seller' | 'AttorneyInFact' | 'LegalRepresentative'
    | 'Employer' | 'Employee';

/** Capacity stated by the sender; returned separately from the assignment. */
export interface ISignerCapacity {
    signer_id: string;
    sign_as: SignerCapacity | AnyString;
}

/** Signer reference accepted by the assignment endpoints. */
export type SignerReference =
    | string
    | {
          id?: string;
          signer_id?: string;
          /** `DigitalCertificate` is valid only when the assignment method is `virtual`. */
          verification_method?: AssignmentVerificationMethod;
          notification_methods?: AssignmentNotificationMethod[];
          /** Capacity printed on the certificate; omitted or null means plain signing. */
          sign_as?: SignerCapacity | null;
          /**
           * Sign inside your app through `embed.createSession()`: the signer gets
           * no link in `signing_urls`. Needs the Embed feature and `Email`,
           * `Whatsapp` or `Bypass` verification.
           */
          embedded?: boolean;
          /**
           * Positive integer controlling signing order. Signers sharing a step
           * sign in parallel; a step is activated (and its signers notified)
           * only after every signer in the previous step has signed. If supplied
           * for one signer it must be supplied for all, forming a contiguous
           * sequence starting at 1.
           */
          step?: number;
      };

/** Automatic e-mail reminder cadence selected when a request is created. */
export type AutomaticReminderFrequency = 'daily' | 'weekly';

/** A workspace contact who reviews the document without signing it. */
export interface IAssignmentApprover {
    id: string;
    /** Defaults to Email. The same channel carries the invitation. */
    verification_method?: 'Email' | 'Whatsapp';
}

/** Keep the signers of a request from learning about each other. */
export interface IHiddenSignersOptions {
    /** Paid plans. Hide the signers from each other. Not with a `DigitalCertificate` signer. */
    hide_signers?: boolean | null;
    /** Only with `hide_signers: true`: do not tell signers how many they are. */
    hide_signer_count?: boolean | null;
}

interface IAssignmentWorkflow extends IHiddenSignersOptions {
    /** Paid plans. All reviewers must approve before the first signing step. */
    approvers?: IAssignmentApprover[];
    /** Permit one transfer by a verified Email or Whatsapp signer. Null or omission: no. */
    allow_handoff?: boolean | null;
}

/** Payload for creating an assignment. */
export interface ICreateAssignmentPayload extends IAssignmentWorkflow {
    method?: AssignmentMethod;
    /**
     * List of signers. Each entry may be a signer id string, or an object with
     * `id` / `signer_id`.
     *
     * The SDK normalises them to the docs-sanctioned `signers: [{ ... }]`
     * shape before sending.
     */
    signers?: SignerReference[];
    /** Compatibility alias rewritten by the SDK to the official `signers` field. */
    signer_ids?: string[];
    /** Camel-case legacy alias used by the quick-start docs. */
    signerIds?: string[];
    message?: string;
    /**
     * Deadline: an ISO-8601 date (23:59 UTC that day) or date-time (UTC
     * without an offset), or Unix seconds. `null`, `0`, `''` or omission: no deadline.
     */
    expires_at?: string | number | null;
    /**
     * IDs of contacts with email addresses who receive a signed copy.
     * Sent on the wire as `copy_receiver_ids`, the field the
     * API reads; the response lists them as `copy_receivers`.
     */
    copy_receivers?: string[];
    /** Automatic e-mail reminders; `null` or omission disables them. */
    reminder?: AutomaticReminderFrequency | null;
    /** Require each signer to scroll to the end before signing. */
    require_scroll_to_end?: boolean | null;
    /**
     * Require each signer to have a stored signature image before signing
     * (`400 SignatureMissing` until then). Certificate signers and approvers need none.
     */
    require_signature_image?: boolean | null;
    /** Field placement entries used when `method` is `collect`. */
    entries?: IAssignmentEntry[];
    /**
     * Refuse with `409 CreditCeilingExceeded`, creating and charging nothing,
     * above this many credits; `null` sets no ceiling.
     */
    max_total_credits?: number | null;
}

/**
 * Field rectangle used by collect assignments. Coordinates are pixels in the
 * API's 150-DPI page image, measured from the upper-left corner.
 */
export interface IDisplaySettings {
    left: number;
    top: number;
    width: number;
    height: number;
    fontSize: number;
    fontFamily?: string;
    backgroundColor?: string;
}

/**
 * Where a stored field sits on its page: the {@link IDisplaySettings} it was sent
 * with, whose numbers come back as text when they were sent as text. An empty array,
 * empty text or `null` marks an item with no place on a page, as in a `virtual` assignment.
 */
export type AssignmentDisplaySettings =
    | {
        [K in keyof IDisplaySettings]?: IDisplaySettings[K] extends number ? number | string : string;
    }
    | []
    | string
    | null;

/** What a signer gave a field. Only a `signature` or `initial` can hold a list or an object. */
export type FieldValue = string | number | boolean | null | FieldValue[] | { [key: string]: FieldValue };

/**
 * A field-placement entry for a `collect`-method assignment: one page and the
 * per-signer fields positioned on it.
 */
export interface IAssignmentEntry {
    page_id: string;
    fields: Array<{
        signer_id: string;
        field_id: string;
        /** For a contact signing in two capacities, assign each field to one of their two capacities. */
        sign_as?: SignerCapacity;
        /** Rectangle and presentation metadata for this field. */
        display_settings?: IDisplaySettings;
        /**
         * The field's name on this document, up to 255 characters without HTML. Null
         * or omission keeps its own. Not used for signature, initial or signatureDate fields.
         */
        field_name?: string | null;
        /** Whether this document needs the value. Null or omission keeps the field's own setting. */
        field_required?: boolean | null;
    }>;
}

/** Channel descriptor accepted by assignment cost estimation. `DigitalCertificate` requires `method: 'virtual'`. */
export interface IAssignmentCostSigner {
    /** Use the same contact ID on both capacities to price the signer once. */
    id?: string;
    embedded?: boolean;
    verification_method?: AssignmentVerificationMethod;
    notification_methods?: AssignmentNotificationMethod[];
    /** Two distinct explicit capacities with matching settings count as one signer for the same ID. */
    sign_as?: SignerCapacity | null;
    /** The signer's signing step at creation; each `DigitalCertificate` signer needs its own. */
    step?: number;
}

/**
 * Official request body for
 * `POST /documents/{documentId}/assignments/estimate-cost`.
 */
export interface IEstimateAssignmentCostPayload extends IAssignmentWorkflow {
    method?: AssignmentMethod;
    /**
     * Required for both methods — the API rejects an estimate without it, and
     * per-signer `verification_method` is what the estimate prices. `{}` prices
     * the default Email channel.
     */
    signers: IAssignmentCostSigner[];
    /** Optional, except for a contact listed twice on a `collect` request. */
    entries?: IAssignmentEntry[];
}

/** A signer as embedded inside an assignment (richer than the bare {@link ISigner}). */
export interface IAssignmentSigner extends ISigner {
    /** `InReview` requires an account decision before document certification. */
    identity_verification_status?: IdentityVerificationStatus | AnyString | null;
    /** Only present in account-owner contexts; omitted from signer-code responses. */
    completed?: boolean | null;
    /** Optional because some API versions omit notification history. */
    notification_history?: INotificationHistoryEntry[] | null;
    /** Server-controlled response value; request payloads use the strict request enum. */
    verification_method: AssignmentVerificationMethod | AnyString | null;
    /** Server-controlled response values; request payloads use the strict request enum. */
    notification_methods: Array<AssignmentNotificationMethod | AnyString> | null;
    /** 1-based signing order. See {@link SignerReference.step}. */
    step: number | null;
    notified: boolean | null;
}

/** Per-channel notification delivery history embedded in an assignment signer. */
export interface INotificationHistoryEntry {
    event: string;
    /** Furthest delivery stage: `opened` means the e-mail was opened/clicked or the WhatsApp message read. */
    status: 'sent' | 'delivered' | 'opened' | 'failed' | AnyString;
    /** Set only when `status` is `failed`. */
    error_code:
        | 'MailboxFull'
        | 'AddressNotFound'
        | 'AddressSuppressed'
        | 'ContentRejected'
        | 'MarkedAsSpam'
        | 'NotOnWhatsapp'
        | 'RecipientRestricted'
        | 'NotSent'
        | 'Unknown'
        | AnyString
        | null;
    error_message: string | null;
    sent_at: string | null;
    failed_at: string | null;
}

/** Delivery timestamps returned by `assignments.getNotificationHistory()`. */
export interface ISignerNotificationHistory {
    signer_id: string;
    notification_history: Array<INotificationHistoryEntry & {
        delivered_at: string | null;
        /** A delivery-provider hint, not proof that a person read the message. */
        opened_at: string | null;
    }>;
}

/** A queued assignment or envelope; creation itself sends and charges nothing. */
export interface IScheduledSend {
    resource?: string;
    id: string;
    type: 'assignment' | 'envelope';
    document_ids: string[];
    status: 'pending' | 'processing' | 'sent' | 'cancelled' | 'failed';
    /** The scheduled time; it stays as scheduled when the send is postponed. */
    send_at: string;
    /**
     * When a `pending` send postponed by the free plan's daily signer e-mail
     * limit is tried again; `null` for a send never held back.
     */
    next_attempt_at: string | null;
    assignment_id: string | null;
    envelope_id: string | null;
    /** Why it was not sent, once `failed` (Portuguese text, not a code). */
    failure_reason: string | null;
    created_at: string;
    processed_at: string | null;
}

/** An assignment request plus a send time from one hour to 90 days ahead. */
export interface IScheduleAssignmentPayload extends ICreateAssignmentPayload {
    /** ISO date-time (no offset means UTC) or Unix seconds. */
    send_at: string | number;
}

/** An envelope request plus its deferred send time. No Idempotency-Key is supported. */
export interface IScheduleEnvelopePayload extends ICreateEnvelopePayload {
    /** ISO date-time (no offset means UTC) or Unix seconds, one hour to 90 days ahead. */
    send_at: string | number;
}

/** Filters for scheduled sends; listing requires both documents:read and documents:write for OAuth apps. */
export interface IScheduledSendListParams extends Pick<IListParams, 'page' | 'per-page' | 'per_page'> {
    document_id?: string;
}

/** A placed field/item within an assignment (one row per signer × field). */
export interface IAssignmentItem {
    id: string;
    page: {
        id: string;
        number: number;
        height: number;
        width: number;
        download_url: string;
    } | null;
    /** Signer responsible for the item; `null` once their contact is deleted. */
    signer: ISigner | null;
    field: IFieldDefinition | null;
    /** Name this document gave the field, already in `field.name`; `null` when it has its own. */
    field_name?: string | null;
    display_settings?: AssignmentDisplaySettings;
    /**
     * Captured value, `null` until completed: text for most fields, a boolean for a
     * `checkbox`, a number when sent as one, and `SIGNED` for a `virtual` signature.
     */
    value: FieldValue;
    completed?: boolean;
    [key: string]: unknown;
}

/** Per-signer browser URL returned with a created assignment. */
export interface ISigningUrl {
    signer_id: string;
    /** `null` for an embedded signer (mint `embed.createSession()`) and a WhatsApp-only signer. */
    url: string | null;
    /** Whether the signer was created with `embedded: true`. */
    embedded?: boolean;
}

/** Assignment object as returned by the API. */
export interface IAssignment {
    resource?: string;
    id: string;
    /** The document this assignment belongs to; null only after document deletion. */
    document_id?: string | null;
    created_at?: string;
    /** `null` once the sending user deleted their account. */
    sender_email?: string | null;
    method: AssignmentMethod;
    expires_at?: string | null;
    /** Compatibility extension; absent from the OpenAPI Assignment schema. */
    expiration?: string;
    message?: string | null;
    signers: IAssignmentSigner[];
    /** Present only when sent with `hide_signers`: a signer's code reads only their own entries. */
    hide_signers?: true;
    /** Present only when sent with `hide_signer_count`. */
    hide_signer_count?: true;
    /** Contacts who receive a signed copy. */
    copy_receivers?: ISigner[];
    items?: IAssignmentItem[];
    summary?: {
        signer_count: number;
        completed_count: number;
        signers: Array<ISigner & { completed?: boolean }>;
    };
    /** Links for the active step. Reviewers receive the first links when approval is required. */
    signing_urls?: ISigningUrl[];
}

/** Assignment returned after requesting signatures. */
export type ICreateAssignmentResponse = IAssignment;

/** Acknowledgement returned after resending a signature notification. */
export interface IResendEmailResponse {
    is_sent: boolean;
    document_id: string;
    signer_id: string;
}

/**
 * Credit/document cost estimate returned by `assignments.estimateCost` and
 * `documents.estimateCostFromTemplate`.
 */
export interface ICostEstimate {
    documents: number;
    credits: number;
    needs_extra_document: boolean;
    extra_document_cost: number;
    total_credits: number;
    breakdown: Array<{
        code: string;
        name: string;
        cost: number;
        quantity?: number;
        unit_cost?: number;
    }>;
    /** `null` when the account's documents are not limited. */
    document_balance: number | null;
    /** `null` when the account's credits are not limited. */
    credit_balance: number | null;
    has_sufficient_resources: boolean;
    /** `null` when the operation can proceed; otherwise the documented reason code. */
    blocking_reason:
        | 'PendingPayment'
        | 'InsufficientDocuments'
        | 'InsufficientCredits'
        | null;
    message: string | null;
}

/**
 * Reminder cost returned by `assignments.estimateResendCost()` and
 * `envelopes.estimateResendCost()` (`ResendCostEstimate`): `total`, not
 * `total_credits`.
 */
export interface IResendCostEstimate {
    total: number;
    breakdown: Array<{ code: string; name: string; cost: number }>;
    /** `null` when the account's credits are not limited. */
    credit_balance: number | null;
    has_sufficient_credits: boolean;
}

/** Webhook payload envelope. */
export interface IWebhookPayload {
    /** Activity ID. To deduplicate retries prefer the `webhook-id` header, unique per endpoint. */
    id?: number;
    event?: WebhookDeliveryEventType | AnyString;
    /** @deprecated Part of a legacy envelope the API never sends; read `event`. */
    type?: string;
    message?: string | null;
    /** Event parameters. An event without any can carry `[]` or `null`. */
    payload?: Record<string, unknown> | [] | null;
    /** Who made the request; `null` for system events. */
    origin?: IRequestOrigin | null;
    /**
     * Unix timestamp in seconds on a delivery. The delivery-history
     * endpoints return the stored payload with every `*_at` as an ISO string.
     */
    created_at?: number;
    /** Who acted: a `User`, `Signer`, `Account` or, for events nobody triggered, the `Document`. */
    subject?: Record<string, unknown>;
    object?: Record<string, unknown>;
    account_id?: string;
    /** @deprecated Part of a legacy envelope the API never sends; read `object`. */
    data?: {
        document_uuid?: string;
        document_id?: string;
        [key: string]: unknown;
    };
    [key: string]: unknown;
}

/**
 * Event names a delivery can carry: every subscribable {@link WebhookEventType}
 * plus `webhook_test`, sent only by `webhooks.testEndpoint()` and never subscribable.
 */
export type WebhookDeliveryEventType = WebhookEventType | 'webhook_test';

/** Known webhook event names. */
export type WebhookEventType =
    | 'document_uploaded'
    | 'document_metadata_ready'
    | 'document_prepared'
    | 'assignment_created'
    | 'document_approved'
    | 'approval_rejected'
    | 'signer_handoff'
    | 'signer_replaced'
    | 'document_ready'
    | 'signature_requested'
    | 'signature_reminder_sent'
    | 'signature_request_delivery_failed'
    | 'signature_request_delivered'
    | 'signature_request_opened'
    | 'signer_created'
    | 'signer_email_verified'
    | 'signer_whatsapp_verified'
    | 'signer_data_confirmed'
    | 'signer_viewed_document'
    | 'signer_identity_verified'
    | 'signer_identity_verification_failed'
    | 'signer_identity_review_required'
    | 'signer_identity_review_approved'
    | 'signer_identity_review_rejected'
    | 'signer_signed_document'
    | 'signer_rejected_document'
    | 'user_rejected_document'
    | 'document_expiring'
    | 'document_expired'
    | 'document_processing_failed'
    | 'template_created'
    | 'template_processed'
    | 'template_processing_failed'
    | 'document_contract_updated'
    | 'document_contract_renewal_notice'
    | 'document_contract_expiring'
    | 'document_contract_expired'
    | 'document_contract_renewed'
    | 'document_contract_terminated'
    | 'document_contract_amended'
    | 'document_contract_amendment_updated';

/** Workspace retention period in calendar months. */
export type DocumentRetentionPeriod = 'P3M' | 'P6M' | 'P12M' | 'P24M' | 'P60M';

export interface IDocumentRetentionSetting {
    /** Null disables new retention notices. */
    period: DocumentRetentionPeriod | null;
}

export interface IDocumentRetention {
    /** Announced hiding date (YYYY-MM-DD), or null if none. */
    deletes_on: string | null;
    /** Permanently exempt from retention. */
    kept: boolean;
}

export interface IHiddenDocument {
    id: string;
    name: string | null;
    /** Calendar day the document was hidden. */
    hidden_on: string;
    /** Scheduled erasure date, subject to plan eligibility. */
    erases_on: string;
}

/** Document listing item (paginated). */
export interface IDocumentListItem {
    /** Search expansion only. Everyone signed but certification has yet to start. */
    awaiting_certification?: boolean;
    /** Signer-code list only. Whether this code satisfies this document's pre-read checks. */
    is_readable?: boolean;
    id: string;
    name: string;
    status: DocumentStatus | AnyString;
    account_id?: string;
    template_id?: string | null;
    /** Artifact download URLs keyed by name (`original`, `thumbnail`, …). */
    artifacts?: IDocumentUploadResponse['artifacts'];
    /** Public signing-portal URL for the document. */
    signing_url?: string;
    pages?: IDocumentUploadResponse['pages'];
    assignment?: IAssignment | null;
    decline_reason?: string | null;
    declined_by?: ISigner | null;
    /** Tags attached to the document (inline `{ id, name, color }` shape). */
    tags?: IInlineTag[];
    /** Code printed on the certificate page; `null` until `certificated`. */
    verification_code?: string | null;
    /** Public verification page; `null` until `certificated`. */
    verification_url?: string | null;
    /** Team the document is filed under; `null` when the whole workspace sees it. */
    team_id?: string | null;
    created_at: string;
    updated_at?: string;
    is_closed?: boolean;
}

/** Paginated document-list/search response. */
export type IDocumentListResponse = PaginatedResult<IDocumentListItem>;

/** Lifecycle state of contract terms tracked on a document. */
export type DocumentContractStatus = 'draft' | 'active' | 'expired' | 'terminated';

/** How a signed instrument changes its parent contract. */
export type DocumentContractRelationType = 'amendment' | 'renewal' | 'termination';

/** External-system identifier attached to contract terms. */
export interface IDocumentContractExternalReference {
    system: string;
    id: string;
}

/** Contract terms tracked on one workspace document. */
export interface IDocumentContract {
    resource?: 'document_contract' | AnyString;
    document_id: string;
    status: DocumentContractStatus;
    counterparty_name: string | null;
    /** Normalized CPF or CNPJ. */
    counterparty_taxpayer_id: string | null;
    value: number | null;
    /** ISO 4217 currency code, or null when the contract has no value. */
    currency: string | null;
    /** Calendar dates use `YYYY-MM-DD`. */
    start_date: string | null;
    end_date: string | null;
    auto_renew: boolean;
    renewal_term_months: number | null;
    notice_period_days: number | null;
    /** Starts at 1 and increments on every renewal. */
    term: number;
    owner_id: string | null;
    metadata: Record<string, string> | null;
    external_references: IDocumentContractExternalReference[];
    /** Present with `expand: 'document'` on `contracts.list()` and `listRelated()`; without `pages` or `assignment`. */
    document?: IRenameDocumentResponse;
    /** Present on single-contract and related-family reads. */
    amendments?: IDocumentContractAmendment[];
    created_at: string;
    updated_at: string;
}

/** A document linked to amend, renew, or terminate a parent contract. */
export interface IDocumentContractAmendment {
    resource?: 'document_contract_amendment' | AnyString;
    document_id: string;
    document_name: string;
    parent_document_id: string;
    relation_type: DocumentContractRelationType;
    /** Position among applied amendments; null while the instrument is pending. */
    number: number | null;
    status: 'pending' | 'applied';
    document_status: DocumentStatus | AnyString;
    apply_error: string | null;
    currency: string | null;
    /** Only the parent terms this instrument changes, as sent: a number or boolean sent as text stays text. */
    terms: {
        value?: number | string;
        currency?: string;
        start_date?: string;
        end_date?: string;
        auto_renew?: boolean | number | string;
        renewal_term_months?: number | string;
        notice_period_days?: number | string;
        counterparty_name?: string;
        counterparty_taxpayer_id?: string | number;
        /** A `null` value removes the key; `[]` empties the metadata. */
        metadata?: Record<string, string | number | boolean | null> | [];
    } | null;
    /** Parent fields moved by the instrument, as `{ from, to }`. */
    changes: Record<string, { from: unknown; to: unknown }> | null;
    applied_at: string | null;
    created_at: string;
    updated_at: string;
}

/** Partial terms accepted by `contracts.set()`. Null clears the field where documented. */
export interface IDocumentContractInput {
    status?: DocumentContractStatus;
    counterparty_name?: string | null;
    counterparty_taxpayer_id?: string | null;
    value?: number | null;
    currency?: string | null;
    start_date?: string | null;
    end_date?: string | null;
    /** Null resets auto-renewal to false, or drops it from a pending amendment's terms. */
    auto_renew?: boolean | null;
    renewal_term_months?: number | null;
    notice_period_days?: number | null;
    owner_id?: string | null;
    metadata?: Record<string, string> | null;
    /** Replaces the complete list; an empty array or null clears it. */
    external_references?: IDocumentContractExternalReference[] | null;
    /** Link this document as an instrument, or null to unlink a pending one. */
    parent_document_id?: string | null;
    relation_type?: DocumentContractRelationType;
    /** Optimistic-concurrency value read from the contract or pending amendment. */
    updated_at?: string | null;
}

/** Filters accepted by `contracts.list()`. */
export interface IDocumentContractListParams {
    status?: DocumentContractStatus[];
    counterparty?: string;
    search?: string;
    end_date_from?: string;
    end_date_to?: string;
    ending_within_days?: number;
    external_system?: string;
    external_id?: string;
    sort?: 'end_date' | '-end_date' | 'updated_at' | '-updated_at';
    expand?: 'document';
    page?: number;
    per_page?: number;
    'per-page'?: number;
}

/** Body accepted by `contracts.renew()`. */
export interface IRenewDocumentContractPayload {
    end_date?: string | null;
    value?: number | null;
    /** Current contract term; makes a renewal safe to repeat. */
    term?: number;
    /** Optional optimistic-concurrency value read from the contract; null checks nothing. */
    updated_at?: string | null;
}

/** Body accepted by `contracts.terminate()`. */
export interface ITerminateDocumentContractPayload {
    reason?: string | null;
    /** Optional optimistic-concurrency value read from the contract; null checks nothing. */
    updated_at?: string | null;
}

/** Paginated workspace contract list. */
export type IDocumentContractListResponse = PaginatedResult<IDocumentContract>;

/** Query parameters accepted by `documents.list`. */
export interface IDocumentListParams extends IListParams {
    /** Free-text term matched against document fields. */
    search?: string;
    /** Sort expression accepted by the document list endpoint. */
    sort?: string;
    /** Document status, e.g. `pending_signature`; several, comma-separated, match any. */
    status?: DocumentStatus | AnyString;
    /** Filter by signature method (`virtual` or `collect`). */
    method?: AssignmentMethod;
    /** Comma-separated list of tag IDs (AND semantics). */
    tags?: string;
    /** Only the documents of this envelope. */
    envelope_id?: string;
}

/**
 * Response of `documents.rename` (`PATCH /documents/{documentId}`).
 *
 * The response can omit `pages` and `assignment` and return only
 * `resource`, `id`, `account_id`, `template_id`, `name`, `status`,
 * `artifacts`, `signing_url`, `is_closed`, `decline_reason`, `declined_by`,
 * `tags`, `created_at` and `updated_at`. The two fields are therefore optional:
 * callers get the complete document fields without being promised values that
 * can be absent at runtime.
 */
export type IRenameDocumentResponse = Omit<IDocumentDetailsResponse, 'pages' | 'assignment'> &
    Partial<Pick<IDocumentDetailsResponse, 'pages' | 'assignment'>>;

/** Query parameters accepted by `documents.search`. */
export interface IDocumentSearchParams extends IListParams {
    /** Include each document's certification queue flag. */
    expand?: 'awaiting_certification' | AnyString;
    /** Free-text term matched against the document name. */
    search?: string;
    /** Document status, e.g. `pending_signature`; several, comma-separated, match any. */
    status?: DocumentStatus | AnyString;
    /** Signature method. */
    method?: AssignmentMethod | AnyString;
    /** Comma-separated list of tag IDs (AND semantics). */
    tags?: string;
    /** Only the documents of this envelope. */
    envelope_id?: string;
    /** `name` or `updated_at`, `-` prefix for descending (`-updated_at` is the default). */
    sort?: 'name' | '-name' | 'updated_at' | '-updated_at' | AnyString;
    /** Page number (1-based). */
    page?: number;
    /** Results per page. */
    'per-page'?: number;
}

/** Query parameters accepted by `assignments.list`. */
export interface IAssignmentListParams extends IListParams {
    /** `created_at` (default, oldest first), `expires_at` or `id`; `-` prefix for descending. */
    sort?: 'created_at' | '-created_at' | 'expires_at' | '-expires_at' | 'id' | '-id' | AnyString;
    /** Page number (1-based). */
    page?: number;
    /** Results per page. */
    'per-page'?: number;
}

/** Paginated result of `assignments.list`. */
export type IAssignmentListResponse = PaginatedResult<IAssignment>;

/** Document upload response. */
export interface IDocumentUploadResponse {
    resource?: string;
    id: string;
    account_id: string;
    template_id: string | null;
    name: string;
    status: DocumentStatus | AnyString;
    /** Absent on a fresh upload; an {@link IAssignment} (or `null`) once one exists. */
    assignment?: IAssignment | null;
    artifacts: {
        original: string;
        certificated?: string;
        'certificate-page'?: string;
        pades?: string;
        bundle?: string;
        thumbnail?: string;
    };
    /** Public signing-portal URL for the document (always returned by the upload endpoint). */
    signing_url?: string;
    /** Code printed on the certificate page; `null` until `certificated`. */
    verification_code?: string | null;
    /** Public verification page; `null` until `certificated`. */
    verification_url?: string | null;
    /** Empty (`[]`) on fresh upload (status `uploaded`); populated once `metadata_ready`. */
    pages: Array<{
        id: string;
        number: number;
        height: number;
        width: number;
        download_url: string;
    }>;
    /** Tags attached to the document (inline `{ id, name, color }` shape). */
    tags?: IInlineTag[];
    /** Team the document is filed under; `null` when the whole workspace sees it. */
    team_id?: string | null;
    created_at: string;
    updated_at: string;
    is_closed: boolean;
    decline_reason: string | null;
    /** The signer who declined, once one has (matches the sibling document response types); `null` otherwise. */
    declined_by: ISigner | null;
}

/** Detailed document response. */
export interface IDocumentDetailsResponse {
    resource?: string;
    id: string;
    account_id: string;
    template_id?: string | null;
    name: string;
    status: DocumentStatus | AnyString;
    assignment: IAssignment | null;
    download_url?: string;
    download_final_url?: string;
    signing_url?: string;
    verification_code?: string | null;
    verification_url?: string | null;
    /** Present only on workspace detail reads when contract tracking is available. */
    has_contract?: boolean;
    /** Only with `expand: ['envelope_id']`: the envelope the document is in, or `null`. */
    envelope_id?: string | null;
    /** Only with `expand: ['envelope']`: the document's envelope, or `null`. */
    envelope?: IDocumentEnvelopeRef | null;
    artifacts?: {
        original: string;
        certificated?: string;
        'certificate-page'?: string;
        pades?: string;
        bundle?: string;
        thumbnail?: string;
    };
    /** Rendered pages. Empty until the document reaches `metadata_ready`. */
    pages: IPage[];
    /** Tags attached to the document (inline `{ id, name, color }` shape). */
    tags?: IInlineTag[];
    /** Team the document is filed under; `null` when the whole workspace sees it. */
    team_id?: string | null;
    created_at: string;
    updated_at: string;
    is_closed: boolean;
    decline_reason?: string | null;
    declined_by?: ISigner | null;
    activities?: Array<IDocumentActivity>;
}

/** Where a request came from. */
export interface IRequestOrigin {
    /** `null` when the request carried no client address. */
    ip?: string | null;
    'user-agent'?: string | null;
    /** Where the address is, when known: any of these keys. */
    location?: {
        city?: string;
        region?: string;
        region_code?: string;
        postal_code?: string;
        country?: string;
        continent?: string;
        latitude?: string;
        longitude?: string;
        timezone?: string;
        metro_code?: string;
    };
}

/** One immutable activity event returned by `documents.activities()`. */
export interface IDocumentActivity {
    id: number;
    event: string;
    message: string;
    /** Event-specific payload. Object for most events, occasionally `[]` or `null`. */
    payload?: Record<string, unknown> | unknown[] | null;
    /** Request origin when available; `null` for system events. */
    origin: (IRequestOrigin & { 'user-agent'?: string }) | string | null;
    created_at: string;
}

/** Progress summary returned by `documents.getSigningProgress`. */
export interface ISigningProgress {
    signed: number;
    total: number;
    percentage: number;
    pending: number;
}

/** Query parameters accepted by paginated list endpoints. */
export interface IListParams {
    page?: number;
    per_page?: number;
    'per-page'?: number;
    /** Compatibility filter used by several list endpoints. */
    search?: string;
    /** Compatibility sort expression retained for existing integrations. */
    sort?: string;
    /** Additional list filters retained for backwards compatibility. */
    [key: string]: string | number | boolean | undefined;
}

/** Query parameters accepted by `signers.list`. */
export interface ISignerListParams extends IListParams {
    search?: string;
    /** `full_name` (default) or `updated_at`; prefix with `-` for descending. */
    sort?: string;
}

/** Query parameters accepted by `templates.list`. */
export interface ITemplateListParams extends IListParams {
    search?: string;
    /** Comma-separated statuses, e.g. `Ready,Processing`, or a numeric status. */
    status?: string | number;
    /** Comma-separated IDs of tags that must all be present. */
    tags?: string;
    /** Include each template's `default_document_tags`. */
    expand?: 'default_document_tags' | AnyString;
}

/**
 * Workspace creation payload.
 *
 * Colours are persisted and echoed back on the workspace object. Unlike tags —
 * which accept a leading `#` and strip it — the account endpoints require an
 * **exactly 6-character hex string with NO leading `#`** (`'ff0066'`, not
 * `'#ff0066'`); a 7-character `#`-prefixed value is rejected with `400`
 * ("Primary Color" deve conter 6 caracteres).
 */
export interface ICreateWorkspacePayload {
    name: string;
    /** Who signers see as the notification sender (`User` is the API default). */
    notification_sender_type?: NotificationSenderType;
    /** 6-char hex, no leading `#` (e.g. `'ff0066'`). */
    primary_color?: string | null;
    /** 6-char hex, no leading `#` (e.g. `'0066ff'`). */
    secondary_color?: string | null;
}

/** Workspace update payload. Colours follow the same 6-char-no-`#` rule as {@link ICreateWorkspacePayload}. */
export interface IUpdateWorkspacePayload {
    /** Owner setting for member logins. Enabling requires the owner's own MFA. */
    require_mfa?: boolean;
    name?: string;
    /** Who signers see as the notification sender. */
    notification_sender_type?: NotificationSenderType;
    /** 6-char hex, no leading `#`. */
    primary_color?: string | null;
    /** 6-char hex, no leading `#`. */
    secondary_color?: string | null;
}

/** Workspace returned by account create/get/update operations. */
export interface IWorkspaceResponse {
    /** Whether member logins to Assinafy require two-factor authentication. */
    require_mfa?: boolean;
    resource?: string;
    id: string;
    name: string;
    primary_color?: string | null;
    secondary_color?: string | null;
    notification_sender_type?: NotificationSenderType;
    roles?: string[];
    is_delete_allowed?: boolean;
    /** Returned by `workspaces.get()`, not in workspace lists. More keys may appear. */
    limits?: IAccountLimits;
    /** Only with `workspaces.get(accountId, { expand: 'signing_features' })`. */
    signing_features?: IAccountSigningFeatures;
    created_at: string;
}

/** Notification sender identity accepted by account create/update operations. */
export type NotificationSenderType = 'User' | 'Account';

/** Workspace list item with the caller's roles and deletion permission. */
export interface IWorkspaceListItem extends IWorkspaceResponse {
    is_delete_allowed: boolean;
    roles: string[];
}

/** Paginated workspace-list response. */
export type IWorkspaceListResponse = PaginatedResult<IWorkspaceListItem>;

/** Branding returned by `GET /accounts/{accountId}/theme`. */
export interface IAccountTheme {
    account_name: string;
    /** Button background: six-character hex colour without a leading `#`. */
    primary_color: string;
    /** Button text: six-character hex colour without a leading `#`. */
    secondary_color: string;
    /**
     * Absolute logo URL for the caller (`/accounts/{accountId}/logo` for members,
     * `/sign/logo` for signers), or `null` when the account has none.
     */
    logo: string | null;
}

/** Granularity accepted by account/user document-statistics endpoints. */
export type DocumentStatsGranularity = 'monthly' | 'daily';

/** Query for account/user document-statistics endpoints. */
export interface IDocumentStatsParams {
    /** Defaults to `monthly`. */
    granularity?: DocumentStatsGranularity;
    /** Target `YYYY-MM`; required when `granularity` is `daily`. */
    month?: string;
}

/**
 * One zero-filled document-funnel KPI period. Notification counters are not
 * mutually exclusive; verification counters are and sum to
 * `signature_requests` minus the `IdDocumentFaceMatchBasic` requests, which
 * have no counter.
 */
export interface IDocumentStatsRow {
    /** `YYYY-MM` for monthly results or `YYYY-MM-DD` for daily results. */
    period: string;
    documents_uploaded: number;
    documents_sent: number;
    /** People who only approve a document are not counted. */
    signature_requests: number;
    signature_requests_notification_email: number;
    signature_requests_notification_whatsapp: number;
    signature_requests_notification_bypass: number;
    signature_requests_verification_email: number;
    signature_requests_verification_whatsapp: number;
    signature_requests_verification_bypass: number;
    signature_requests_verification_digital_certificate: number;
    signature_requests_viewed: number;
    signature_requests_completed: number;
    documents_certified: number;
    /** @deprecated Older API field; use `signature_requests_notification_email`. */
    signature_requests_email?: number;
    /** @deprecated Older API field; use `signature_requests_notification_whatsapp`. */
    signature_requests_whatsapp?: number;
}

/** Webhook subscription payload. */
export interface IWebhookRegisterPayload {
    url: string;
    email: string;
    /**
     * Events to subscribe to. Known {@link WebhookEventType} literals are
     * suggested in editors while any server-controlled string is still accepted
     * (via {@link AnyString}), matching the open-enum convention used elsewhere.
     */
    events?: (WebhookEventType | AnyString)[];
    is_active?: boolean;
}

/**
 * The account's oldest webhook endpoint, as returned by the legacy
 * subscription routes: `{ events, is_active, is_held, held_since, url, email, updated_at }`
 * (no `id` / `created_at`). Use {@link IWebhookEndpoint} for multi-endpoint
 * accounts.
 */
export interface IWebhookSubscription {
    url: string | null;
    email: string | null;
    events: string[];
    is_active: boolean;
    /** Whether delivery is paused after repeated failures. */
    is_held?: boolean;
    /** Unix timestamp when delivery was paused; `null` while it is running. */
    held_since?: number | null;
    updated_at?: string | null;
}

/** Body for `webhooks.createEndpoint()`. */
export interface IWebhookEndpointCreatePayload extends IWebhookRegisterPayload {
    /** Label to tell endpoints apart. */
    name?: string;
    /** Sign deliveries with a Standard Webhooks signature. Defaults to `false`. */
    signing_enabled?: boolean;
}

/** Body for `webhooks.updateEndpoint()`; only the fields sent are changed. `name: null` clears the label. */
export type IWebhookEndpointUpdatePayload = Partial<Omit<IWebhookEndpointCreatePayload, 'name'>> & {
    name?: string | null;
};

/**
 * One of the account's webhook endpoints. Accounts have 1 endpoint, or up to
 * 3 on paid plans; every active endpoint subscribed to an event receives it.
 */
export interface IWebhookEndpoint {
    resource?: string;
    id: string;
    name: string | null;
    /**
     * Delivery URL; `null` (as `email`) only on an endpoint the legacy
     * `register()`/`inactivate()` routes created without a valid URL.
     */
    url: string | null;
    email: string | null;
    events: (WebhookEventType | AnyString)[];
    is_active: boolean;
    /** Whether delivery is paused after repeated failures. */
    is_held?: boolean;
    /** Unix timestamp when delivery was paused; `null` while it is running. */
    held_since?: number | null;
    /** Whether deliveries carry a `webhook-signature` header. */
    signing_enabled: boolean;
    /** ISO-8601 UTC timestamp. */
    created_at: string;
    /** ISO-8601 UTC timestamp. */
    updated_at: string;
}

/** Endpoint creation/update also returns a newly generated signing secret. */
export interface IWebhookEndpointCreateResponse extends IWebhookEndpoint {
    /** Store securely when returned; OAuth applications cannot read it later. */
    secret?: string;
}

/** An endpoint's Standard Webhooks signing secret. */
export interface IWebhookEndpointSecret {
    /** `whsec_` followed by the base64-encoded key. */
    secret: string;
}

/** Result of `webhooks.rotateEndpointSecret()`. */
export interface IWebhookEndpointSecretRotation extends IWebhookEndpointSecret {
    /** Only with `keep_previous: true`: when the previous secret stops signing (24 hours). */
    previous_secret_expires_at?: string;
}

/** Event code and human-readable description from the webhook event catalog. */
export interface IWebhookEventTypeInfo {
    id: WebhookEventType | AnyString;
    description: string;
}

/** One webhook delivery attempt returned by the delivery-history endpoints. */
export interface IWebhookDispatch {
    resource?: string;
    id: string;
    /** `null` when the activity behind the delivery no longer exists. */
    event: WebhookDeliveryEventType | AnyString | null;
    activity_id: number;
    /** Endpoint the delivery went to; `null` once that endpoint is deleted. */
    endpoint_id?: string | null;
    /** URL that received the request. */
    endpoint: string | null;
    /** Body sent, its dates as ISO text; `null` unless a workspace owner reads it. */
    payload: Record<string, unknown> | null;
    delivered: boolean;
    /** Stable `webhook-id` header across attempts for this event and endpoint. */
    webhook_id?: string | null;
    /** Attempt number for this event and endpoint, counted from 1. */
    attempt?: number | null;
    /** `scheduled` delivery, recovery `probe` to a paused endpoint, or `manual` (retry or test delivery). */
    kind?: 'scheduled' | 'probe' | 'manual' | AnyString;
    /**
     * Whether another automatic attempt follows this entry. It can stay `true` on the
     * last one when a later attempt could not be prepared.
     */
    will_retry?: boolean;
    /** Milliseconds the endpoint took; `null` when no request was sent or before it was measured. */
    duration_ms?: number | null;
    http_status: number | null;
    /** Receiving endpoint body, cut by Assinafy after 2,000 bytes. */
    response_body: string | null;
    /** Why it failed. For an owner it can quote the endpoint's response. */
    error: string | null;
    /** ISO-8601 UTC timestamp, e.g. `'2026-07-15T20:04:36Z'`. */
    created_at: string;
    /** ISO-8601 UTC timestamp, e.g. `'2026-07-15T20:04:36Z'`. */
    updated_at?: string;
}

/** Filters accepted by `webhooks.listDispatches()`. */
export interface IWebhookDispatchListParams extends IListParams {
    /** Only deliveries to this webhook endpoint. */
    endpoint_id?: string;
    event?: WebhookEventType | AnyString;
    delivered?: boolean | 'true' | 'false';
    from?: number;
    to?: number;
}

/** Shape of the high-level `uploadAndRequestSignatures` helper result. */
export interface IUploadAndRequestSignaturesResult {
    /**
     * The document. When `waitForReady` is enabled (the default) this is the
     * fully-processed {@link IDocumentDetailsResponse} re-fetched after the
     * assignment is created — so `status`, `pages` and the embedded `assignment`
     * are current. When `waitForReady` is `false` it is the raw
     * {@link IDocumentUploadResponse} upload response (`status: 'uploaded'`).
     */
    document: IDocumentUploadResponse | IDocumentDetailsResponse;
    assignment: IAssignment;
    signer_ids: string[];
}

/** Input for a signer in `uploadAndRequestSignatures`. */
export interface IUploadAndRequestSignaturesSigner {
    name: string;
    email?: string;
    whatsapp_phone_number?: string;
    /** PHP SDK compatibility alias for `whatsapp_phone_number`. */
    phone?: string;
    /** Compatibility input the API ignores. To store a CPF, create the signer with `government_id`. */
    cpf?: string;
}

/** Template role definition. */
export interface ITemplateRole {
    /** Only when a role is created or updated. */
    resource?: string;
    id: string;
    name: string;
    assignment_type?: 'Editor' | 'Signer' | 'CopyReceiver' | AnyString;
    created_at?: string;
    updated_at?: string;
    [key: string]: unknown;
}

/** Payload for `PUT /accounts/{id}/templates/{template_id}`. Omit a field to leave it unchanged. */
export interface IUpdateTemplatePayload {
    name?: string;
    /** Default invitation message applied to documents created from the template. */
    message?: string;
}

/** Template list item (paginated). */
export interface ITemplateListItem {
    /** Team inherited by documents created from this template. */
    team_id?: string | null;
    /** Tags automatically applied to every new document from the template. */
    default_document_tags?: IInlineTag[];
    /** `template` on a single read; absent on list rows. */
    resource?: string;
    id: string;
    name: string;
    document_name?: string | null;
    message?: string | null;
    status: string;
    /**
     * Rendered pages, each with a `download_url`. Empty until the template
     * finishes processing (`status: 'Ready'`). Both the list and get endpoints
     * return `pages`, so there is no need to fetch a template again just to read
     * them. The URL requires API-key authentication; prefer
     * `templates.downloadPage()` to fetch its bytes.
     */
    pages?: IPage[];
    roles?: ITemplateRole[];
    /** Tags attached to the template itself (inline `{ id, name }` shape). */
    tags?: IInlineTag[];
    created_at: string;
    updated_at?: string;
}

/** Paginated template-list response. */
export type ITemplateListResponse = PaginatedResult<ITemplateListItem>;

/**
 * A rendered page of a document or template.
 *
 * `download_url` is an absolute, API-key-authenticated URL for the page's JPEG
 * rendering — the same bytes returned by `templates.downloadPage()` /
 * `documents.downloadPage()`.
 *
 * @example
 * ```jsonc
 * {
 *   "id": "100000000000000000000000001c",
 *   "number": 1,
 *   "height": 1651,
 *   "width": 1275,
 *   "download_url": "https://api.assinafy.com.br/v1/accounts/…/pages/…/download",
 *   "fields": []
 * }
 * ```
 */
export interface IPage {
    id: string;
    /** 1-based page number. */
    number: number;
    /** Rendered height in pixels (150 DPI). */
    height: number;
    /** Rendered width in pixels (150 DPI). */
    width: number;
    /** Absolute API-key-authenticated URL of the page's JPEG rendering. */
    download_url?: string;
    /** Fields positioned on this page. Present on templates; absent on documents. */
    fields?: ITemplateFieldPlacement[];
}

/** A field placement returned on a rendered template page. */
export interface ITemplateFieldPlacement {
    id?: string;
    field_id?: string;
    role_id?: string;
    label?: string;
    display_settings?: AssignmentDisplaySettings;
    created_at?: string;
    updated_at?: string;
}

/** Full template details returned by `templates.get()`. */
export interface ITemplateDetailsResponse extends ITemplateListItem {
    [key: string]: unknown;
}

/** Signer assignment for creating a document from a template. */
export interface ITemplateSigner extends ITemplateCostSigner {
    /** Existing signer ID. Takes precedence over the email fields when present. */
    id?: string;
    /** Reuses the matching signer or creates one when `id` is omitted. */
    email?: string;
    /**
     * Full name; required with `email` (the API answers `400 "Name is
     * required."` without it, even when the e-mail matches an existing signer).
     */
    name?: string;
    /** E.164 number, or a Brazilian one without `+`, used when the email does not match an existing signer. */
    whatsapp_phone_number?: string;
}

/**
 * Role/channel descriptor shared by template creation and pricing. It carries no
 * signer identity; `step` is the role's signing step at creation, which the API
 * reads to keep each `DigitalCertificate` signer alone in its step.
 */
export interface ITemplateCostSigner {
    role_id: string;
    /** Sign inside your app (see {@link SignerReference}); Email, Whatsapp or Bypass verification. */
    embedded?: boolean;
    /** One capacity per signer role. The API ignores it for copy receivers. */
    sign_as?: SignerCapacity | null;
    verification_method?: AssignmentVerificationMethod;
    notification_methods?: AssignmentNotificationMethod[];
    step?: number;
}

/** Options for creating a document from a template. */
export interface ICreateDocumentFromTemplateOptions extends IHiddenSignersOptions {
    /** Null or omission uses the template's name. */
    name?: string | null;
    /** Null or omission sends no message; the template's own is not used. */
    message?: string | null;
    /** ISO date/date-time or Unix seconds. Null, zero or empty text sets no deadline. */
    expires_at?: string | number | null;
    /** One non-empty value per field placed on the template's editor role. */
    editor_fields?: Array<{ field_id: string; value: string | number | true }>;
    /**
     * Tag names to attach to the new document. Names that don't exist yet are
     * auto-created; the template's default-document-tags are always merged in.
     * Up to 1,000 names.
     */
    tags?: string[];
    /**
     * File the document under a team: one the caller belongs to (an owner: any
     * team). A team template always uses its own team. Otherwise null or omission means no team.
     */
    team_id?: string | null;
    /**
     * Refuse with `409 CreditCeilingExceeded` above this many credits. A cost
     * that rises after acceptance ends the document `failed` instead. `null` sets no ceiling.
     */
    max_total_credits?: number | null;
    /** Require each non-certificate signer to have a stored signature image before signing. */
    require_signature_image?: boolean | null;
    /** New per document; a retry with the same key returns the first document without charging again. */
    idempotencyKey?: string;
}

/**
 * Item returned by `GET /documents/statuses`.
 *
 * The API uses `code` (the status name), and so does this type.
 */
export interface IDocumentStatusInfo {
    code: DocumentStatus | AnyString;
    deletable: boolean;
    /** @deprecated Not returned by the API. */
    description?: string;
}

/** Public document summary, returned by `documents.getPublic()` and `sendToken()`. */
export interface IPublicDocumentInfo {
    resource: string;
    id: string;
    name: string;
    /** Number of pages, as text. */
    page_count: string;
    /** Name of who sent it, or of the workspace. */
    created_by: string;
    [key: string]: unknown;
}

/** Result returned by public document signature-hash verification. */
export interface IDocumentVerification {
    hash: string;
    id: string | null;
    /**
     * Agreement code printed on the document certificate; `null` when the hash
     * does not verify. Absent from API versions that predate the field.
     */
    agreement_code?: string | null;
    status: DocumentStatus | AnyString | null;
    page_count: string | null;
    /** `null`, as `completed_count`, for a document sent with `hide_signer_count`. */
    signer_count: string | null;
    completed_count: number | null;
    completed_at: string | null;
    /** When certification was first recorded. */
    certificated_at?: string | null;
    /** Retention erasure timestamp, or null while the original remains. */
    erased_at?: string | null;
    verified_at: string;
    is_valid: boolean;
    message: string;
}


/**
 * `data` returned by `PUT /public/documents/{documentId}/send-token`.
 *
 * ```jsonc
 * {
 *   "document": { "resource": "document", "id": "a1b2…", "name": "Contract.pdf", "page_count": "3", "created_by": "Jane Doe" },
 *   "channel": "email",
 *   "recipient": "signer@example.com"
 * }
 * ```
 */
export interface ISendTokenResult {
    /** Summary of the document the token unlocks. */
    document: IPublicDocumentInfo;
    /** Channel the token was sent through. */
    channel: string;
    /** Address the token was sent to. */
    recipient: string;
}

/** Authenticated user profile returned by `users.getCurrent()`. */
export interface IAuthenticatedUser {
    id: string;
    name: string;
    email: string;
    telephone: string | null;
    government_id: string | null;
    is_email_verified: boolean;
    has_accepted_terms: boolean;
    /** Whether two-factor authentication is enabled (managed in the Assinafy app). */
    is_mfa_enabled?: boolean;
    /** `false` for an account created through Google sign-in that never set a password. */
    is_password_set?: boolean;
    /** The user's chosen language; `null` until chosen. */
    language?: SignerLanguage | null;
    created_at: string;
    to_be_deleted_at: string | null;
}

/**
 * Owner-facing document e-mail preferences returned by
 * `GET /users/self/notification-preferences`. The current response has sixteen
 * keys. Older responses can omit `SignerEmailFailed` and the two usage notices. `true` means that notification is enabled.
 */
export interface INotificationPreferences {
    DocumentCompleted: boolean;
    SignerDeclined: boolean;
    DocumentCancelled: boolean;
    DocumentAboutToExpire: boolean;
    DocumentExpired: boolean;
    DocumentExpirationReset: boolean;
    DocumentProcessingFailed: boolean;
    TemplateProcessingFailed: boolean;
    SignerWhatsappFailed: boolean;
    /** A signature request e-mail could not be delivered. */
    SignerEmailFailed?: boolean;
    ContractRenewalNotice: boolean;
    ContractExpiring: boolean;
    ContractExpired: boolean;
    ContractRenewed: boolean;
    /** Free plan owner notices, independent of workspace notification policy. */
    PlanLimitNear?: boolean;
    PlanLimitReached?: boolean;
}

/** Partial preference map accepted by `PUT /users/self/notification-preferences`. */
export type IUpdateNotificationPreferences = Partial<INotificationPreferences>;

/** Field definition object. */
export interface IFieldDefinition {
    resource?: string;
    id: string;
    name: string;
    type: string;
    regex?: string | null;
    is_pre_defined?: boolean;
    /** An assignment item keeps the labels offered when it was sent. */
    choices?: string[];
    display?: 'menu' | 'radio';
    is_active: boolean;
    is_required?: boolean;
    is_standard?: boolean;
    is_read_only?: boolean;
    is_visible?: boolean;
}

/** Payload for creating a field definition. */
export interface ICreateFieldPayload {
    type: string;
    name: string;
    /** Required for choice fields. Supply 2–20 distinct plain-text labels of up to 100 characters. */
    choices?: string[];
    /** Choice layout. Omitting it on create or sending null selects a dropdown. */
    display?: 'menu' | 'radio' | null;
    /** Checked only on `text`, `personName` and `companyName` values, of up to 10,000 characters. */
    regex?: string | null;
    is_required?: boolean;
    is_active?: boolean;
}

/** Only supplied keys change. Nonstandard pre-defined fields accept is_active and is_required. */
export type IUpdateFieldPayload = Partial<ICreateFieldPayload>;

/** Field type description returned by `GET /field-types`. */
export interface IFieldType {
    type: string;
    name: string;
}

/** Result returned by `POST /accounts/{id}/fields/{id}/validate`. */
export interface IFieldValidationResponse {
    type: string;
    success: boolean;
    error_message: string;
}

/** One item returned by `POST /accounts/{id}/fields/validate-multiple`. */
export interface IFieldValidationMultipleResult extends IFieldValidationResponse {
    field_id: string;
}

/** Payload entry for `POST /accounts/{id}/fields/validate-multiple`. */
export interface IFieldValidateMultipleEntry {
    field_id: string;
    value: unknown;
}

/** Item returned by `GET /documents/{id}/assignments/{id}/whatsapp-notifications`. */
export interface IWhatsAppNotification {
    /** ISO-8601 UTC timestamp. */
    sent_at: string;
    header: string;
    body: string;
    /** `url` is usually omitted; when present it carries the signer access code: treat it as a credential. */
    buttons: Array<{ text: string; url?: string }>;
    phone_number: string;
    signer_id: string;
}

/** Body entry for the signer-side `POST /documents/{id}/assignments/{id}` sign endpoint. */
export interface ISignFieldEntry {
    itemId: string;
    fieldId: string;
    pageId: string;
    /** Exact choice label, checkbox boolean, number or text. Omit or send null for an empty optional field. */
    value?: string | number | boolean | null;
}

/**
 * Workspace tag object. Tag names are unique per workspace (case-insensitive)
 * and `color` is an optional 6-char hex string (without the leading `#`).
 */
export interface ITag {
    /** Usage details returned when expanded. */
    in_use?: boolean;
    documents_count?: number;
    templates_count?: number;
    default_for_templates_count?: number;
    resource?: string;
    id: string;
    name: string;
    color: string | null;
    created_at: string;
    updated_at: string;
}

/** Acknowledgement returned after detaching a tag from a document. */
export interface IDetachDocumentTagResponse {
    detached: boolean;
}

/** Acknowledgement returned after deleting a workspace tag. */
export interface IDeleteTagResponse {
    deleted: boolean;
}

/** Inline tag shape embedded inside documents/templates (`{ id, name, color? }`). */
export interface IInlineTag {
    id: string;
    name: string;
    color?: string | null;
}

/** Payload for `POST /accounts/{id}/tags`. */
export interface ICreateTagPayload {
    name: string;
    /** 6-char hex color, with or without a leading `#`. Omit/`null` for none. */
    color?: string | null;
}

/** Payload for `PUT /accounts/{id}/tags/{id}`. Omit a field to leave it unchanged. */
export interface IUpdateTagPayload {
    name?: string;
    /** Pass `null` to clear the color; omit to leave unchanged. */
    color?: string | null;
}

/**
 * Permission an OAuth application can request.
 *
 * Known literals stay suggested in editors while any server-added scope still
 * type-checks (see {@link AnyString}). The authoritative list is
 * `scopes_supported` in
 * {@link IOAuthAuthorizationServerMetadata}.
 */
export type OAuthScope =
    | 'documents:read'
    | 'documents:write'
    | 'templates:read'
    | 'templates:write'
    | 'account:read'
    | 'webhooks:write'
    | 'teams:read'
    | 'teams:write'
    | 'openid'
    | 'profile'
    | 'email'
    | 'offline_access'
    | AnyString;

/**
 * RFC 9728 protected-resource metadata served at
 * `https://api.assinafy.com.br/.well-known/oauth-protected-resource`.
 *
 * Served bare, without the `{ status, message, data }` envelope, as RFC 8615
 * requires. `scopes_supported` omits `offline_access`, which is a request-time
 * signal to the authorization server rather than a permission this API checks.
 */
export interface IOAuthProtectedResourceMetadata {
    /** Canonical identifier of this API, e.g. `https://api.assinafy.com.br`. */
    resource: string;
    /** Issuers allowed to mint tokens for it, e.g. `['https://auth.assinafy.com.br']`. */
    authorization_servers: string[];
    /** Scopes this API accepts. */
    scopes_supported: string[];
    /** How a token may be presented; Assinafy accepts `header` only. */
    bearer_methods_supported: string[];
}

/**
 * RFC 8414 authorization-server metadata served at
 * `{issuer}/.well-known/oauth-authorization-server`.
 *
 * The browser-facing `authorization_endpoint` lives on the authorization server
 * while `token_endpoint` and friends live on this API, so read the URLs from
 * here rather than deriving them from one host.
 */
export interface IOAuthAuthorizationServerMetadata {
    /** Issuer identifier; must equal the URL the document was fetched from. */
    issuer: string;
    /** Browser-facing consent URL. */
    authorization_endpoint: string;
    /** Token endpoint, on the API host. */
    token_endpoint: string;
    revocation_endpoint?: string;
    userinfo_endpoint?: string;
    jwks_uri?: string;
    scopes_supported?: string[];
    response_types_supported?: string[];
    grant_types_supported?: string[];
    /** Assinafy supports `S256` only; plain PKCE is rejected. */
    code_challenge_methods_supported?: string[];
    token_endpoint_auth_methods_supported?: string[];
    /** RFC 9207. `true` means the callback carries `iss` and clients must check it. */
    authorization_response_iss_parameter_supported?: boolean;
    client_id_metadata_document_supported?: boolean;
}

/**
 * Everything one authorization attempt needs, returned by
 * {@link OAuthResource.createAuthorizationUrl}.
 *
 * Store every field except `url` in the user's session: the callback handler
 * needs `state` and `issuer` to prove the response is yours, the token exchange
 * needs `codeVerifier`, and `nonce` validates the `id_token`.
 */
export interface IOAuthAuthorizationRequest {
    /** Absolute URL to send the browser to with a full page navigation. */
    url: string;
    /** Single-use CSRF value echoed back on the redirect URI. */
    state: string;
    /** RFC 7636 code verifier; never leaves your server after this. */
    codeVerifier: string;
    /** Issuer expected in the callback's `iss` parameter. */
    issuer: string;
    /** Present when `openid` was requested; compare it to the `id_token` claim. */
    nonce?: string;
}

/**
 * Validated authorization response read off the redirect URI by
 * {@link OAuthResource.readAuthorizationCallback}.
 */
export interface IOAuthAuthorizationCallback {
    /** Single-use authorization code. Expires 60 seconds after approval. */
    code: string;
    /** The `state` value, already checked against the stored one. */
    state: string;
    /** The `iss` value, already checked against the expected issuer. */
    issuer: string;
}

/**
 * RFC 6749 §5.1 token response. Returned flat, without this API's
 * `{ status, message, data }` envelope.
 */
export interface IOAuthTokenResponse {
    access_token: string;
    /** Always `Bearer`. */
    token_type: string;
    /** Access-token lifetime in seconds; Assinafy issues 3600. */
    expires_in: number;
    /**
     * Present only when `offline_access` was requested and granted. Every
     * refresh returns a new one and retires the old one — persist it before
     * using the access token.
     */
    refresh_token?: string | null;
    /**
     * Scopes actually granted to the access token. Read this instead of
     * assuming the request was honoured in full; `offline_access` never appears
     * here because it is a request-time signal, not a permission.
     */
    scope?: string;
    /** Signed OIDC identity token (RS256). Present only when `openid` was granted. */
    id_token?: string | null;
    /**
     * RFC 8693 token type. Returned only by the token-exchange grant, which is
     * reserved for Assinafy's own services; absent from the two grants the SDK
     * sends.
     */
    issued_token_type?: string;
}

/** OpenID Connect claims returned by `GET /oauth/userinfo`. */
export interface IOAuthUserInfo {
    /** Stable user identifier. Always present. */
    sub: string;
    /** Requires the `profile` scope. */
    name?: string | null;
    /** Requires the `email` scope. */
    email?: string | null;
    /** Requires the `email` scope. */
    email_verified?: boolean | null;
}

/** Signing features a workspace's plan enables (`GET /accounts/{accountId}?expand=signing_features`). */
export interface IAccountSigningFeatures {
    /** `DigitalCertificate` verification (ICP-Brasil A1/A3). */
    DigitalCertificate: boolean;
    /** `IdDocumentFaceMatchBasic` verification. */
    VerificationIdDocumentFaceMatchBasic: boolean;
    /** The `Whatsapp` notification method, and therefore `Whatsapp` verification. */
    WhatsappNotification: boolean;
    /** The `Bypass` verification method, enabled per account by Assinafy. */
    VerificationBypass?: boolean;
    /** Embedded signing: embed origins, `embedded` signers and embed sessions. */
    Embed: boolean;
    /** Team management and filing documents under a team. */
    Teams?: boolean;
    [feature: string]: boolean | undefined;
}

/** Plan limits returned on the workspace read. */
export interface IAccountLimits {
    /** Webhook endpoints the workspace may register (1, or 3 on paid plans). */
    webhook_endpoints: number;
    [limit: string]: number;
}

/** One plan meter in {@link IAccountUsage}. */
export interface IAccountUsageBalance {
    /** Remaining quantity; `null` for unlimited. */
    balance: number | null;
    /** Allowance per cycle or pool; `null` when not cycle-limited or unlimited. */
    limit: number | null;
    /** Quantity consumed in the current cycle. */
    spent: number;
}

/** A plan feature, as listed by `GET /accounts/{accountId}/usage`. */
export interface IAccountFeature {
    id: string;
    /** Stable feature code, e.g. `Envelopes`, `Embed`, `ContractTracking`, `Teams`. */
    code: string;
    name: string;
}

/** Plan and balances returned by `GET /accounts/{accountId}/usage`. */
export interface IAccountUsage {
    /** Plan name; `null` when the subscription has no plan or it was retired. */
    plan: string | null;
    /** `plan` for a subscription, `custom_contract` for a negotiated contract. */
    type?: 'plan' | 'custom_contract' | AnyString;
    /** Features the plan or contract includes (`Envelopes`, `Embed`, `Teams`, …). */
    features?: IAccountFeature[];
    /** `YYYY-MM-DD` when the document allowance renews, or `null`. */
    documents_renewal_date: string | null;
    balances: {
        documents: IAccountUsageBalance;
        credits: IAccountUsageBalance;
    };
}

/** Document alert codes governed by the workspace notification policy. */
export type NotificationPolicyEvent =
    | 'DocumentCompleted'
    | 'SignerDeclined'
    | 'DocumentCancelled'
    | 'DocumentAboutToExpire'
    | 'DocumentExpired'
    | 'DocumentExpirationReset'
    | 'DocumentProcessingFailed'
    | 'TemplateProcessingFailed'
    | 'SignerWhatsappFailed'
    | 'SignerEmailFailed'
    | 'ContractRenewalNotice'
    | 'ContractExpiring'
    | 'ContractExpired'
    | 'ContractRenewed'
    | 'SignerViewed'
    | 'SignerSigned'
    | 'SignerIdentityReviewRequired';

/** Workspace-wide alert policy returned by `GET /accounts/{accountId}/notification-policy`. */
export interface INotificationPolicy {
    /** Whether the requesting user is an owner and can change the policy. */
    editable: boolean;
    /** Owners also receive push alerts for every member's documents. */
    owners_receive_all: boolean;
    /** `false` silences that alert for everyone in the workspace, on every channel. */
    events: Record<NotificationPolicyEvent, boolean> & Record<string, boolean>;
}

/** Partial policy accepted by `PUT /accounts/{accountId}/notification-policy`. */
export interface IUpdateNotificationPolicyPayload {
    events?: Partial<Record<NotificationPolicyEvent, boolean>>;
    owners_receive_all?: boolean;
}

/** Push-notification alert codes for the authenticated user. */
export type PushPreferenceEvent =
    | 'SignerViewed'
    | 'SignerSigned'
    | 'DocumentCompleted'
    | 'SignerDeclined'
    | 'DocumentAboutToExpire'
    | 'DocumentExpired'
    | 'SignerIdentityReviewRequired'
    | 'SignerWhatsappFailed';

/** Push preferences returned by `GET /users/self/push-preferences`; new keys may appear. */
export type IPushPreferences = Record<PushPreferenceEvent, boolean> & Record<string, boolean>;

/** Partial map accepted by `PUT /users/self/push-preferences`. */
export type IUpdatePushPreferences = Partial<Record<PushPreferenceEvent, boolean>>;

/** An origin allowed to embed the workspace's signing pages. */
export interface IEmbedOrigin {
    /** Only when an origin is created or updated. */
    resource?: string;
    id: string;
    /** Exact `scheme://host[:port]`, lowercased, without a trailing `/` or default port. */
    origin: string;
    created_at: string;
}

/** Single-use embed session returned by `embed.createSession()`. */
export interface IEmbedSession {
    /** Load in an iframe within 5 minutes; opening it spends the token. Never store or log it. */
    url: string;
    expires_at: string;
}

/** Signer of one envelope document; a signer appears only on their documents. */
export interface IEnvelopeDocumentSigner {
    id: string;
    full_name: string;
    email: string | null;
    whatsapp_phone_number: string | null;
    /** Whether they signed this document. */
    completed: boolean;
    signed_at: string | null;
}

/** One document of an envelope, in envelope order. */
export interface IEnvelopeDocument {
    id: string;
    /** Position in the envelope, from 1. */
    position: number;
    name: string;
    status: DocumentStatus | AnyString;
    /** Download URLs keyed by artifact name, as on the document read. */
    artifacts: Partial<Record<DocumentArtifactName, string>> & Record<string, string>;
    signers: IEnvelopeDocumentSigner[];
}

/** Envelope returned by every envelope read and mutation. */
export interface IEnvelope {
    resource?: string;
    id: string;
    name: string;
    message: string | null;
    documents: IEnvelopeDocument[];
    /** Documents per status code (only statuses present); `null` once it lists no document. */
    counts: Record<string, number> | null;
    /** Omitted for read-only members. Embedded and WhatsApp-only signers have a null URL. */
    signing_urls?: ISigningUrl[];
    /** Team the envelope and its documents are filed under; `null` for none. */
    team_id?: string | null;
    created_at: string;
}

/** Paginated envelope-list response. */
export type IEnvelopeListResponse = PaginatedResult<IEnvelope>;

/** Filters accepted by `envelopes.list()`. */
export interface IEnvelopeListParams extends IListParams {
    /** Part of the envelope name. */
    search?: string;
    /** `open`: a document is still open; `closed`: every document is closed. */
    status?: 'open' | 'closed';
}

/** An envelope signer, listed once by ID. Envelope signers take no `step`. */
export interface IEnvelopeSignerInput {
    /** Applies to every document this signer signs, including later additions. */
    sign_as?: SignerCapacity | null;
    id: string;
    verification_method?: AssignmentVerificationMethod;
    notification_methods?: AssignmentNotificationMethod[];
    /** Sign inside your app through `embed.createSession()`; needs the Embed feature. */
    embedded?: boolean;
}

/** A `metadata_ready`, unassigned workspace document to put in an envelope. */
export interface IEnvelopeDocumentInput {
    id: string;
    method?: AssignmentMethod;
    /** Required for `collect`: its signers are exactly those on its fields. */
    entries?: IAssignmentEntry[];
    /** This document's signers, each listed once in the envelope's `signers`. */
    signer_ids: string[];
    /**
     * At least one hour ahead: ISO date (23:59 UTC), date-time (no offset
     * means UTC) or Unix seconds. `null` for none.
     */
    expires_at?: string | number | null;
    /** Signer IDs that only receive a copy of this document. */
    copy_receiver_ids?: string[];
}

/** Body for `POST /accounts/{accountId}/envelopes` and its cost estimate. */
export interface ICreateEnvelopePayload extends IHiddenSignersOptions {
    /** 1–255 characters without `<`; replaces document names in invitations. */
    name: string;
    message?: string | null;
    /** Paid plans. Allow one transfer of a verified signer's pending documents together. */
    allow_handoff?: boolean | null;
    /** Automatic e-mail reminders for the whole envelope; `null` or omission disables them. */
    reminder?: AutomaticReminderFrequency | null;
    /** Require a stored signature image on every document, later additions included. Certificate signers need none. */
    require_signature_image?: boolean | null;
    /** Refuse with `409 CreditCeilingExceeded` when the total would exceed it. Null sets no ceiling. Ignored by the estimate. */
    max_total_credits?: number | null;
    /** 1–20 signers; each must be on at least one document. */
    signers: IEnvelopeSignerInput[];
    /** 1–20 documents, in envelope order. */
    documents: IEnvelopeDocumentInput[];
}

/** Body for `POST /accounts/{accountId}/envelopes/{envelopeId}/documents`. */
export interface IAddEnvelopeDocumentPayload extends IEnvelopeDocumentInput {
    /** Refuse with `409 CreditCeilingExceeded` when this document costs more; null sets no ceiling. */
    max_total_credits?: number | null;
}

/** Body for `PATCH /accounts/{accountId}/envelopes/{envelopeId}`; send only what changes. */
export interface IUpdateEnvelopePayload {
    name?: string;
    /** `null` removes the message. */
    message?: string | null;
    /** Every document of the envelope, each once, in the new order. */
    document_ids?: string[];
}

/** Envelope activity: a document activity naming its document. */
export interface IEnvelopeActivity extends IDocumentActivity {
    document_id: string;
    document_name: string;
}

/** Per-document outcome of `envelopes.cancel()`. */
export interface IEnvelopeCancelResult {
    id: string;
    /** The document's status after the call. */
    status: DocumentStatus | AnyString;
    /** Whether this call cancelled it. */
    cancelled: boolean;
}

/** Acknowledgement of `envelopes.resendNotification()`. */
export interface IEnvelopeResendResponse {
    /** Whether every notification method sent it. */
    is_sent: boolean;
    envelope_id: string;
    signer_id: string;
}

/** Envelope a signer's code belongs to (`expand: 'envelope'`). */
export interface IDocumentEnvelopeRef {
    id: string;
    name: string;
}

/** Whether a signer can ask for the certified copy again. */
export interface ISignerCertifiedCopyStatus {
    available: boolean;
    notification_method: AssignmentNotificationMethod | null;
    /** WhatsApp re-sends left; `null` for e-mail. */
    resends_left: number | null;
}

/** Result of asking for the certified copy again. */
export interface ICertifiedCopyResendResult {
    /** Whether it can be asked for again. */
    available: boolean;
    notification_method: AssignmentNotificationMethod;
    /** WhatsApp re-sends left; `null` for e-mail. */
    resends_left: number | null;
    /** Masked contact it went to, e.g. `j***@example.com`. */
    sent_to: string;
}

/** Pending scope in the order required by the transfer, and the invitation cost. */
export interface ISignerReplacementPreview {
    documents: Array<{ id: string; name: string | null }>;
    channels: Array<'Email' | 'Whatsapp'>;
    credits: number;
}

/** Current participant and available transfer, if any, for a verified signing link. */
export interface ISigningWorkflow {
    role: 'signer' | 'approver';
    handoff: ISignerReplacementPreview | null;
}

interface ISignerTransfer {
    /** All pending document IDs in exactly the order returned by the preview. */
    document_ids: string[];
    /** Plain text recorded in the document activity, up to 255 characters. */
    reason: string;
}

/** Sender replacement with an existing workspace contact. */
export interface IReplaceSignerPayload extends ISignerTransfer {
    signer_id: string;
    /** Maximum invitation cost, including zero; null sets no ceiling. */
    max_total_credits?: number | null;
}

/** A verified signer must supply a new recipient for every channel in the preview. */
export interface ISignerHandoffPayload extends ISignerTransfer {
    full_name: string;
    email?: string;
    whatsapp_phone_number?: string;
}

/** Signer as `GET /sign` and `GET /signers/{signerId}/document` describe them. */
export type ISigningCurrentSigner = Partial<ISigner> & {
    id: string;
    verification_method: AssignmentVerificationMethod | AnyString;
    /** `null` on requests stored before they were recorded. */
    notification_methods: Array<AssignmentNotificationMethod | AnyString> | null;
    /** Present for a participant who approves without signing. */
    role?: 'approver';
    /** Sender permission. Check getWorkflow() for current eligibility. */
    allow_handoff?: boolean;
    /** Whether this participant has completed their step. */
    completed: boolean;
};

/**
 * Document read with a signer access code. While the code is open it is the
 * full document, whose `assignment` carries only this signer's items (no other
 * signers, `signing_urls`, copy receivers or `summary`). Once the signer has
 * been done for 30 minutes the code closes: only `id`, `name`, `status`,
 * `current_signer`, `certified_copy` (and `envelope`, when asked for) remain,
 * with `is_signer_access_closed: true`.
 */
export type ISigningDocument = Partial<Omit<IDocumentDetailsResponse, 'assignment'>> & {
    /** The signer's own items only: no `signers`, `signing_urls`, `copy_receivers` or `summary`. */
    assignment?: Omit<IAssignment, 'signers' | 'signing_urls' | 'copy_receivers' | 'summary'> | null;
    id: string;
    name: string;
    status: DocumentStatus | AnyString;
    current_signer: ISigningCurrentSigner;
    is_signer_access_closed: boolean;
    certified_copy: ISignerCertifiedCopyStatus;
    /** Returned on an open code when requested through getAssignment(). */
    require_scroll_to_end?: boolean;
    /** Only with `expand: ['envelope']`; `null` outside an envelope. */
    envelope?: IDocumentEnvelopeRef | null;
};

/** Signer state returned by `PUT /signers/accept-terms`. */
export interface IAcceptTermsResult {
    full_name: string;
    email: string | null;
    has_accepted_terms: boolean;
}

/** Filters accepted by the signer document list and search. */
export interface ISignerDocumentListParams extends IListParams {
    /** Partial match on the document name, signer name or signer email. */
    search?: string;
    /** Document status, e.g. `pending_signature`; several, comma-separated, match any. */
    status?: DocumentStatus | AnyString;
    /** Signature method. */
    method?: AssignmentMethod | AnyString;
    /** Comma-separated tag IDs (AND semantics). Ignored with a signer access code. */
    tags?: string;
    /** `name` or `updated_at`, `-` prefix for descending (`-updated_at` is the default). */
    sort?: 'name' | '-name' | 'updated_at' | '-updated_at' | AnyString;
    /** Only the documents of this envelope. */
    envelope_id?: string;
}

/** Options for reading the document to sign (`GET /sign`). */
export interface ISigningReadOptions {
    /** Sent as `has_accepted_terms`; records the signer's acceptance. */
    hasAcceptedTerms?: boolean;
    /** Request the code's envelope, the scroll requirement, or both. */
    expand?: Array<'envelope' | 'require_scroll_to_end'>;
    /** With an envelope code: another document of that envelope the signer is on. */
    documentId?: string;
}

/** Signing page declarations for sign(), signMultiple() and approve(). */
export interface ISigningOptions {
    /** Set true only after the signer has reached the end of every document submitted. */
    scrolledToEnd?: boolean;
}

/** Options for `documents.details()` / `documents.get()`. */
export interface IDocumentDetailsOptions {
    /** `envelope_id` adds the document's envelope ID; `envelope` its `{ id, name }`. */
    expand?: Array<'envelope_id' | 'envelope'>;
}

/** Options for `documents.thumbnail()` / `documents.downloadPage()`. */
export interface IDocumentRenderOptions {
    /** `certificated`: render as in the signed document (`404` until certified, `503` while pending). */
    artifact?: 'certificated';
}

/** Who sees a team's documents: its members (`team`) or only each document's sender (`sender`); owners see all. */
export type TeamVisibility = 'team' | 'sender';

/** A workspace team, as every team read and mutation returns it. */
export interface ITeam {
    resource?: string;
    id: string;
    name: string;
    visibility: TeamVisibility | AnyString;
    /** Member user IDs. */
    member_ids: string[];
    created_at: string;
    updated_at: string;
}

/** Body of `teams.create()`. */
export interface ICreateTeamPayload {
    /** Up to 64 characters. */
    name: string;
    /** Defaults to `team`, also for null. */
    visibility?: TeamVisibility | null;
}

/** Body of `teams.update()`: only the fields that change. */
export type IUpdateTeamPayload = { name?: string; visibility?: TeamVisibility };

/**
 * A member's credentials in the workspace and whether each sees every team
 * (`true`) or only what the member sees (`false`).
 */
export interface ITeamCredentialReach {
    /** Whether the member's API key in this workspace sees every team; `false` without a key. */
    api_key: boolean;
    /** Their integrations' active OAuth grants to this workspace. */
    oauth_grants: Array<{ id: string; client: string | null; workspace_wide: boolean }>;
}

/** Body of `teams.setCredentialReach()`: `true` widens to every team, `false` narrows. */
export interface IUpdateCredentialReachPayload {
    api_key?: boolean;
    /** Grant ID → reach. */
    oauth_grants?: Record<string, boolean>;
}

/** Result of `teams.addMembers()`. */
export interface ITeamMembersResult {
    team: ITeam;
    /** One entry per added member; empty for an OAuth application. */
    credentials: Array<ITeamCredentialReach & { user_id: string }>;
}

/** Counts returned by `teams.moveAll()`. */
export interface ITeamMoveResult {
    documents: number;
    envelopes: number;
    templates?: number;
}

/** Postal address of an {@link IAccountIdentity}; every field `null` before one is saved. */
export interface IAccountIdentityAddress {
    line1: string | null;
    line2: string | null;
    house_number: string | null;
    neighborhood: string | null;
    city: string | null;
    state: string | null;
    postal_code: string | null;
}

/**
 * The person or company behind a workspace, returned by
 * `workspaces.getIdentity()`. Every field is `null` before one is saved.
 */
export interface IAccountIdentity {
    resource?: string;
    id: string | null;
    /** Full name of the person, or the company's trading name. */
    name: string | null;
    /** CPF (11 digits) or CNPJ (14 characters; may be alphanumeric). */
    taxpayer_id: string | null;
    phone_number: string | null;
    email: string | null;
    municipal_inscription: string | null;
    state_inscription: string | null;
    /** The company's legal name. */
    company: string | null;
    address: IAccountIdentityAddress;
    created_at: string | null;
    updated_at?: string | null;
}

/**
 * Body of `workspaces.updateIdentity()`. The first save needs `name`,
 * `taxpayer_id`, `phone_number`, `email` and `address` (`line1`,
 * `house_number`, `neighborhood`, `postal_code`); later saves send only what
 * changes.
 */
export interface IUpdateAccountIdentityPayload {
    name?: string;
    taxpayer_id?: string;
    phone_number?: string;
    email?: string;
    /** `null` clears a saved value; leaving a key out keeps it. */
    municipal_inscription?: string | null;
    state_inscription?: string | null;
    company?: string | null;
    address?: {
        line1?: string;
        line2?: string | null;
        house_number?: string;
        neighborhood?: string;
        city?: string | null;
        state?: string | null;
        postal_code?: string;
    };
}
