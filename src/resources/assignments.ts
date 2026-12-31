import type {
    AssignmentVerificationMethod,
    IAssignment,
    IAssignmentApprover,
    IAssignmentEntry,
    IAssignmentCostSigner,
    IAssignmentListParams,
    IAssignmentListResponse,
    ICostEstimate,
    ICreateAssignmentPayload,
    ICreateAssignmentResponse,
    IEstimateAssignmentCostPayload,
    IHiddenSignersOptions,
    IDisplaySettings,
    IResendCostEstimate,
    IResendEmailResponse,
    IReplaceSignerPayload,
    ISignerHandoffPayload,
    ISignerReplacementPreview,
    IWhatsAppNotification,
    IdentityVerificationImageName,
    IReviewIdentityVerificationPayload,
    ISignerIdentityReview,
    ISignerCapacity,
    ISignerNotificationHistory,
    SignerCapacity,
    SignerReference,
} from '../types';
import { ValidationError } from '../errors';
import {
    assertCreditCeiling,
    assertNonEmptyString,
    assertTimestamp,
    assertRecord,
    cleanListParams,
    cleanParams,
    idempotencyConfig,
    optIns,
    requireIdList,
} from '../utils';
import { BaseResource } from './base';

const ASSIGNMENT_METHODS = new Set(['virtual', 'collect']);
const VERIFICATION_METHODS = new Set([
    'Email',
    'Whatsapp',
    'DigitalCertificate',
    'IdDocumentFaceMatchBasic',
    'Bypass',
]);
const NOTIFICATION_METHODS = new Set(['Email', 'Whatsapp', 'Bypass']);
const SIGNER_CAPACITIES = new Set<SignerCapacity>([
    'Sign', 'Approve', 'Acknowledge', 'Party', 'Witness', 'Intervening', 'Receipt',
    'IssuerEndorserGuarantor', 'IssuerEndorserGuarantorSurety', 'Surety', 'PartySurety',
    'JointDebtor', 'PartyJointDebtor', 'ContractingParty', 'ContractedParty',
    'Landlord', 'Tenant', 'Buyer', 'Seller', 'AttorneyInFact', 'LegalRepresentative',
    'Employer', 'Employee',
]);
/** Verification methods an `embedded` signer may use; the frame asks for no other proof. */
const EMBEDDED_VERIFICATION_METHODS = new Set(['Email', 'Whatsapp', 'Bypass']);
const AUTOMATIC_REMINDERS = new Set(['daily', 'weekly']);

/**
 * The `hide_signers` and `hide_signer_count` to send. A digital certificate
 * signature names every signer in the shared file, so the two cannot combine.
 */
export function hiddenSigners(
    source: IHiddenSignersOptions,
    signers: ReadonlyArray<{ verification_method?: AssignmentVerificationMethod }> = [],
): IHiddenSignersOptions {
    const flags = optIns(source, 'hide_signers', 'hide_signer_count');
    if (flags.hide_signer_count && !flags.hide_signers) {
        throw new ValidationError('hide_signer_count requires hide_signers: true');
    }
    if (flags.hide_signers && signers.some((signer) => signer.verification_method === 'DigitalCertificate')) {
        throw new ValidationError('hide_signers cannot be combined with a DigitalCertificate signer');
    }
    return flags;
}

function normaliseApprovers(
    approvers: IAssignmentApprover[] | undefined,
    signers: IAssignmentCostSigner[],
): IAssignmentApprover[] | undefined {
    if (approvers === undefined) return undefined;
    if (!Array.isArray(approvers)) throw new ValidationError('approvers must be an array');
    const participants = new Set(signers.map(signer => signer.id));
    participants.delete(undefined);
    if (approvers.length && !participants.size) {
        throw new ValidationError('Approvers require at least one signer ID');
    }
    return Array.from(approvers, approver => {
        assertRecord(approver, 'approver');
        const { id, verification_method } = approver;
        assertNonEmptyString(id, 'Approver ID');
        if (participants.has(id)) throw new ValidationError('Approvers must be distinct from signers and each other');
        participants.add(id);
        if (verification_method === undefined) return { id };
        if (verification_method !== 'Email' && verification_method !== 'Whatsapp') {
            throw new ValidationError('Approver verification_method must be Email or Whatsapp');
        }
        return { id, verification_method };
    });
}

/** A transfer must cover the exact ordered scope the participant confirmed. */
export function signerTransfer(payload: ISignerHandoffPayload | IReplaceSignerPayload) {
    assertRecord(payload, 'signer transfer');
    const { reason, document_ids } = payload;
    assertNonEmptyString(reason, 'reason');
    if ([...reason].length > 255) throw new ValidationError('reason must be at most 255 characters');
    const ids = requireIdList(document_ids, 'document_ids');
    if (!ids.length) throw new ValidationError('document_ids must not be empty');
    return { document_ids: ids, reason };
}

/** Stable {@link ValidationError.errors} code for an unusable certificate assignment. */
export const DIGITAL_CERTIFICATE_REQUIRES_VIRTUAL_METHOD =
    'digital_certificate_requires_virtual_method';

/** Validate the automatic-reminder field shared by assignments and envelopes. */
export function assertAutomaticReminder(reminder: unknown): void {
    if (
        reminder !== undefined
        && reminder !== null
        && (typeof reminder !== 'string' || !AUTOMATIC_REMINDERS.has(reminder))
    ) {
        throw new ValidationError('reminder must be daily, weekly, or null');
    }
}

/**
 * Notification channel each verification method may be paired with.
 *
 * The API couples the two: verification `Email` always notifies by e-mail and
 * `Whatsapp` always notifies over WhatsApp, because the verification code
 * travels on the notification channel. `DigitalCertificate` — where the
 * signer proves identity with their own ICP-Brasil certificate (A1 in software
 * or A3 on a token/smartcard) rather than with a code — is free to be announced
 * either way, as are hosted `IdDocumentFaceMatchBasic` and per-account
 * `Bypass` verification; those three may also use the `Bypass` notification,
 * which sends no invitation (the account delivers the link). Any other pairing
 * is rejected with `400`.
 */
const ALLOWED_NOTIFICATION_METHODS: Record<string, ReadonlySet<string>> = {
    Email: new Set(['Email']),
    Whatsapp: new Set(['Whatsapp']),
    DigitalCertificate: NOTIFICATION_METHODS,
    IdDocumentFaceMatchBasic: NOTIFICATION_METHODS,
    Bypass: NOTIFICATION_METHODS,
};

/**
 * Validate the per-signer channel and ordering options shared by assignment
 * creation, cost estimation, template-driven document creation, and envelopes.
 *
 * Enforces the published contract locally so an invalid combination fails
 * before a billable request: the `verification_method` and
 * `notification_methods` vocabularies, the one-notification-per-signer rule,
 * the verification/notification coupling table, a boolean `embedded` that only
 * `Email`, `Whatsapp` and `Bypass` verification may use, and a positive integer
 * `step`.
 *
 * @param signer - The signer descriptor to check, in its wire shape.
 * @param label - Prefix used in error messages, e.g. `Template signer 2`.
 * @throws {ValidationError} If any of the above rules is violated.
 */
function validateAssignmentSignerOptions(
    signer: {
        sign_as?: unknown;
        verification_method?: unknown;
        notification_methods?: unknown;
        embedded?: unknown;
        step?: unknown;
    },
    label: string,
): void {
    validateSignerCapacity(signer.sign_as);
    if (
        signer.verification_method !== undefined
        && (typeof signer.verification_method !== 'string'
            || !VERIFICATION_METHODS.has(signer.verification_method))
    ) {
        throw new ValidationError(`${label} has an invalid verification_method`);
    }
    if (signer.notification_methods !== undefined) {
        const methods = signer.notification_methods;
        if (
            !Array.isArray(methods)
            || methods.some(
                (method) => typeof method !== 'string' || !NOTIFICATION_METHODS.has(method),
            )
        ) {
            throw new ValidationError(`${label} has invalid notification_methods`);
        }
        if (methods.length > 1) {
            throw new ValidationError(`${label} allows at most one notification method`);
        }
        const verification = signer.verification_method;
        if (methods.length === 1 && typeof verification === 'string') {
            const allowed = ALLOWED_NOTIFICATION_METHODS[verification];
            if (allowed && !allowed.has(methods[0] as string)) {
                throw new ValidationError(
                    `${label} cannot pair ${verification} verification with ${String(methods[0])} notification`,
                );
            }
        }
    }
    if (signer.embedded !== undefined && typeof signer.embedded !== 'boolean') {
        throw new ValidationError(`${label} embedded must be a boolean`);
    }
    if (
        signer.embedded === true
        && typeof signer.verification_method === 'string'
        && !EMBEDDED_VERIFICATION_METHODS.has(signer.verification_method)
    ) {
        throw new ValidationError(
            `${label} embedded signing supports only Email, Whatsapp and Bypass verification`,
        );
    }
    if (
        signer.step !== undefined
        && (typeof signer.step !== 'number'
            || !Number.isSafeInteger(signer.step)
            || signer.step < 1)
    ) {
        throw new ValidationError(`${label} step must be a positive safe integer`);
    }
}

