import type { AxiosInstance } from 'axios';
import type {
    ICreateFieldPayload,
    IFieldDefinition,
    IFieldType,
    IFieldValidateMultipleEntry,
    IFieldValidationMultipleResult,
    IFieldValidationResponse,
    IUpdateFieldPayload,
    Logger,
} from '../types';
import { ValidationError } from '../errors';
import { assertNonEmptyString, assertRecord, cleanListParams } from '../utils';
import { BaseResource } from './base';
import { withoutCredentials } from '../support/transport';

/**
 * Custom field definitions used by `collect` assignments.
 *
 * Covers the full Field Definition section of the API docs:
 *  - `POST /accounts/{id}/fields`
 *  - `GET /accounts/{id}/fields`
 *  - `GET /accounts/{id}/fields/{id}`
 *  - `PUT /accounts/{id}/fields/{id}`
 *  - `DELETE /accounts/{id}/fields/{id}`
 *  - `POST /accounts/{id}/fields/{id}/validate`
 *  - `POST /accounts/{id}/fields/validate-multiple`
 *  - `GET /field-types`
 *
 * Validation authenticates either with the workspace credentials or, during
 * the signing flow, with a signer access code alone: a code-authenticated call
 * runs on the credential-free transport, so the code never travels with the
 * API key or bearer token.
 */
export class FieldsResource extends BaseResource {
    private readonly signerHttp: AxiosInstance;

    constructor(
        http: AxiosInstance,
        defaultAccountId?: string,
        logger?: Logger,
        publicHttp?: AxiosInstance,
    ) {
        super(http, defaultAccountId, logger);
        this.signerHttp = withoutCredentials(publicHttp ?? http);
    }

    /**
     * Create a field definition (`POST /accounts/{accountId}/fields`).
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "type": "text",
     *   "name": "Reference",
     *   "regex": null,
     *   "is_required": true,
     *   "is_active": true
     * }
     * ```
     *
     * @param payload - The field to create. `type` and `name` are required;
     *   `type` must be one of the platform field types (see
     *   {@link FieldsResource.listTypes}); `regex` may be a string or `null`.
     *   `is_required` and the compatibility extension `is_active` default to
     *   `true` when omitted.
     * @param accountId - Override the client's default account ID.
     * @returns The created field definition. Response shape:
     * ```jsonc
     * {
     *   "resource": "field_definition",
     *   "id": "103ad21709d15eca8c48085b5b8f",
     *   "name": "Employee CPF",
     *   "type": "cpf",
     *   "regex": null,
     *   "is_pre_defined": false,
     *   "is_active": true,
     *   "is_required": true,
     *   "is_standard": false,
     *   "is_read_only": false,
     *   "is_visible": true
     * }
     * ```
     * @throws {ValidationError} If `type` or `name` is missing, or no account
     * ID is available.
     * @throws {ApiError} If the API rejects the request (e.g. `400` invalid type).
     *
     * @example
     * ```ts
     * const field = await client.fields.create({
     *   name: 'Employee CPF',
     *   type: 'cpf',
     *   is_required: true,
     * });
     * ```
     */
    async create(payload: ICreateFieldPayload, accountId?: string): Promise<IFieldDefinition> {
        assertRecord(payload, 'field payload');
        assertNonEmptyString(payload.type, 'field type');
        assertNonEmptyString(payload.name, 'field name');
        validateFieldPayload(payload);
        const id = this.accountId(accountId);
        const body: ICreateFieldPayload = { type: payload.type, name: payload.name };
        if (payload.regex !== undefined) body.regex = payload.regex;
        if (payload.is_required !== undefined) body.is_required = payload.is_required;
        if (payload.is_active !== undefined) body.is_active = payload.is_active;
        return this.call('Failed to create field definition', () =>
            this.http.post(`/accounts/${this.pathSegment(id, 'Account ID')}/fields`, body),
        );
    }

