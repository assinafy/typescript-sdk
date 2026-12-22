import type {
    ICreateSignerPayload,
    ICreateSignerResponse,
    ISigner,
    ISignerListResponse,
    IUpdateSignerPayload,
    ISignerListParams,
} from '../types';
import { ApiError, ValidationError } from '../errors';
import {
    cleanListParams,
    cleanParams,
    isPhoneNumber,
    isEmail,
    MAX_LIST_PAGE_SIZE,
} from '../utils';
import { BaseResource } from './base';

export class SignerResource extends BaseResource {
    /**
     * Create a signer in the workspace (`POST /accounts/{accountId}/signers`).
     *
     * `email` and `whatsapp_phone_number` are both optional in the official
     * schema; a name-only signer is valid. When an `email` is supplied the call
     * is idempotent by email:
     * an existing signer with that address is reused instead of duplicated (a
     * duplicate POST is answered by the API with `400 "Um signatário com este
     * e-mail já existe."`, which this method recovers from transparently).
     * A reused signer is returned unchanged; this method does not overwrite its
     * existing name, phone or CPF with the create payload.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "full_name": "Example Signer",
     *   "email": "signer@example.com",
     *   "whatsapp_phone_number": "+5548999990000",
     *   "government_id": "390.533.447-05"
     * }
     * ```
     *
     * @param payload - The signer to create. The official fields are required
     * `full_name` plus optional `email`, `whatsapp_phone_number` (E.164, or Brazilian without `+`) and
     * `government_id` (CPF, or a CNPJ that may contain letters; the API strips
     * formatting). `phone` and `cpf` are compatibility extensions; the SDK
     * normalizes the phone alias and strips non-digits from CPF. The deprecated
     * `metadata` is not sent: the API neither stores nor returns it.
     * @param accountId - Override the client's default account ID.
     * @returns The created (or reused) signer. `government_id` comes back
     * normalized; `cpf` is **never echoed back**:
     * ```jsonc
     * {
     *   "resource": "signer",
     *   "id": "100000000000000000000000a01",
     *   "full_name": "Ana Souza",
     *   "email": "ana@example.com",
     *   "whatsapp_phone_number": null,
     *   "government_id": "39053344705",
     *   "has_accepted_terms": false
     * }
     * ```
     * @throws {ValidationError} If the name/contact values are malformed or no
     * account ID is available.
     * @throws {ApiError} `400` with `code` `InvalidEmail` when the API finds the
     * e-mail undeliverable, or `400` for another invalid field; a duplicate
     * e-mail is not an error (the existing signer is returned).
     * An unknown workspace returns `404`.
     *
     * @example
     * ```ts
     * const signer = await client.signers.create({
     *   full_name: 'Ana Souza',
     *   email: 'ana@example.com',
     *   government_id: '390.533.447-05', // returned as '39053344705'
     * });
     *
     * // A whatsapp-only signer (no email):
     * await client.signers.create({
     *   full_name: 'Bruno Lima',
     *   whatsapp_phone_number: '+5548999990000',
     * });
     *
     * // Name-only is also valid (but cannot receive a notification yet):
     * await client.signers.create({ full_name: 'Carla Sem Contato' });
     * ```
     */
    async create(payload: ICreateSignerPayload, accountId?: string): Promise<ICreateSignerResponse> {
        const id = this.accountId(accountId);
        validateCreateSignerPayload(payload);

        if (payload.email) {
            const existing = await this.findByEmail(payload.email, id);
            if (existing) {
                this.logger.info('Using existing signer');
                return existing;
            }
        }

        this.logger.info('Creating signer');
        try {
            return await this.call('Failed to create signer', () =>
                this.http.post(
                    `/accounts/${this.pathSegment(id, 'Account ID')}/signers`,
                    normaliseSignerPayload(payload),
                ),
            );
        } catch (err) {
            // Lost race: another caller created the same signer between the
            // lookup above and this POST. The API answers a duplicate e-mail with
            // 400 ("Um signatário com este e-mail já existe."); the second lookup
            // tells it apart from an unrelated 400, which finds nothing and is
            // rethrown.
            if (err instanceof ApiError && err.statusCode === 400 && payload.email) {
                const duplicate = await this.findByEmail(payload.email, id);
                if (duplicate) {
                    this.logger.info('Signer already exists, using existing signer');
                    return duplicate;
                }
            }
            throw err;
        }
    }