function validateSigningOrder(
    signers: readonly IAssignmentCostSigner[],
    label = 'signers',
): void {
    const stepped = signers.filter((signer) => signer.step !== undefined);
    if (stepped.length > 0 && stepped.length !== signers.length) {
        throw new ValidationError(`${label} must all define step when any signer defines it`);
    }
    if (stepped.length > 0) {
        const steps = new Set(stepped.map((signer) => signer.step as number));
        const maximum = Math.max(...steps);
        if (steps.size !== maximum) {
            throw new ValidationError(`${label} steps must be contiguous starting at 1`);
        }
    }
    validateCertificateSteps(signers, label);
}

function validateCertificateSteps(signers: readonly IAssignmentCostSigner[], label: string): void {
    for (const signer of signers) {
        if (signer.verification_method !== 'DigitalCertificate') continue;
        const peers = signers.filter((candidate) => candidate.step === signer.step);
        // A contact signing in two capacities still uses a single certificate.
        if (peers.length === 1) continue;
        const other = peers.find((peer) => peer !== signer);
        if (peers.length !== 2 || !other || !signer.id || other.id !== signer.id
            || other.verification_method !== 'DigitalCertificate'
            || !signer.sign_as || !other.sign_as || signer.sign_as === other.sign_as) {
            throw new ValidationError(`DigitalCertificate ${label} must be alone in their step`);
        }
    }
}

/**
 * Reject a certificate signer when a direct assignment is not virtual.
 * Certificate completion can complete only the signer's virtual item; the
 * ordinary field-signing endpoint refuses certificate signers.
 */
function validateDigitalCertificateMethod(
    method: 'virtual' | 'collect' | undefined,
    signers: ReadonlyArray<{ verification_method?: unknown }>,
): void {
    if (
        method === 'virtual'
        || !signers.some((signer) => signer.verification_method === 'DigitalCertificate')
    ) {
        return;
    }
    throw new ValidationError('DigitalCertificate signers require method: virtual', {
        code: DIGITAL_CERTIFICATE_REQUIRES_VIRTUAL_METHOD,
        method: method ?? null,
    });
}

/**
 * Normalize a public assignment input into the exact create-request body.
 * String IDs and legacy `signer_id` aliases become signer objects, omitted
 * values are removed, and collect assignments must place at least one field.
 *
 * @param payload - Assignment method, signer references, and optional message,
 * expiration, copy-receiver signer IDs, or collect-field placements.
 * @returns A JSON-ready body shaped as
 * `{ method, signers?: [{ id, verification_method?, notification_methods?, embedded?, step?, sign_as? }], approvers?, allow_handoff?, message?, expires_at?, copy_receiver_ids?, reminder?, require_scroll_to_end?, require_signature_image?, hide_signers?, hide_signer_count?, entries?, max_total_credits? }`
 * (`signers` absent only for a collect assignment that names none);
 * `copy_receivers` goes on the wire as `copy_receiver_ids`.
 * @throws {ValidationError} If a virtual assignment has no signer, a signer
 * list or reference is malformed, a collect assignment places no field or a
 * field without `display_settings`, or lists a signer without a field, or a
 * `DigitalCertificate` signer is combined with `method: 'collect'`. The last
 * case has `errors.code === 'digital_certificate_requires_virtual_method'`.
 *
 * @example
 * ```ts
 * const body = buildAssignmentPayload({
 *   method: 'virtual',
 *   signers: [{ signer_id: 'signer-1', step: 1 }, { signer_id: 'signer-2', step: 2 }],
 *   message: 'Please sign',
 * });
 * // body.signers → [{ id: 'signer-1', step: 1 }, { id: 'signer-2', step: 2 }]
 * ```
 */
export function buildAssignmentPayload(
    payload: ICreateAssignmentPayload,
): Record<string, unknown> {
    assertRecord(payload, 'assignment payload');
    const method = payload.method ?? 'virtual';
    if (!ASSIGNMENT_METHODS.has(method)) {
        throw new ValidationError('method must be virtual or collect');
    }
    const signers = extractSignerRefs(payload);
    if (method === 'virtual' && signers.length === 0) {
        throw new ValidationError('At least one signer is required', {
            signers: payload.signers ?? payload.signer_ids ?? payload.signerIds,
        });
    }
    // Before the placement checks, so a certificate signer on collect keeps its stable code.
    const normalisedSigners = Array.from(signers, normaliseSignerRef);
    validateDigitalCertificateMethod(method, normalisedSigners);
    validateSigningOrder(normalisedSigners, 'assignment signers');
    const entries = payload.entries === undefined
        ? undefined
        : normaliseAssignmentEntries(payload.entries);
    // The API refuses a collect assignment that places no field (nobody to invite),
    // and creates a field only where its display_settings place it.
    if (method === 'collect') {
        const fields = entries?.flatMap((entry) => entry.fields) ?? [];
        if (fields.length === 0) {
            throw new ValidationError('At least one placed field is required for collect assignments', {
                entries: payload.entries,
            });
        }
        assertPlaced(fields);
        // Scheduling would accept a listed signer without a field and fail when sending.
        const placed = new Set(fields.map((field) => field.signer_id));
        if (normalisedSigners.some(({ id }) => !id || !placed.has(id))) {
            throw new ValidationError('Each listed collect signer needs at least one field');
        }
    }
    const {
        message, reminder, expires_at, copy_receivers, max_total_credits,
    } = payload;
    if (message !== undefined && typeof message !== 'string') {
        throw new ValidationError('message must be a string');
    }
    assertAutomaticReminder(reminder);
    const flags = {
        ...optIns(payload, 'allow_handoff', 'require_scroll_to_end', 'require_signature_image'),
        ...hiddenSigners(payload, normalisedSigners),
    };
    // The API reads `null`, `0` and `''` as no deadline; `''` is sent as `null`.
    const expiresAt = expires_at === '' ? null : expires_at;
    if (expiresAt !== undefined && expiresAt !== null) {
        assertTimestamp(expiresAt, 'expires_at');
    }
    const copyReceiverIds = copy_receivers === undefined
        ? undefined
        : requireIdList(copy_receivers, 'copy_receivers');

    assertCreditCeiling(max_total_credits);

    const body = cleanParams({
        method,
        // `collect` may omit signers: the API takes them from the placed fields.
        signers: normalisedSigners.length > 0 ? normalisedSigners : undefined,
        approvers: normaliseApprovers(payload.approvers, normalisedSigners),
        message,
        expires_at: expiresAt,
        // The API reads only `copy_receiver_ids`; a `copy_receivers` key is ignored.
        copy_receiver_ids: copyReceiverIds,
        reminder,
        entries,
        max_total_credits,
    });
    if (reminder === null) body['reminder'] = null;
    if (expiresAt === null) body['expires_at'] = null;
    return { ...body, ...flags };
}

/** Creation places a field only from its `display_settings`; an estimate reads none. */
export function assertPlaced(fields: IAssignmentEntry['fields']): void {
    if (fields.some((field) => field.display_settings === undefined)) {
        throw new ValidationError('Every collect field requires display_settings');
    }
}