    /**
     * List field definitions for the workspace
     * (`GET /accounts/{accountId}/fields`).
     *
     * @param params - Filters.
     * @param params.include_inactive - Return inactive fields too.
     * @param params.include_standard - Also return the built-in standard fields
     *   (`signature`, `initial`, `signatureDate`).
     * @param accountId - Override the client's default account ID.
     * @returns The field definitions (a plain array — this endpoint is not
     * paginated). Each item:
     * ```jsonc
     * {
     *   "id": "field-example",
     *   "name": "CPF",
     *   "type": "cpf",
     *   "regex": null,
     *   "is_pre_defined": true,
     *   "is_active": true,
     *   "is_required": false,
     *   "is_standard": false,
     *   "is_read_only": false,
     *   "is_visible": true
     * }
     * ```
     * @throws {ValidationError} If no account ID is available.
     * @throws {ApiError} If the API rejects the request.
     *
     * @example
     * ```ts
     * const fields = await client.fields.list({ include_standard: true });
     * ```
     */
    async list(
        params: { include_inactive?: boolean; include_standard?: boolean } = {},
        accountId?: string,
    ): Promise<IFieldDefinition[]> {
        assertRecord(params, 'field list parameters');
        for (const key of ['include_inactive', 'include_standard'] as const) {
            if (params[key] !== undefined && typeof params[key] !== 'boolean') {
                throw new ValidationError(`${key} must be a boolean`);
            }
        }
        const id = this.accountId(accountId);
        return this.call('Failed to list field definitions', () =>
            this.http.get(`/accounts/${this.pathSegment(id, 'Account ID')}/fields`, {
                params: cleanListParams({
                    include_inactive: params.include_inactive,
                    include_standard: params.include_standard,
                }),
            }),
        );
    }

    /**
     * Get a single field definition by ID
     * (`GET /accounts/{accountId}/fields/{fieldId}`).
     *
     * @param fieldId - The field definition to fetch.
     * @param accountId - Override the client's default account ID.
     * @returns The field definition. Response shape:
     * ```jsonc
     * {
     *   "resource": "field_definition",
     *   "id": "103ad21709d15eca8c48085b5b8f",
     *   "name": "Employee CPF",
     *   "type": "cpf",
     *   "regex": null,
     *   "is_pre_defined": false,
     *   "is_active": true,
     *   "is_required": true,
     *   "is_standard": false,
     *   "is_read_only": false,
     *   "is_visible": true
     * }
     * ```
     * @throws {ValidationError} If `fieldId` or the account ID is missing.
     * @throws {ApiError} `404` if the field does not exist.
     *
     * @example
     * ```ts
     * const field = await client.fields.get('103ad21709d15eca8c48085b5b8f');
     * ```
     */
    async get(fieldId: string, accountId?: string): Promise<IFieldDefinition> {
        const id = this.accountId(accountId);
        const fid = this.requireId(fieldId, 'Field ID');
        return this.call('Failed to fetch field definition', () =>
            this.http.get(
                `/accounts/${this.pathSegment(id, 'Account ID')}/fields/${this.pathSegment(fid, 'Field ID')}`,
            ),
        );
    }

    /**
     * Update a field definition
     * (`PUT /accounts/{accountId}/fields/{fieldId}`).
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "name": "Customer reference",
     *   "regex": null,
     *   "is_active": true
     * }
     * ```
     *
     * @param fieldId - The field definition to update.
     * @param payload - Fields are `name`, nullable `regex`, and `is_active`;
     * `type` and `is_required` are compatibility extensions. A pre-defined
     * field (`is_pre_defined: true`) takes only `is_active`; the API silently
     * drops its other keys.
     * @param accountId - Override the client's default account ID.
     * @returns The updated field definition. Response shape:
     * ```jsonc
     * {
     *   "resource": "field_definition",
     *   "id": "103ad21709d15eca8c48085b5b8f",
     *   "name": "Employee CPF (renamed)",
     *   "type": "cpf",
     *   "regex": null,
     *   "is_pre_defined": false,
     *   "is_active": true,
     *   "is_required": true,
     *   "is_standard": false,
     *   "is_read_only": false,
     *   "is_visible": true
     * }
     * ```
     * @throws {ValidationError} If `fieldId` or the account ID is missing, or a
     * value has the wrong type.
     * @throws {ApiError} `400` for a standard field (`signature`, `initial`,
     * `signatureDate`), which cannot be updated, or a `type` that is standard or
     * not a manageable type; `404` if the field does not exist.
     *
     * @example
     * ```ts
     * await client.fields.update('103ad21709d15eca8c48085b5b8f', {
     *   name: 'Employee CPF (renamed)',
     *   is_active: false,
     * });
     * ```
     */
    async update(
        fieldId: string,
        payload: IUpdateFieldPayload,
        accountId?: string,
    ): Promise<IFieldDefinition> {
        assertRecord(payload, 'field payload');
        if (payload.type !== undefined) assertNonEmptyString(payload.type, 'field type');
        if (payload.name !== undefined) assertNonEmptyString(payload.name, 'field name');
        validateFieldPayload(payload);
        const id = this.accountId(accountId);
        const fid = this.requireId(fieldId, 'Field ID');
        const body: IUpdateFieldPayload = {};
        if (payload.type !== undefined) body.type = payload.type;
        if (payload.name !== undefined) body.name = payload.name;
        if (payload.regex !== undefined) body.regex = payload.regex;
        if (payload.is_required !== undefined) body.is_required = payload.is_required;
        if (payload.is_active !== undefined) body.is_active = payload.is_active;
        return this.call('Failed to update field definition', () =>
            this.http.put(
                `/accounts/${this.pathSegment(id, 'Account ID')}/fields/${this.pathSegment(fid, 'Field ID')}`,
                body,
            ),
        );
    }