    /**
     * Get a signer by ID (`GET /accounts/{accountId}/signers/{signerId}`).
     *
     * @param signerId - The signer to fetch.
     * @param accountId - Override the client's default account ID.
     * @returns The signer:
     * ```jsonc
     * {
     *   "resource": "signer",
     *   "id": "100000000000000000000000a01",
     *   "full_name": "Example Signer",
     *   "email": "signer@example.com",
     *   "whatsapp_phone_number": null,
     *   "government_id": "12ABC34501DE35",
     *   "has_accepted_terms": false
     * }
     * ```
     * @throws {ValidationError} If `signerId` is missing or no account ID is available.
     * @throws {ApiError} `404` if the signer does not exist.
     *
     * @example
     * ```ts
     * const signer = await client.signers.get('100000000000000000000000a01');
     * ```
     */
    async get(signerId: string, accountId?: string): Promise<ISigner> {
        const id = this.accountId(accountId);
        const sid = this.requireId(signerId, 'Signer ID');
        return this.call('Failed to fetch signer', () =>
            this.http.get(
                `/accounts/${this.pathSegment(id, 'Account ID')}/signers/${this.pathSegment(sid, 'Signer ID')}`,
            ),
        );
    }

    /**
     * List signers for the workspace (`GET /accounts/{accountId}/signers`).
     * Pagination info (if any) is attached in `meta`.
     *
     * @param params - `page`, `per-page`, and `search` (matches `full_name` or
     * `email`). The server clamps `per-page` to {@link MAX_LIST_PAGE_SIZE}
     * (50); a larger value is not rejected, it is silently reduced.
     * @param accountId - Override the client's default account ID.
     * @returns The matching signers, with pagination in `meta`. Each item:
     * ```jsonc
     * {
     *   "id": "100000000000000000000000a01",
     *   "full_name": "Example Signer",
     *   "email": "signer@example.com",
     *   "whatsapp_phone_number": null,
     *   "has_accepted_terms": false
     * }
     * ```
     * @throws {ValidationError} For a missing workspace ID or malformed filters.
     * @throws {ApiError} `400` for invalid filters, `404` for an unknown workspace.
     *
     * @example
     * ```ts
     * const { data, meta } = await client.signers.list({
     *   search: 'ana',
     *   'per-page': 20,
     * });
     * ```
     */
    async list(params: ISignerListParams = {}, accountId?: string): Promise<ISignerListResponse> {
        const id = this.accountId(accountId);
        return this.callList<ISigner>('Failed to list signers', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/signers`, {
                params: cleanListParams(params),
            }),
        );
    }

    /**
     * Update a signer (`PUT /accounts/{accountId}/signers/{signerId}`). A name
     * can always be updated. A verified email or WhatsApp channel cannot change
     * while it belongs to an in-flight document; changing an unverified channel
     * rotates its access/verification codes, so resend the notification.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "full_name": "Example Signer",
     *   "email": "signer@example.com",
     *   "whatsapp_phone_number": "+5548999990000",
     *   "government_id": "12.ABC.345/01DE-35"
     * }
     * ```
     *
     * @param signerId - The signer to update.
     * @param payload - Fields to change. `government_id` is sent as given (the
     * API normalizes it and keeps CNPJ letters); the legacy `cpf` extension is
     * stripped to digits.
     * @param accountId - Override the client's default account ID.
     * @returns The updated signer (as with create, `cpf` is never echoed back):
     * ```jsonc
     * {
     *   "resource": "signer",
     *   "id": "100000000000000000000000a01",
     *   "full_name": "Ana Souza Lima",
     *   "email": "ana@example.com",
     *   "whatsapp_phone_number": null,
     *   "government_id": "12ABC34501DE35",
     *   "has_accepted_terms": false
     * }
     * ```
     * @throws {ValidationError} If `signerId` is missing, the payload changes no
     * field or carries a malformed value, or no account ID is available.
     * @throws {ApiError} `400` for an invalid field (`code` `InvalidEmail` for an
     * undeliverable new e-mail) or when the change would replace an e-mail or
     * WhatsApp number the signer verified on an in-flight document; `403` when a
     * role, membership or OAuth scope refuses it; `404` if the signer does not
     * exist.
     *
     * @example
     * ```ts
     * await client.signers.update('100000000000000000000000a01', {
     *   full_name: 'Ana Souza Lima',
     *   government_id: '390.533.447-05',
     * });
     * ```
     */
    async update(
        signerId: string,
        payload: IUpdateSignerPayload,
        accountId?: string,
    ): Promise<ICreateSignerResponse> {
        const id = this.accountId(accountId);
        const sid = this.requireId(signerId, 'Signer ID');
        validateUpdateSignerPayload(payload);
        return this.call('Failed to update signer', () =>
            this.http.put(
                `/accounts/${this.pathSegment(id, 'Account ID')}/signers/${this.pathSegment(sid, 'Signer ID')}`,
                { ...normaliseSignerPayload(payload), ...clearedContacts(payload) },
            ),
        );
    }

    /**
     * Delete a signer (`DELETE /accounts/{accountId}/signers/{signerId}`).
     *
     * @param signerId - The signer to delete.
     * @param accountId - Override the client's default account ID.
     * @returns Nothing on success (resolves to `void`).
     * @throws {ValidationError} If `signerId` is missing or no account ID is available.
     * @throws {ApiError} `400` once the signer is on any document, whatever the
     * document's status; `404` if the signer does not exist.
     *
     * @example
     * ```ts
     * await client.signers.delete('100000000000000000000000a01');
     * ```
     */
    async delete(signerId: string, accountId?: string): Promise<void> {
        const id = this.accountId(accountId);
        const sid = this.requireId(signerId, 'Signer ID');
        return this.callVoid('Failed to delete signer', () =>
            this.http.delete(
                `/accounts/${this.pathSegment(id, 'Account ID')}/signers/${this.pathSegment(sid, 'Signer ID')}`,
            ),
        );
    }

    /**
     * Find a signer by exact email
     * (`GET /accounts/{accountId}/signers?search={email}`), using the API's
     * `search` filter to narrow the page first. Returns `null` if none match.
     *
     * `search` is a substring match across signer fields, so the result is
     * re-filtered here for an exact, case-insensitive email match.
     *
     * Page size is pinned to {@link MAX_LIST_PAGE_SIZE}, the largest page the
     * server actually returns. Pages are searched until an exact match is found
     * or the result set ends, so substring matches cannot hide an existing signer.
     *
     * A `404` from the underlying list is treated as "no match" and mapped to
     * `null`; any other {@link ApiError} propagates.
     *
     * @param email - Exact email address to look for.
     * @param accountId - Override the client's default account ID.
     * @returns The matching {@link ISigner}, or `null` if none match. A hit
     * looks like:
     * ```jsonc
     * {
     *   "id": "100000000000000000000000a01",
     *   "full_name": "Ana Souza",
     *   "email": "ana@example.com",
     *   "whatsapp_phone_number": null,
     *   "has_accepted_terms": false
     * }
     * ```
     * @throws {ValidationError} If `email` is not a valid address.
     * @throws {ApiError} If the list request fails with a status other than 404.
     *
     * @example
     * ```ts
     * const signer = await client.signers.findByEmail('ana@example.com');
     * if (signer) console.log(signer.id);
     * ```
     */
    async findByEmail(email: string, accountId?: string): Promise<ISigner | null> {
        this.assertEmail(email);
        try {
            const lower = email.toLowerCase();
            for (let page = 1; ; page++) {
                const { data, meta } = await this.list(
                    { search: email, 'per-page': MAX_LIST_PAGE_SIZE, page },
                    accountId,
                );
                const match = data.find((s) => (s.email ?? '').toLowerCase() === lower);
                if (match) return match;
                if (data.length === 0 || (meta?.last_page !== undefined
                    ? page >= meta.last_page
                    : data.length < MAX_LIST_PAGE_SIZE)) return null;
            }
        } catch (err) {
            if (err instanceof ApiError && err.statusCode === 404) {
                return null;
            }
            throw err;
        }
    }

    private assertEmail(email: string): void {
        if (!isEmail(email)) {
            throw new ValidationError('Invalid email address', { email });
        }
    }
}

/** Validate a create payload without performing a request. */
export function validateCreateSignerPayload(payload: ICreateSignerPayload): void {
    if (!payload || typeof payload !== 'object') {
        throw new ValidationError('Signer payload is required');
    }
    if (typeof payload.full_name !== 'string' || !payload.full_name.trim()) {
        throw new ValidationError('full_name is required');
    }
    const phone = payload.whatsapp_phone_number ?? payload.phone;
    if (payload.email !== undefined && !isEmail(payload.email)) {
        throw new ValidationError('Invalid email address', { email: payload.email });
    }
    validateOptionalPhone(phone);
    validateOptionalDigits(payload.cpf, 'cpf');
    validateOptionalDigits(payload.government_id, 'government_id');
}

/** Validate the fields supplied to a partial signer update. */
function validateUpdateSignerPayload(payload: IUpdateSignerPayload): void {
    if (!payload || typeof payload !== 'object') {
        throw new ValidationError('Signer update payload is required');
    }

    const hasSupportedField = [
        payload.full_name,
        payload.email,
        payload.whatsapp_phone_number,
        payload.phone,
        payload.cpf,
        payload.government_id,
    ].some((value) => value !== undefined);
    if (!hasSupportedField) {
        throw new ValidationError('Signer update must include at least one field');
    }
    if (
        payload.full_name !== undefined &&
        (typeof payload.full_name !== 'string' || !payload.full_name.trim())
    ) {
        throw new ValidationError('full_name cannot be empty');
    }
    if (payload.email !== undefined && !isClear(payload.email) && !isEmail(payload.email)) {
        throw new ValidationError('Invalid email address', { email: payload.email });
    }

    const phone = updatePhone(payload);
    if (!isClear(phone)) validateOptionalPhone(phone);
    validateOptionalDigits(payload.cpf, 'cpf');
    if (!isClear(payload.government_id)) validateOptionalDigits(payload.government_id, 'government_id');
}

/** `null` or `''` clears `email`, `whatsapp_phone_number` and `government_id` on update. */
function isClear(value: unknown): value is null | '' {
    return value === null || value === '';
}

/** Prefer `whatsapp_phone_number`, keeping an explicit `null` instead of falling back to `phone`. */
function updatePhone(payload: IUpdateSignerPayload): string | null | undefined {
    return payload.whatsapp_phone_number !== undefined ? payload.whatsapp_phone_number : payload.phone;
}

function validateOptionalDigits(value: string | undefined, field: 'cpf' | 'government_id'): void {
    if (value === undefined) return;
    if (typeof value !== 'string' || value.replace(/\D/g, '').length === 0) {
        throw new ValidationError(`${field} must contain digits`);
    }
}

function validateOptionalPhone(value: string | undefined): void {
    if (value === undefined) return;
    if (!isPhoneNumber(value)) {
        throw new ValidationError('whatsapp_phone_number must be a phone number');
    }
}

function normaliseSignerPayload(
    payload: ICreateSignerPayload | IUpdateSignerPayload,
): Record<string, unknown> {
    const normalised: Record<string, unknown> = {
        full_name: payload.full_name,
        email: payload.email,
        whatsapp_phone_number: payload.whatsapp_phone_number ?? payload.phone,
    };

    if (payload.cpf) {
        normalised['cpf'] = payload.cpf.replace(/\D/g, '');
    }

    // Sent as given: the API normalizes formatting itself, and a CNPJ may contain letters.
    if (payload.government_id) {
        normalised['government_id'] = payload.government_id.trim();
    }

    return cleanParams(normalised);
}

/** The `null` / `''` values that clear a field on update, which cleaning would drop. */
function clearedContacts(payload: IUpdateSignerPayload): Record<string, null | ''> {
    const cleared: Record<string, null | ''> = {};
    const candidates = {
        email: payload.email,
        whatsapp_phone_number: updatePhone(payload),
        government_id: payload.government_id,
    };
    for (const [key, value] of Object.entries(candidates)) {
        if (isClear(value)) cleared[key] = value;
    }
    return cleared;
}