/**
 * Build an estimate with the same contact IDs, capacities and signing order as creation.
 *
 * @param payload - Assignment method plus channel descriptors, and, for
 * `collect`, the field-placement entries.
 * @returns A JSON-ready `{ method, signers, approvers?, allow_handoff?, entries? }` request body. Signer
 * IDs let the API price a contact with two capacities once. The API
 * keeps every `DigitalCertificate` signer alone in its step when it estimates;
 * other step gaps are accepted here and refused on creation.
 * @throws {ValidationError} If the estimate has no signer descriptor, a
 * `DigitalCertificate` signer shares a step, or a `DigitalCertificate` signer is combined with `method: 'collect'`. The last case has `errors.code ===
 * 'digital_certificate_requires_virtual_method'`.
 *
 * @example
 * ```ts
 * const body = buildAssignmentEstimatePayload({
 *   method: 'virtual',
 *   signers: [{ verification_method: 'Email', notification_methods: ['Email'] }],
 * });
 * ```
 */
export function buildAssignmentEstimatePayload(
    payload: IEstimateAssignmentCostPayload,
): Record<string, unknown> {
    assertRecord(payload, 'assignment estimate payload');
    const method = payload.method ?? 'virtual';
    if (!ASSIGNMENT_METHODS.has(method)) {
        throw new ValidationError('method must be virtual or collect');
    }
    const { signers } = payload;
    // Unlike creation, the estimate always prices listed signers, `collect` included.
    if (!Array.isArray(signers) || signers.length === 0) {
        throw new ValidationError('At least one signer is required for a cost estimate');
    }
    const entries = payload.entries === undefined
        ? undefined
        : normaliseAssignmentEntries(payload.entries);

    const normalisedSigners = Array.from(signers, normaliseEstimateSigner);
    validateDigitalCertificateMethod(method, normalisedSigners);
    validateCertificateSteps(normalisedSigners, 'assignment cost signers');
    return {
        ...cleanParams({
            method,
            signers: normalisedSigners,
            approvers: normaliseApprovers(payload.approvers, normalisedSigners),
            entries,
        }),
        ...optIns(payload, 'allow_handoff'),
        ...hiddenSigners(payload, normalisedSigners),
    };
}

function extractSignerRefs(payload: ICreateAssignmentPayload): SignerReference[] {
    for (const key of ['signers', 'signer_ids', 'signerIds'] as const) {
        if (payload[key] !== undefined && !Array.isArray(payload[key])) {
            throw new ValidationError(`${key} must be an array`);
        }
    }
    if (payload.signers !== undefined && payload.signers.length > 0) {
        return payload.signers;
    }
    return payload.signer_ids ?? payload.signerIds ?? [];
}

function normaliseSignerRef(ref: SignerReference): IAssignmentCostSigner {
    if (typeof ref === 'string') {
        if (!ref.trim()) throw new ValidationError('Signer ID cannot be empty');
        return { id: ref };
    }
    assertRecord(ref, 'signer reference');
    const id = ref.id ?? ref.signer_id;
    assertNonEmptyString(id, 'Signer ID');
    return { id, ...projectSignerOptions(ref) };
}

function normaliseEstimateSigner(signer: IAssignmentCostSigner): IAssignmentCostSigner {
    // Preserve the default-channel estimate for legacy string arguments.
    if (typeof signer === 'string') return {};
    assertRecord(signer, 'assignment cost signer');
    const id = signer.id;
    const projected: IAssignmentCostSigner = projectSignerOptions(signer);
    if (id !== undefined) {
        assertNonEmptyString(id, 'Assignment cost signer ID');
        projected.id = id;
    }
    return projected;
}

/** Validate the exact values sent. Each caller supplies its own contact or role identity. */
export function projectSignerOptions(
    signer: Omit<IAssignmentCostSigner, 'id'>,
    label = 'signer',
): Omit<IAssignmentCostSigner, 'id'> {
    const { verification_method, notification_methods, embedded, step, sign_as } = signer;
    const projected: Omit<IAssignmentCostSigner, 'id'> = {};
    if (verification_method !== undefined) projected.verification_method = verification_method;
    if (notification_methods !== undefined) {
        projected.notification_methods = Array.isArray(notification_methods) ? [...notification_methods] : notification_methods;
    }
    if (embedded !== undefined) projected.embedded = embedded;
    if (step !== undefined) projected.step = step;
    if (sign_as !== undefined) projected.sign_as = sign_as;
    validateAssignmentSignerOptions(projected, label);
    return projected;
}

function validateSignerCapacity(value: unknown): asserts value is SignerCapacity | null | undefined {
    if (value !== undefined && value !== null && !SIGNER_CAPACITIES.has(value as SignerCapacity)) {
        throw new ValidationError('sign_as must be a supported signer capacity or null');
    }
}

/** Keep the documented placement fields for assignments and envelope documents. */
export function normaliseAssignmentEntries(entries: unknown): IAssignmentEntry[] {
    if (!Array.isArray(entries)) {
        throw new ValidationError('entries must be an array of field-placement entries');
    }
    return Array.from(entries, (entry, entryIndex) => {
        if (!entry || typeof entry !== 'object' || Array.isArray(entry)) {
            throw new ValidationError(`entry ${entryIndex + 1} must be an object`);
        }
        const candidate = entry as Record<string, unknown>;
        const pageId = candidate['page_id'];
        if (typeof pageId !== 'string' || !pageId.trim()) {
            throw new ValidationError(`entry ${entryIndex + 1} requires page_id`);
        }
        const rawFields = candidate['fields'];
        if (!Array.isArray(rawFields)) {
            throw new ValidationError(`entry ${entryIndex + 1} fields must be an array`);
        }
        const fields = Array.from(rawFields, (field, fieldIndex) => {
            if (!field || typeof field !== 'object' || Array.isArray(field)) {
                throw new ValidationError(
                    `entry ${entryIndex + 1} field ${fieldIndex + 1} must be an object`,
                );
            }
            const descriptor = field as Record<string, unknown>;
            const signerId = descriptor['signer_id'];
            const fieldId = descriptor['field_id'];
            if (typeof signerId !== 'string' || !signerId.trim()) {
                throw new ValidationError(
                    `entry ${entryIndex + 1} field ${fieldIndex + 1} requires signer_id`,
                );
            }
            if (typeof fieldId !== 'string' || !fieldId.trim()) {
                throw new ValidationError(
                    `entry ${entryIndex + 1} field ${fieldIndex + 1} requires field_id`,
                );
            }
            const projected: IAssignmentEntry['fields'][number] = {
                signer_id: signerId,
                field_id: fieldId,
            };
            const capacity = descriptor['sign_as'];
            if (capacity !== undefined) {
                validateSignerCapacity(capacity);
                if (capacity === null) throw new ValidationError('A field capacity cannot be null');
                projected.sign_as = capacity;
            }
            if (descriptor['display_settings'] !== undefined) {
                projected.display_settings = normaliseDisplaySettings(
                    descriptor['display_settings'],
                    `entry ${entryIndex + 1} field ${fieldIndex + 1}`,
                );
            }
            const name = descriptor['field_name'];
            if (name !== undefined) {
                if (name !== null && (typeof name !== 'string' || [...name].length > 255)) {
                    throw new ValidationError('field_name must be text of at most 255 characters or null');
                }
                projected.field_name = name;
            }
            return { ...projected, ...optIns(descriptor, 'field_required') };
        });
        return { page_id: pageId, fields };
    });
}

function normaliseDisplaySettings(value: unknown, label: string): IDisplaySettings {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        throw new ValidationError(`${label} display_settings must be an object`);
    }
    const settings = value as Record<string, unknown>;
    const left = requireGeometryNumber(settings['left'], `${label} display_settings.left`, false);
    const top = requireGeometryNumber(settings['top'], `${label} display_settings.top`, false);
    const width = requireGeometryNumber(settings['width'], `${label} display_settings.width`, true);
    const height = requireGeometryNumber(settings['height'], `${label} display_settings.height`, true);
    const fontSize = requireGeometryNumber(
        settings['fontSize'],
        `${label} display_settings.fontSize`,
        true,
    );
    const projected: IDisplaySettings = { left, top, width, height, fontSize };
    for (const key of ['fontFamily', 'backgroundColor'] as const) {
        const item = settings[key];
        if (item !== undefined) {
            if (typeof item !== 'string') {
                throw new ValidationError(`${label} display_settings.${key} must be a string`);
            }
            projected[key] = item;
        }
    }
    return projected;
}