    /**
     * Delete a field definition
     * (`DELETE /accounts/{accountId}/fields/{fieldId}`).
     *
     * Fails if the field has already been used by an assignment; deactivate it
     * via {@link FieldsResource.update} (`is_active: false`) instead.
     *
     * @param fieldId - The field definition to delete.
     * @param accountId - Override the client's default account ID.
     * @returns Nothing on success.
     * @throws {ValidationError} If `fieldId` or the account ID is missing.
     * @throws {ApiError} If the field is in use or does not exist.
     *
     * @example
     * ```ts
     * await client.fields.delete('103ad21709d15eca8c48085b5b8f');
     * ```
     */
    async delete(fieldId: string, accountId?: string): Promise<void> {
        const id = this.accountId(accountId);
        const fid = this.requireId(fieldId, 'Field ID');
        return this.callVoid('Failed to delete field definition', () =>
            this.http.delete(
                `/accounts/${this.pathSegment(id, 'Account ID')}/fields/${this.pathSegment(fid, 'Field ID')}`,
            ),
        );
    }

    /**
     * Validate a single value against a field definition
     * (`POST /accounts/{accountId}/fields/{fieldId}/validate`).
     *
     * Without `signerAccessCode` the call uses the workspace credentials. With
     * it, the code is sent as the `signer-access-code` query on the
     * credential-free transport, as a custom signing UI does.
     *
     * Request body (`application/json`):
     * ```jsonc
     * {
     *   "value": "Example value"
     * }
     * ```
     *
     * @param fieldId - The field definition to validate against.
     * @param value - The value to check (validated against the field's
     *   type/regex). Sent as `{ value }` in the request body.
     * @param options - Account override and optional `signerAccessCode`.
     * @param options.accountId - Override the client's default workspace.
     * @param options.signerAccessCode - Authenticate as the signer instead of the workspace.
     * @returns The validation result. Response shape:
     * ```jsonc
     * {
     *   "type": "text",
     *   "success": true,
     *   "error_message": ""
     * }
     * ```
     * @throws {ValidationError} If `fieldId` or the account ID is missing, or
     * `value` is `undefined`.
     * @throws {ApiError} `400` for a malformed request, `403` when the code or
     * credentials cannot reach the workspace, `404` for a field outside it, `410`
     * when the signer's access code is closed.
     *
     * @example
     * ```ts
     * const result = await client.fields.validate(
     *   '103ad21709d15eca8c48085b5b8f',
     *   '123.456.789-09',
     * );
     * if (!result.success) console.warn(result.error_message);
     * ```
     */
    async validate(
        fieldId: string,
        value: unknown,
        options: { signerAccessCode?: string; accountId?: string } = {},
    ): Promise<IFieldValidationResponse> {
        assertRecord(options, 'field validation options');
        validateSignerAccessCode(options.signerAccessCode);
        if (value === undefined) {
            throw new ValidationError('value is required');
        }
        const id = this.accountId(options.accountId);
        const fid = this.requireId(fieldId, 'Field ID');
        const params = options.signerAccessCode
            ? { 'signer-access-code': options.signerAccessCode }
            : undefined;
        return this.call('Failed to validate field value', () =>
            this.transportFor(options.signerAccessCode).post(
                `/accounts/${this.pathSegment(id, 'Account ID')}/fields/${this.pathSegment(fid, 'Field ID')}/validate`,
                { value },
                { params },
            ),
        );
    }