function requireGeometryNumber(value: unknown, label: string, positive: boolean): number {
    if (
        typeof value !== 'number'
        || !Number.isFinite(value)
        || (positive ? value <= 0 : value < 0)
    ) {
        throw new ValidationError(`${label} must be a finite ${positive ? 'positive' : 'non-negative'} number`);
    }
    return value;
}

export class AssignmentResource extends BaseResource {
    /**
     * List assignments across the workspace (`GET /assignments`).
     *
     * The account is passed as the camelCase `accountId` **query parameter**,
     * required unless an OAuth token names the workspace (the SDK always sends
     * it; for a token, its own workspace). `account_id` and an `X-Account-Id`
     * header are ignored.
     *
     * @param params - `page`, `per-page` (at most 50), and `sort`: `created_at`
     * (default, oldest first), `expires_at` or `id`, `-` prefix for descending.
     * @param accountId - Override the client's default account ID.
     * @returns Assignments, with pagination in `meta`. Each item is a full
     * {@link IAssignment} (same shape as {@link AssignmentResource.create}
     * returns):
     * ```jsonc
     * {
     *   "resource": "assignment",
     *   "id": "1000000000000000000000000005",
     *   "sender_email": "sender@example.com",
     *   "method": "virtual",
     *   "expires_at": null,
     *   "message": "Please sign this contract",
     *   "copy_receivers": [],
     *   "signers": [
     *     {
     *       "id": "100000000000000000000000a01",
     *       "full_name": "Ana Souza",
     *       "email": "signer@example.com",
     *       "whatsapp_phone_number": null,
     *       "has_accepted_terms": false,
     *       "completed": false,
     *       "notification_history": [],
     *       "verification_method": "Email",
     *       "notification_methods": ["Email"],
     *       "step": 1,
     *       "notified": true
     *     }
     *   ],
     *   "items": [
     *     {
     *       "id": "1000000000000000000000000006",
     *       "page": null,
     *       "signer": {
     *         "id": "100000000000000000000000a01",
     *         "full_name": "Ana Souza",
     *         "email": "signer@example.com",
     *         "whatsapp_phone_number": null,
     *         "has_accepted_terms": false
     *       },
     *       "field": {
     *         "id": "signer-example",
     *         "name": "Virtual",
     *         "type": "virtual",
     *         "is_active": true
     *       },
     *       "display_settings": [],
     *       "value": null,
     *       "completed": false
     *     }
     *   ],
     *   "summary": {
     *     "signer_count": 1,
     *     "completed_count": 0,
     *     "signers": [
     *       {
     *         "id": "100000000000000000000000a01",
     *         "full_name": "Ana Souza",
     *         "email": "signer@example.com",
     *         "whatsapp_phone_number": null,
     *         "has_accepted_terms": false,
     *         "completed": false
     *       }
     *     ]
     *   },
     *   "signing_urls": [
     *     {
     *       "signer_id": "100000000000000000000000a01",
     *       "url": "https://app.assinafy.com.br/sign/1000000000000000000000000007?email=signer%40example.com",
     *       "embedded": false
     *     }
     *   ]
     * }
     * ```
     * @throws {ValidationError} If no account ID is available.
     * @throws {ApiError} `400` when no workspace is named, `403` when a role or
     * OAuth scope refuses it, `404` for an unknown workspace.
     *
     * @example
     * ```ts
     * const { data, meta } = await client.assignments.list({ 'per-page': 20 });
     * ```
     */
    async list(
        params: IAssignmentListParams = {},
        accountId?: string,
    ): Promise<IAssignmentListResponse> {
        const id = this.accountId(accountId);
        return this.callList<IAssignment>('Failed to list assignments', () =>
            this.http.get('/assignments', {
                params: { ...cleanListParams(params), accountId: id },
            }),
        );
    }