    /**
     * Validate multiple values at once
     * (`POST /accounts/{accountId}/fields/validate-multiple`).
     *
     * The request body is the array of `{ field_id, value }` entries itself
     * (not wrapped in an object). `signerAccessCode` authenticates as described
     * on {@link FieldsResource.validate}.
     *
     * Request body (`application/json`):
     * ```jsonc
     * [
     *   {
     *     "field_id": "field_example",
     *     "value": "Example value"
     *   }
     * ]
     * ```
     *
     * @param entries - Non-empty array of `{ field_id, value }` pairs.
     * @param options - Account override and optional `signerAccessCode`.
     * @param options.accountId - Override the client's default workspace.
     * @param options.signerAccessCode - Authenticate as the signer instead of the workspace.
     * @returns One validation result per entry. Response shape:
     * ```jsonc
     * [
     *   { "field_id": "field-cpf", "type": "cpf", "success": true, "error_message": "" },
     *   { "field_id": "field-name", "type": "text", "success": true, "error_message": "" }
     * ]
     * ```
     * @throws {ValidationError} If `entries` is empty or the account ID is missing.
     * @throws {ApiError} `400`, `403`, `404` or `410`, as for {@link FieldsResource.validate}.
     *
     * @example
     * ```ts
     * const results = await client.fields.validateMultiple(
     *   [
     *     { field_id: 'field-cpf', value: '123.456.789-09' },
     *     { field_id: 'field-name', value: 'Example Signer' },
     *   ],
     * );
     * ```
     */
    async validateMultiple(
        entries: IFieldValidateMultipleEntry[],
        options: { signerAccessCode?: string; accountId?: string } = {},
    ): Promise<IFieldValidationMultipleResult[]> {
        if (
            !Array.isArray(entries)
            || entries.length === 0
            || entries.some(
                (entry) =>
                    !entry
                    || typeof entry !== 'object'
                    || Array.isArray(entry)
                    || typeof entry.field_id !== 'string'
                    || !entry.field_id.trim()
                    || entry.value === undefined,
            )
        ) {
            throw new ValidationError('entries must contain a non-empty field_id and value');
        }
        assertRecord(options, 'field validation options');
        validateSignerAccessCode(options.signerAccessCode);
        const id = this.accountId(options.accountId);
        const params = options.signerAccessCode
            ? { 'signer-access-code': options.signerAccessCode }
            : undefined;
        const body = entries.map((entry) => ({
            field_id: entry.field_id,
            value: entry.value,
        }));
        return this.call('Failed to validate field values', () =>
            this.transportFor(options.signerAccessCode).post(
                `/accounts/${this.pathSegment(id, 'Account ID')}/fields/validate-multiple`,
                body,
                { params },
            ),
        );
    }

    /**
     * List the platform's supported field types (`GET /field-types`).
     *
     * The catalog is server-controlled. CPF validation expects 11 digits;
     * CNPJ accepts 14 characters, including letters A–Z in positions 1–12,
     * with numeric check digits in positions 13–14. Punctuation is ignored.
     *
     * @returns The current catalogue of field types. Response shape:
     * ```jsonc
     * [
     *   { "type": "personName", "name": "Nome" },
     *   { "type": "cpf", "name": "CPF" },
     *   { "type": "email", "name": "E-mail" },
     *   { "type": "text", "name": "Texto" }
     * ]
     * ```
     * @throws {ApiError} If the API rejects the request.
     *
     * @example
     * ```ts
     * const types = await client.fields.listTypes();
     * const cpf = types.find((t) => t.type === 'cpf');
     * ```
     */
    async listTypes(): Promise<IFieldType[]> {
        return this.call('Failed to list field types', () => this.http.get('/field-types'));
    }

    /** A signer access code must never travel with the workspace credentials. */
    private transportFor(signerAccessCode: string | undefined): AxiosInstance {
        return signerAccessCode === undefined ? this.http : this.signerHttp;
    }
}

function validateFieldPayload(payload: ICreateFieldPayload | IUpdateFieldPayload): void {
    if (
        payload.regex !== undefined
        && payload.regex !== null
        && typeof payload.regex !== 'string'
    ) {
        throw new ValidationError('regex must be a string or null');
    }
    for (const key of ['is_required', 'is_active'] as const) {
        if (payload[key] !== undefined && typeof payload[key] !== 'boolean') {
            throw new ValidationError(`${key} must be a boolean`);
        }
    }
}

function validateSignerAccessCode(value: unknown): void {
    if (value !== undefined) assertNonEmptyString(value, 'signerAccessCode');
}