    /**
     * Create a signing assignment for a document
     * (`POST /documents/{documentId}/assignments`).
     *
     * Signers may be passed as bare id strings or as objects
     * (`{ id, verification_method, notification_methods, step }`); the SDK
     * normalises them to the docs-sanctioned `signers: [{ ... }]` shape via
     * {@link buildAssignmentPayload}. A `virtual` assignment may be created at
     * `uploaded`, `metadata_processing`, or `metadata_ready` and is promoted
     * automatically; `collect` requires rendered pages at `metadata_ready`.
     * `DigitalCertificate` is charged per signer (estimate the current fee:
     * breakdown code `SignatureDigitalCertificate`), requires the feature plus a
     * signer `government_id`, that signer must be alone in its step, and the
     * assignment must use `method: 'virtual'`. Certificate completion marks a
     * virtual item complete; it cannot submit placed `collect` fields.
     * `IdDocumentFaceMatchBasic` needs the ID Document + Face Match feature
     * and a valid CPF in the signer's `government_id`; estimate its fee first
     * (breakdown code `VerificationIdDocumentFaceMatchBasic`).
     *
     * Request body (`application/json`); `copy_receivers` is sent as
     * `copy_receiver_ids`, the key the API reads:
     * ```jsonc
     * {
     *   "method": "virtual",
     *   "signers": [
     *     {
     *       "id": "signer_example",
     *       "verification_method": "Email",
     *       "notification_methods": [
     *         "Email"
     *       ],
     *       "sign_as": "Witness",
     *       "step": 1
     *     }
     *   ],
     *   "approvers": [{ "id": "reviewer_example", "verification_method": "Email" }],
     *   "allow_handoff": true,
     *   "require_scroll_to_end": true,
     *   "require_signature_image": true,
     *   "hide_signers": true,
     *   "hide_signer_count": true,
     *   "message": "Please sign this document.",
     *   "expires_at": "2027-12-31T23:59:59Z",
     *   "copy_receiver_ids": [
     *     "copy_signer_example"
     *   ],
     *   "reminder": "weekly"
     * }
     * ```
     *
     * @param documentId - The document to request signatures on.
     * @param payload - Signers plus optional `method` (defaults to `virtual`),
     * `message`, `expires_at`, `copy_receivers` and `collect`-mode `entries`
     * with page-image geometry. Supply existing contact IDs for copy receivers.
     * Each contact needs email. The API reads `copy_receiver_ids`.
     * `virtual` requires `signers`. The `collect` method
     * takes its signers from the placed fields, so list one there only to set
     * its methods, step, capacity or `embedded` (it must own a field).
     * @param payload.approvers - Paid plans. Distinct contacts with `id` and optional
     * `verification_method` (Email by default or Whatsapp). List a signer ID too.
     * All must approve before signing begins. One rejection stops the document.
     * @param payload.allow_handoff - Paid plans. Let verified, non-embedded Email or
     * Whatsapp signers transfer once per document; whoever receives it cannot pass it on.
     * Original invitation channels and fees apply.
     * @param payload.reminder - `daily` or `weekly` automatic e-mail reminders,
     * or `null`/omitted for none. Paid plans only; at most five per signer,
     * sent from 09:00 to 18:00 São Paulo time on weekdays to signers whose
     * notification method is `Email`. The interval starts at the invitation or
     * latest reminder, and each dispatch costs the same as a manual e-mail
     * reminder. Signing, closure, expiry, a permanent bounce/spam report, a
     * declined or abandoned identity check, or
     * the signer's `stopReminders()` call ends the automatic reminders.
     * `expires_at` accepts a date (ending at 23:59 UTC), a date-time without
     * an offset (UTC), an offset-aware date-time, or Unix seconds, at least one
     * hour ahead; `null` sets no deadline. `max_total_credits` refuses the send
     * above that many credits (`null`: no ceiling). Signers may
     * set `embedded: true` (Embed feature; `Email`, `Whatsapp` or `Bypass`
     * verification) to sign in your app through `embed.createSession()`.
     * @param payload.signers[].sign_as - Capacity printed on the certificate; omitted/null means `Sign`.
     * To request two capacities, list the same exact ID twice with distinct explicit
     * codes and equal channels, step and embedded setting. The contact signs once.
     * @param payload.entries[].fields[].sign_as - With two capacities, label each field
     * and place at least one per capacity.
     * @param payload.entries[].fields[].field_name - The field's name on this document, up to
     * 255 characters without HTML; its own when null or omitted.
     * @param payload.entries[].fields[].field_required - Whether this document needs the
     * value; the field's own setting when null or omitted. Neither applies to
     * signature, initial and signatureDate fields, which are always required.
     * @param payload.require_scroll_to_end - Require the signer to scroll to the end.
     * False, null or omission leaves signing unrestricted.
     * @param payload.require_signature_image - Refuse a signature with
     * `400 SignatureMissing` until the signer has a stored signature image
     * (`signerDocuments.uploadSignature()`); one from an earlier document counts.
     * It matters for `virtual`, since `collect` always needs one. Certificate signers
     * and approvers need none. False, null or omission leaves it off.
     * @param payload.hide_signers - Paid plans. Hide the signers from each other: each
     * one's page, copy and messages leave the others out. Not hidden: who sent the
     * document, names written in it, and anyone from approvers and copy receivers
     * (a signer who is also a copy receiver gets the whole document). Not with a `DigitalCertificate` signer. False, null or omission leaves it off.
     * @param payload.hide_signer_count - Only with `hide_signers: true`: do not tell signers
     * how many they are. `documents.verify()` then returns null counts.
     * @param options - `idempotencyKey`: sent as the `Idempotency-Key` header, new
     * for each assignment you mean to create. A retry with the same key returns the
     * assignment the first request created, as it stands now, and sends and charges
     * nothing. The SDK then also replays a `429` whose wait fits its retry cap. A document
     * takes one assignment, so a retry without the key, or with another, answers `400`.
     * An OAuth token without `documents:read` has its key ignored.
     * @returns The created {@link IAssignment}: `signers` (rich, with `step` /
     * `notified` / `verification_method`), `items` (one row per signer × field),
     * a `summary` count block, and `signing_urls` for the active step. With
     * approvers, the links initially belong to the reviewers. The first
     * signers are in step 2 with `notified: false`. Without approvers:
     * ```jsonc
     * {
     *   "resource": "assignment",
     *   "id": "1000000000000000000000000005",
     *   "sender_email": "sender@example.com",
     *   "method": "virtual",
     *   "expires_at": null,
     *   "message": "Please sign this contract",
     *   "copy_receivers": [],
     *   "signers": [
     *     {
     *       "id": "100000000000000000000000a01",
     *       "full_name": "Ana Souza",
     *       "email": "signer@example.com",
     *       "whatsapp_phone_number": null,
     *       "has_accepted_terms": false,
     *       "completed": false,
     *       "notification_history": [],
     *       "verification_method": "Email",
     *       "notification_methods": ["Email"],
     *       "step": 1,
     *       "notified": true
     *     }
     *   ],
     *   "items": [
     *     {
     *       "id": "1000000000000000000000000006",
     *       "page": null,
     *       "signer": {
     *         "id": "100000000000000000000000a01",
     *         "full_name": "Ana Souza",
     *         "email": "signer@example.com"
     *       },
     *       "field": {
     *         "id": "signer-example",
     *         "name": "Virtual",
     *         "type": "virtual",
     *         "is_active": true
     *       },
     *       "display_settings": [],
     *       "value": null,
     *       "completed": false
     *     }
     *   ],
     *   "summary": {
     *     "signer_count": 1,
     *     "completed_count": 0,
     *     "signers": [
     *       {
     *         "id": "100000000000000000000000a01",
     *         "full_name": "Ana Souza",
     *         "email": "signer@example.com",
     *         "whatsapp_phone_number": null,
     *         "has_accepted_terms": false,
     *         "completed": false
     *       }
     *     ]
     *   },
     *   "signing_urls": [
     *     {
     *       "signer_id": "100000000000000000000000a01",
     *       "url": "https://app.assinafy.com.br/sign/1000000000000000000000000007?email=signer%40example.com",
     *       "embedded": false   // an embedded signer has "url": null
     *     }
     *   ]
     * }
     * ```
     * @throws {ValidationError} If `documentId` is missing, a `virtual`
     * request has no signer, a `collect` request places no field, a signer
     * reference is invalid, `DigitalCertificate` is combined with `collect`,
     * or `reminder`, a signing or hiding option or the idempotency key is invalid. The certificate case has `errors.code ===
     * 'digital_certificate_requires_virtual_method'`.
     * @throws {ApiError} `400` for an invalid assignment or unmet verification
     * precondition; `403` (`PlanRestricted` for a method, Embed, or automatic
     * reminders the plan lacks, `FreePlanSignerLimit` for a free workspace above three signers,
     * `InsufficientScope`); `404` for a document outside the workspace;
     * `409` (`CreditCeilingExceeded`, with `total_credits` and
     * `max_total_credits` in `responseData`, or `IdempotencyKeyInUse` while the
     * first request with that key runs: try again); `429` (`FreePlanEmailLimit`)
     * when the free plan's daily signer e-mail limit has no room for the
     * invitations: `Retry-After` gives the seconds until it has (often hours),
     * or `FreePlanEmailLimitExceeded` when they are more than a whole day
     * allows (do not retry). Nothing is created or charged; `503` when the free plan's limit
     * could not be checked (nothing kept or charged; retry shortly).
     *
     * @example
     * ```ts
     * // Save the key before sending: only the same key returns this assignment after a lost response.
     * const idempotencyKey = await saveKey('doc-1', crypto.randomUUID());
     * const assignment = await client.assignments.create('doc-1', {
     *   signers: ['100000000000000000000000a01'],
     *   message: 'Please sign this contract',
     *   reminder: 'weekly',
     * }, { idempotencyKey });
     * // → wire body: { method: 'virtual', signers: [{ id: '1000…' }], message: 'Please sign this contract', reminder: 'weekly' }
     * console.log(assignment.signing_urls?.length); // one entry per notified signer; url is null for embedded or WhatsApp-only signers
     * ```
     */
    async create(
        documentId: string,
        payload: ICreateAssignmentPayload,
        options: { idempotencyKey?: string } = {},
    ): Promise<ICreateAssignmentResponse> {
        const docId = this.requireId(documentId, 'Document ID');
        const body = buildAssignmentPayload(payload);
        assertRecord(options, 'assignment options');
        const config = idempotencyConfig(options.idempotencyKey);
        this.logger.info('Creating assignment', {
            // `collect` may omit signers; the API takes them from the placed fields.
            signerCount: (body['signers'] as unknown[] | undefined)?.length ?? 0,
        });
        return this.call('Failed to create assignment', () =>
            this.http.post(
                `/documents/${this.pathSegment(docId, 'Document ID')}/assignments`,
                body,
                config,
            ),
        );
    }

    /**
     * Estimate the cost (in credits/documents) of creating the assignment
     * (`POST /documents/{documentId}/assignments/estimate-cost`).
     *
     * Estimates without approvers need no signer IDs. Use `{}` for email, or set
     * `verification_method` and `notification_methods`. Optional `step` and
     * `sign_as` are checked, but gaps between steps are refused only on creation. Include the same contact ID on
     * both entries when estimating a signer acting in two capacities.
     * `DigitalCertificate` remains subject to the feature and identity
     * requirements. It is valid only with `method: 'virtual'`; the SDK refuses
     * to quote a certificate/`collect` request because that assignment cannot
     * be completed. Prices change with the plan, so estimate the current fee
     * rather than hardcoding it: each paid item is a `breakdown` line
     * (`NotificationWhatsapp`, `SignatureDigitalCertificate`,
     * `VerificationIdDocumentFaceMatchBasic`), e-mail notification is free, and
     * a certificate or identity check is charged on top of its notification.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "method": "virtual",
     *   "signers": [
     *     {
     *       "verification_method": "Email",
     *       "notification_methods": [
     *         "Email"
     *       ]
     *     }
     *   ]
     * }
     * ```
     *
     * @param documentId - The document the assignment would be created on.
     * @param payload - `method`, signer channel descriptors (required for
     * either method: the API prices the listed signers), and `collect`-mode
     * `entries` (optional here, except for a contact listed twice). Send
     * each signer's creation `step` too: the API keeps every
     * `DigitalCertificate` signer alone in its step when it estimates.
     * @param payload.signers[].id - Contact ID for pricing two capacities together.
     * @param payload.approvers - Price the same reviewers as creation. Include a signer ID.
     * @param payload.allow_handoff - Use the same transfer permission as creation.
     * @param payload.hide_signers - Checked as on creation; the price stays the same.
     * @param payload.hide_signer_count - Checked as on creation.
     * @param payload.signers[].embedded - Use the same setting as on creation.
     * @param payload.signers[].sign_as - Capacity for this entry, validated as on creation.
     * @returns an {@link ICostEstimate} with `total_credits`, balances, a
     * line-item `breakdown`, and a `has_sufficient_resources` gate.
     * `blocking_reason` may be `PendingPayment`, `InsufficientDocuments`, or
     * `InsufficientCredits`. Response shape:
     * ```jsonc
     * {
     *   "documents": 1,
     *   "credits": 0,
     *   "needs_extra_document": false,
     *   "extra_document_cost": 0,
     *   "total_credits": 0,
     *   "breakdown": [],
     *   "document_balance": 67,
     *   "credit_balance": 0,
     *   "has_sufficient_resources": true,
     *   "blocking_reason": null,
     *   "message": null
     * }
     * ```
     * @throws {ValidationError} If `documentId` is missing, the request has no
     * signer entry, or a `DigitalCertificate` signer shares a step or is combined
     * with `hide_signers` or `collect` (`errors.code ===
     * 'digital_certificate_requires_virtual_method'`).
     * @throws {ApiError} `400` for signers, methods or steps creation would
     * refuse, or a document that cannot take an assignment; `403`
     * (`PlanRestricted` for a method or option the plan lacks, `FreePlanSignerLimit` for
     * a free workspace above three signers, `InsufficientScope`); `404` for a
     * document outside the workspace.
     *
     * @example
     * ```ts
     * const cost = await client.assignments.estimateCost('doc-1', {
     *   signers: [{ verification_method: 'Whatsapp' }],
     * });
     * // → wire body: { method: 'virtual', signers: [{ verification_method: 'Whatsapp' }] }
     * if (!cost.has_sufficient_resources) console.warn(cost.blocking_reason);
     * ```
     */
    async estimateCost(
        documentId: string,
        payload: IEstimateAssignmentCostPayload,
    ): Promise<ICostEstimate> {
        const docId = this.requireId(documentId, 'Document ID');
        return this.call('Failed to estimate assignment cost', () =>
            this.http.post(
                `/documents/${this.pathSegment(docId, 'Document ID')}/assignments/estimate-cost`,
                buildAssignmentEstimatePayload(payload),
            ),
        );
    }

    /**
     * Update the expiration date of an existing assignment
     * (`PUT /documents/{documentId}/assignments/{assignmentId}/reset-expiration`).
     *
     * Sends `{ expires_at }` verbatim; the key itself is required by the
     * contract. Use an ISO-8601 date, a date-time with or without an offset,
     * or Unix seconds. Null, zero or empty text clears the deadline.
     * Date-only values end at 23:59 UTC;
     * date-times without offsets are UTC. `null` is intentionally not stripped
     * from the body. Pending signers invited by e-mail whose turn has come are
     * told by e-mail, unless the deadline is the one already set.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "expires_at": "2027-12-31T23:59:59Z"
     * }
     * ```
     *
     * @param documentId - The document the assignment belongs to.
     * @param assignmentId - The assignment to update.
     * @param expiresAt - New expiry as an ISO-8601 date or date-time string,
     * Unix seconds, or `null`, zero or empty text to remove the expiration.
     * @returns The updated {@link IAssignment} — the same full shape
     * {@link AssignmentResource.create} returns (`signers`, `items`, `summary`,
     * `signing_urls`), with `expires_at` reflecting the new value:
     * ```jsonc
     * {
     *   "id": "1000000000000000000000000005",
     *   "sender_email": "sender@example.com",
     *   "method": "virtual",
     *   "expires_at": "2027-12-31T23:59:59Z",
     *   "message": "Please sign this contract",
     *   "copy_receivers": [],
     *   "signers": [
     *     {
     *       "id": "100000000000000000000000a01",
     *       "full_name": "Ana Souza",
     *       "email": "signer@example.com",
     *       "completed": false,
     *       "verification_method": "Email",
     *       "notification_methods": ["Email"],
     *       "step": 1,
     *       "notified": true
     *     }
     *   ],
     *   "summary": { "signer_count": 1, "completed_count": 0 },
     *   "signing_urls": [
     *     { "signer_id": "100000000000000000000000a01", "url": "https://app.assinafy.com.br/sign/1000000000000000000000000007" }
     *   ]
     * }
     * ```
     * @throws {ValidationError} If `documentId` or `assignmentId` is missing.
     * @throws {ApiError} `400`/`404` if the assignment cannot be updated. After a `503`, read the document before retrying because the deadline may already be saved.
     *
     * @example
     * ```ts
     * // Extend the deadline …
     * await client.assignments.resetExpiration('doc-1', 'asg-1', '2027-12-31T23:59:59Z');
     * // … or remove it entirely (sends { expires_at: null }).
     * await client.assignments.resetExpiration('doc-1', 'asg-1', null);
     * ```
     */
    async resetExpiration(
        documentId: string,
        assignmentId: string,
        expiresAt: string | number | null,
    ): Promise<IAssignment> {
        const docId = this.requireId(documentId, 'Document ID');
        const asgId = this.requireId(assignmentId, 'Assignment ID');
        if (expiresAt !== null && expiresAt !== '') assertTimestamp(expiresAt, 'expiresAt');
        // `null` is meaningful here ("no expiration"), so don't strip it.
        return this.call('Failed to update assignment expiration', () =>
            this.http.put(
                `/documents/${this.pathSegment(docId, 'Document ID')}/assignments/${this.pathSegment(asgId, 'Assignment ID')}/reset-expiration`,
                { expires_at: expiresAt },
            ),
        );
    }

    /**
     * Resend the signing notification to a single signer
     * (`PUT /documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/resend`).
     *
     * Sends no request body — the target is fully identified by the path. Use
     * {@link AssignmentResource.estimateResendCost} first if you need to know
     * whether the resend will consume credits.
     *
     * @param documentId - The document the assignment belongs to.
     * @param assignmentId - The assignment containing the signer.
     * @param signerId - The signer to re-notify.
     * @returns An {@link IResendEmailResponse} confirming dispatch:
     * ```jsonc
     * {
     *   "is_sent": true,
     *   "document_id": "1000000000000000000000000008",
     *   "signer_id": "100000000000000000000000a01"
     * }
     * ```
     * @throws {ValidationError} If any of the three IDs is missing.
     * @throws {ApiError} `400` when the document is not pending signature or
     * its deadline has passed, the signer is not on the assignment, already
     * signed, waits for an earlier step or had their identity check declined or
     * abandoned (they need a new assignment), was reminded less than 2 minutes ago
     * or is being reminded now, was already reminded 10 times in the 24 hours
     * since the first of those reminders (for an envelope document, reminders
     * through the envelope or any of its documents count), or credits are
     * short; `403`; `404`; `429` with `code` `FreePlanEmailLimit` when the free
     * plan's daily e-mail limit has no room (wait `Retry-After`); `503` when that
     * limit could not be checked: no e-mail goes out, but the attempt counts as a
     * reminder, so wait at least 2 minutes. The same verification code is resent, so an open
     * embed frame keeps working; envelope signers can be reminded of every
     * document at once with `envelopes.resendNotification()`.
     *
     * @example
     * ```ts
     * await client.assignments.resendNotification('doc-1', 'asg-1', 'signer-1');
     * ```
     */
    async resendNotification(
        documentId: string,
        assignmentId: string,
        signerId: string,
    ): Promise<IResendEmailResponse> {
        const docId = this.requireId(documentId, 'Document ID');
        const asgId = this.requireId(assignmentId, 'Assignment ID');
        const sid = this.requireId(signerId, 'Signer ID');
        return this.call('Failed to resend signer notification', () =>
            this.http.put(
                `/documents/${this.pathSegment(docId, 'Document ID')}/assignments/${this.pathSegment(asgId, 'Assignment ID')}/signers/${this.pathSegment(sid, 'Signer ID')}/resend`,
            ),
        );
    }

    /**
     * Estimate the cost of resending a signer notification
     * (`POST /documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/estimate-resend-cost`).
     *
     * Sends no request body. Pair it with
     * {@link AssignmentResource.resendNotification} to gate a resend on
     * available credit.
     *
     * @param documentId - The document the assignment belongs to.
     * @param assignmentId - The assignment containing the signer.
     * @param signerId - The signer whose notification would be resent.
     * @returns An {@link IResendCostEstimate}:
     * ```jsonc
     * {
     *   "total": 0.45,
     *   "breakdown": [{ "code": "NotificationWhatsappResend", "name": "WhatsApp Notification Resend", "cost": 0.45 }],
     *   "credit_balance": 10,          // null when credits are not limited
     *   "has_sufficient_credits": true
     * }
     * ```
     * @throws {ValidationError} If any of the three IDs is missing.
     * @throws {ApiError} `404` for an unknown assignment or signer, or a signer
     * not on the assignment; it never checks whether the reminder would be
     * accepted now.
     *
     * @example
     * ```ts
     * const cost = await client.assignments.estimateResendCost('doc-1', 'asg-1', 'signer-1');
     * if (cost.has_sufficient_credits) {
     *   await client.assignments.resendNotification('doc-1', 'asg-1', 'signer-1');
     * }
     * ```
     */
    async estimateResendCost(
        documentId: string,
        assignmentId: string,
        signerId: string,
    ): Promise<IResendCostEstimate> {
        const docId = this.requireId(documentId, 'Document ID');
        const asgId = this.requireId(assignmentId, 'Assignment ID');
        const sid = this.requireId(signerId, 'Signer ID');
        return this.call('Failed to estimate resend cost', () =>
            this.http.post(
                `/documents/${this.pathSegment(docId, 'Document ID')}/assignments/${this.pathSegment(asgId, 'Assignment ID')}/signers/${this.pathSegment(sid, 'Signer ID')}/estimate-resend-cost`,
            ),
        );
    }

    /**
     * List every WhatsApp notification rendered + sent for an assignment
     * (`GET /documents/{documentId}/assignments/{assignmentId}/whatsapp-notifications`).
     *
     * Returns the raw array (this endpoint is not paginated), so there is no
     * `meta` — each entry is the rendered message the signer received.
     *
     * @param documentId - The document the assignment belongs to.
     * @param assignmentId - The assignment whose WhatsApp notifications to list.
     * @returns An array of {@link IWhatsAppNotification} (empty when the
     * assignment used the email channel). Response shape:
     * ```jsonc
     * [
     *   {
     *     "sent_at": "2026-10-19T19:05:48Z",
     *     "header": "Assinafy",
     *     "body": "Você tem um documento para assinar.",
     *     "buttons": [
     *       { "text": "Assinar documento" }   // production strips button URLs
     *     ],
     *     "phone_number": "+5511999998888",
     *     "signer_id": "100000000000000000000000a01"
     *   }
     * ]
     * ```
     * @throws {ValidationError} If `documentId` or `assignmentId` is missing.
     * @throws {ApiError} If the API rejects the request.
     *
     * @example
     * ```ts
     * const notifications = await client.assignments.listWhatsAppNotifications('doc-1', 'asg-1');
     * console.log(notifications.length);
     * ```
     */
    async listWhatsAppNotifications(
        documentId: string,
        assignmentId: string,
    ): Promise<IWhatsAppNotification[]> {
        const docId = this.requireId(documentId, 'Document ID');
        const asgId = this.requireId(assignmentId, 'Assignment ID');
        return this.call('Failed to list WhatsApp notifications', () =>
            this.http.get(
                `/documents/${this.pathSegment(docId, 'Document ID')}/assignments/${this.pathSegment(asgId, 'Assignment ID')}/whatsapp-notifications`,
            ),
        );
    }

    /**
     * Read the account's signer identity review
     * (`GET /documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification`).
     *
     * No request body. `InReview` lets the signer continue signing but holds
     * certification. Evidence is a summary without images or biometrics; a
     * directly approved verification exposes evidence on its activity instead.
     *
     * @param documentId - Document owning the assignment.
     * @param assignmentId - Assignment containing the signer.
     * @param signerId - Signer whose identity is under review.
     * @returns The complete review summary:
     * ```jsonc
     * {
     *   "id": "verification_example", "status": "InReview",
     *   "verification_method": "IdDocumentFaceMatchBasic",
     *   "reason_codes": [{ "code": "NAME_MISMATCH", "description": "Name differs" }],
     *   "evidence_available": true,
     *   "expected": { "name": "Example Signer", "cpf": null },
     *   "document": { "type": "CNH", "name": "EXAMPLE SIGNER", "cpf": null },
     *   "matches": { "cpf": null, "name": 0.52, "birth_date": null },
     *   "checks": [{ "name": "name", "result": "review", "score": 0.52, "reasons": ["NAME_MISMATCH"] }],
     *   "images": ["document_front", "face"], // available only while InReview
     *   "ruleset_version": "2026-10-12.2", "evidence_sha256": null,
     *   "reviewed_by": null, "reviewed_at": null, "review_note": null, "completed_at": null
     * }
     * ```
     * @throws {ValidationError} If any ID is blank or invalid for a URL.
     * @throws {ApiError} `401` for invalid credentials; `404` for an unknown
     * assignment, signer or verification; `500` for a server failure.
     * @example
     * ```ts
     * const review = await client.assignments.getIdentityVerification('doc-1', 'asg-1', 'signer-1');
     * console.log(review.status, review.images.length);
     * ```
     */
    async getIdentityVerification(
        documentId: string,
        assignmentId: string,
        signerId: string,
    ): Promise<ISignerIdentityReview> {
        const path = this.identityVerificationPath(documentId, assignmentId, signerId);
        return this.call('Failed to fetch signer identity review', () => this.http.get(path));
    }

    /**
     * Download identity review evidence
     * (`GET /documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification/images/{name}`).
     *
     * No request body. The provider supplies the bytes on each request; Assinafy
     * never stores them. Available only while the review is open. Keep these
     * sensitive bytes out of caches and logs (`Cache-Control: no-store`).
     *
     * @param documentId - Document owning the assignment.
     * @param assignmentId - Assignment containing the signer.
     * @param signerId - Signer whose evidence to view.
     * @param name - One of the review's `images`: `document_front`,
     * `document_back`, `document_pdf`, or `face`.
     * @returns Raw JPEG, PNG or PDF bytes as a `Buffer`.
     * @throws {ValidationError} If an ID or image name is invalid.
     * @throws {ApiError} `401` for invalid credentials; `404` for absent evidence
     * or a decided review; `500` for a provider/server failure.
     * @example
     * ```ts
     * const bytes = await client.assignments.downloadIdentityVerificationImage('doc-1', 'asg-1', 'signer-1', 'face');
     * ```
     */
    async downloadIdentityVerificationImage(
        documentId: string,
        assignmentId: string,
        signerId: string,
        name: IdentityVerificationImageName,
    ): Promise<Buffer> {
        const path = this.identityVerificationPath(documentId, assignmentId, signerId);
        if (!['document_front', 'document_back', 'document_pdf', 'face'].includes(name)) {
            throw new ValidationError('Invalid identity verification image name');
        }
        return this.callBinary('Failed to download identity review evidence', () =>
            this.http.get<ArrayBuffer>(`${path}/images/${name}`, { responseType: 'arraybuffer' }),
        );
    }

    /**
     * Decide a signer identity review
     * (`POST /documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification/review`).
     *
     * Requires `InReview` and a document at `pending_signature` or
     * `pending_identity_review`. Approval allows certification once all signers
     * sign and every review is approved. Rejection cancels the document as
     * `rejected_by_user` and sends cancellation notices to signers and copy
     * receivers. The note is hidden from them; the provider receives the decision.
     *
     * Request body (`application/json`):
     * ```jsonc
     * { "decision": "Approved", "note": "Verified independently." }
     * ```
     * @param documentId - Document owning the assignment.
     * @param assignmentId - Assignment containing the signer.
     * @param signerId - Signer whose review to decide.
     * @param payload - Explicit account review decision.
     * @param payload.decision - `Approved` or `Rejected`.
     * @param payload.note - Optional nullable note, at most 2000 characters.
     * @returns The updated review, in the full
     * {@link AssignmentResource.getIdentityVerification} shape:
     * ```jsonc
     * {
     *   "id": "verification_example", "status": "Approved",
     *   "verification_method": "IdDocumentFaceMatchBasic",
     *   "reason_codes": [{ "code": "NAME_MISMATCH", "description": "Name differs" }],
     *   "evidence_available": true,
     *   "expected": { "name": "Example Signer", "cpf": null },
     *   "document": { "type": "CNH", "name": "EXAMPLE SIGNER", "cpf": null },
     *   "matches": { "cpf": null, "name": 0.52, "birth_date": null },
     *   "checks": [{ "name": "name", "result": "review", "score": 0.52, "reasons": ["NAME_MISMATCH"] }],
     *   "images": [], "ruleset_version": "2026-10-12.2", "evidence_sha256": null,
     *   "reviewed_by": { "id": "user_example", "name": "Example Reviewer" },
     *   "reviewed_at": "2026-10-16T12:00:00Z", "review_note": "Verified independently.",
     *   "completed_at": "2026-10-16T12:00:00Z"
     * }
     * ```
     * @throws {ValidationError} If IDs, decision or note are invalid.
     * @throws {ApiError} `400` for a closed review or invalid document state;
     * `401` for invalid credentials; `404` if absent; `500` for a server failure.
     * @example
     * ```ts
     * await client.assignments.reviewIdentityVerification('doc-1', 'asg-1', 'signer-1', {
     *   decision: 'Approved', note: 'Verified independently.',
     * });
     * ```
     */
    async reviewIdentityVerification(
        documentId: string,
        assignmentId: string,
        signerId: string,
        payload: IReviewIdentityVerificationPayload,
    ): Promise<ISignerIdentityReview> {
        const path = this.identityVerificationPath(documentId, assignmentId, signerId);
        assertRecord(payload, 'identity review payload');
        if (payload.decision !== 'Approved' && payload.decision !== 'Rejected') {
            throw new ValidationError('decision must be Approved or Rejected');
        }
        if (payload.note !== undefined && payload.note !== null
            && (typeof payload.note !== 'string' || [...payload.note].length > 2000)) {
            throw new ValidationError('note must be a string of at most 2000 characters, or null');
        }
        const body: IReviewIdentityVerificationPayload = { decision: payload.decision };
        if (payload.note !== undefined) body.note = payload.note;
        return this.call('Failed to decide signer identity review', () =>
            this.http.post(`${path}/review`, body),
        );
    }

    /**
     * Read the capacity each signer signs in (`GET /documents/{documentId}/signer-capacities`).
     *
     * Order matches the assignment's signers; an unsent
     * document returns an empty list. OAuth applications need `documents:read`.
     * @param documentId - Workspace document ID.
     * @returns Sender-stated capacities, defaulting to `Sign`:
     * ```jsonc
     * [{ "signer_id": "signer-1", "sign_as": "Witness" }]
     * ```
     * @throws {ValidationError} If the document ID is invalid.
     * @throws {ApiError} `401`, `403`, or `404` for an unknown document.
     * @example
     * ```ts
     * const capacities = await client.assignments.getSignerCapacities(document.id);
     * ```
     */
    async getSignerCapacities(documentId: string): Promise<ISignerCapacity[]> {
        return this.call('Failed to fetch signer capacities', () =>
            this.http.get(`/documents/${this.pathSegment(documentId, 'Document ID')}/signer-capacities`),
        );
    }

    /**
     * Read delivery and open times (`GET /documents/{documentId}/notification-history`).
     *
     * An open can come from a mail scanner; it is not proof
     * of human reading. An unsent document returns `[]`. Needs `documents:read`.
     * @param documentId - Workspace document ID.
     * @returns History in assignment-signer order:
     * ```jsonc
     * [{ "signer_id": "signer-1", "notification_history": [{
     *   "event": "signature_request", "status": "delivered",
     *   "error_code": null, "error_message": null,
     *   "sent_at": "2026-11-24T12:00:00Z", "failed_at": null,
     *   "delivered_at": "2026-11-24T12:00:05Z", "opened_at": null
     * }] }]
     * ```
     * @throws {ValidationError} If the document ID is invalid.
     * @throws {ApiError} `401`, `403`, or `404` for an unknown document.
     * @example
     * ```ts
     * const history = await client.assignments.getNotificationHistory(document.id);
     * ```
     */
    async getNotificationHistory(documentId: string): Promise<ISignerNotificationHistory[]> {
        return this.call('Failed to fetch notification history', () =>
            this.http.get(`/documents/${this.pathSegment(documentId, 'Document ID')}/notification-history`),
        );
    }

    /**
     * Preview a sender replacement (`GET /documents/{documentId}/signers/{signerId}/replacement`).
     *
     * The original sender can replace a pending, non-embedded Email or Whatsapp
     * signer on a paid plan. A future step has no immediate invitation charge.
     * Use a workspace API key. OAuth application tokens receive `403`.
     * @param documentId - Pending document or a pending member of the envelope.
     * @param signerId - Current signer's workspace contact ID.
     * @returns Ordered pending documents, required channels and invitation credits.
     * ```jsonc
     * { "documents": [{ "id": "doc-1", "name": "Agreement.pdf" }], "channels": ["Email"], "credits": 0 }
     * ```
     * @throws {ValidationError} For a missing or invalid ID.
     * @throws {ApiError} `401` for missing credentials, `403` for ineligible requests,
     * `404` for an unknown participant or `409` when nothing remains pending.
     * @example
     * ```ts
     * const preview = await client.assignments.previewReplacement('doc-1', 'signer-1');
     * ```
     */
    async previewReplacement(documentId: string, signerId: string): Promise<ISignerReplacementPreview> {
        const path = this.replacementPath(documentId, signerId);
        return this.call('Failed to preview signer replacement', () => this.http.get(path));
    }

    /**
     * Replace a pending signer (`POST /documents/{documentId}/signers/{signerId}/replacement`).
     *
     * The original sender selects an existing workspace contact using a workspace
     * API key. OAuth application tokens receive `403`. The API expires
     * old pending links, preserves completed signatures and sends an invitation
     * if the step is active. Refresh the preview after a conflict.
     * @param documentId - Document used for the preview.
     * @param signerId - Current signer's ID.
     * @param payload - Confirmed replacement.
     * @param payload.document_ids - Every ID in preview order.
     * @param payload.signer_id - New contact ID, with the required channels.
     * @param payload.reason - Plain text, 1–255 characters, recorded in activity.
     * @param payload.max_total_credits - Optional invitation cost ceiling.
     * @returns Resolves to void on acknowledgement.
     * ```jsonc
     * { "status": 200, "message": "", "data": [] }
     * ```
     * @throws {ValidationError} For malformed IDs, reason or ceiling.
     * @throws {ApiError} `400` for invalid contact or reason, `401`/`403` for access
     * or plan restrictions, `404` for a missing request, `409` for changed scope,
     * recipient conflicts or an exceeded credit ceiling.
     * @example
     * ```ts
     * await client.assignments.replaceSigner('doc-1', 'signer-1', {
     *   document_ids: ['doc-1'], signer_id: 'signer-2', reason: 'Change of representative', max_total_credits: 0,
     * });
     * ```
     */
    async replaceSigner(documentId: string, signerId: string, payload: IReplaceSignerPayload): Promise<void> {
        const path = this.replacementPath(documentId, signerId);
        const transfer = signerTransfer(payload);
        const { signer_id, max_total_credits } = payload;
        assertNonEmptyString(signer_id, 'Replacement signer ID');
        assertCreditCeiling(max_total_credits);
        const body = cleanParams({ ...transfer, signer_id, max_total_credits });
        return this.callVoid('Failed to replace signer', () => this.http.post(path, body));
    }

    private replacementPath(documentId: string, signerId: string): string {
        return `/documents/${this.pathSegment(documentId, 'Document ID')}/signers/${this.pathSegment(signerId, 'Signer ID')}/replacement`;
    }

    private identityVerificationPath(documentId: string, assignmentId: string, signerId: string): string {
        const docId = this.pathSegment(documentId, 'Document ID');
        const asgId = this.pathSegment(assignmentId, 'Assignment ID');
        const sid = this.pathSegment(signerId, 'Signer ID');
        return `/documents/${docId}/assignments/${asgId}/signers/${sid}/identity-verification`;
    }
}
