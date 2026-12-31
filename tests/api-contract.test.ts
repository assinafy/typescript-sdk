/**
 * Validate the checked-in coverage ledger against Assinafy's current OpenAPI
 * operation set and verify that every referenced SDK method is exported. This
 * intentionally checks normalized method/path pairs rather than a byte hash,
 * so harmless prose/schema-description edits do not create false alarms while
 * endpoint additions/removals and stale method references do.
 */

import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { AssinafyClient } from '../src';
import { SDK_USER_AGENT } from '../src/support/transport';

const SPEC_URL = 'https://api.assinafy.com.br/v1/docs/openapi.json';
const COVERAGE_FILE = new URL('../docs/API_COVERAGE.md', import.meta.url);
const HTTP_METHODS = new Set(['GET', 'POST', 'PUT', 'PATCH', 'DELETE']);
const EXPECTED_CONTRACT_FINGERPRINT = '108b720f49c82b1d91da6b9fa9998c52d1573ae93396521a6577ec529ecd01f8';
const NON_CONTRACT_KEYS = new Set([
    'description',
    'summary',
    'operationId',
    'example',
    'examples',
    'externalDocs',
]);
const NAMED_CONTRACT_MAPS = new Set([
    'properties', 'patternProperties', '$defs', 'definitions', 'schemas',
    'parameters', 'responses', 'headers', 'requestBodies', 'securitySchemes',
    'links', 'callbacks',
]);

interface OpenApiDocument {
    openapi?: string;
    paths?: Record<string, Record<string, unknown>>;
    components?: Record<string, unknown>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
    return value !== null && typeof value === 'object' && !Array.isArray(value);
}

/** A named component schema of the spec. */
function schemaOf(spec: OpenApiDocument, name: string): unknown {
    return at(spec, 'components', 'schemas', name);
}

/** An operation's JSON request-body schema. */
function requestSchema(spec: OpenApiDocument, path: string, method: string): unknown {
    return at(spec, 'paths', path, method, 'requestBody', 'content', 'application/json', 'schema');
}

/** The keys of an object, or none. */
function keysOf(value: unknown): string[] {
    return isRecord(value) ? Object.keys(value) : [];
}

function at(value: unknown, ...segments: Array<string | number>): unknown {
    let current = value;
    for (const segment of segments) {
        if (typeof segment === 'number') {
            if (!Array.isArray(current)) return undefined;
            current = current[segment];
        } else {
            if (!isRecord(current)) return undefined;
            current = current[segment];
        }
    }
    return current;
}

function sameMembers(value: unknown, expected: readonly (string | null)[]): boolean {
    return Array.isArray(value)
        && value.length === expected.length
        && expected.every((item) => value.includes(item));
}

function assertContract(condition: unknown, message: string): asserts condition {
    if (!condition) throw new Error(`OpenAPI structural drift: ${message}`);
}

function normalizedContract(value: unknown, namedEntries = false): unknown {
    if (Array.isArray(value)) return value.map((item) => normalizedContract(item));
    if (!isRecord(value)) return value;

    return Object.fromEntries(
        Object.keys(value)
            .filter((key) => namedEntries || !NON_CONTRACT_KEYS.has(key))
            .sort()
            .map((key) => [key, normalizedContract(value[key], NAMED_CONTRACT_MAPS.has(key))]),
    );
}

function validateFingerprintNormalization(): void {
    for (const name of NON_CONTRACT_KEYS) {
        const fingerprint = (type: string, description: string): string => contractFingerprint({
            components: { schemas: { [name]: { description, properties: { [name]: { type } } } } },
        });
        assertContract(fingerprint('string', 'first') === fingerprint('string', 'second'),
            'fingerprints must ignore prose annotations');
        assertContract(fingerprint('string', 'first') !== fingerprint('number', 'first'),
            'fingerprints must retain schema names and payload properties named like annotations');
    }
}

function contractFingerprint(spec: OpenApiDocument): string {
    const contract = normalizedContract({
        openapi: spec.openapi,
        paths: spec.paths,
        components: spec.components,
    });
    return createHash('sha256').update(JSON.stringify(contract)).digest('hex');
}

function parameter(
    spec: OpenApiDocument,
    path: string,
    method: string,
    name: string,
): Record<string, unknown> | undefined {
    const parameters = at(spec, 'paths', path, method, 'parameters');
    if (!Array.isArray(parameters)) return undefined;
    return parameters
        .map((candidate: unknown) => {
            const ref = at(candidate, '$ref');
            return typeof ref === 'string' ? at(spec, ...ref.split('/').slice(1)) : candidate;
        })
        .find((candidate): candidate is Record<string, unknown> =>
            isRecord(candidate) && candidate['name'] === name);
}

function validateProductionStructure(spec: OpenApiDocument): number {
    let checked = 0;
    const requireValue = (condition: unknown, message: string): void => {
        assertContract(condition, message);
        checked++;
    };

    const workspace = '/v1/accounts/{accountId}';
    for (const [path, operations] of Object.entries(spec.paths ?? {})) {
        if (!path.startsWith(workspace)) continue;
        for (const [method, operation] of Object.entries(operations)) {
            if (HTTP_METHODS.has(method.toUpperCase())) {
                requireValue(isRecord(at(operation, 'responses', '404')), `${method} ${path} must document missing resources`);
            }
        }
    }
    for (const resource of ['signers', 'tags', 'templates', 'documents', 'webhooks']) {
        requireValue(isRecord(at(spec, 'paths', `${workspace}/${resource}`, 'get', 'responses', '400')),
            `${resource} list must document invalid filters`);
    }
    for (const method of ['put', 'post']) {
        requireValue(isRecord(at(spec, 'paths', `${workspace}/documents/{documentId}/tags`, method, 'responses', '400')),
            `${method} document tags must document invalid inputs`);
    }
    requireValue(
        at(requestSchema(spec, '/v1/accounts/{accountId}', 'put'), 'properties', 'require_mfa', 'type') === 'boolean'
            && at(schemaOf(spec, 'Account'), 'properties', 'require_mfa', 'type') === 'boolean'
            && at(schemaOf(spec, 'AuthAccount'), 'properties', 'require_mfa', 'type') === 'boolean',
        'workspace MFA policy must be a boolean on update and read',
    );
    requireValue(
        at(requestSchema(spec, '/v1/accounts/{accountId}/document-retention', 'put'), '$ref')
            === '#/components/schemas/DocumentRetentionSetting'
            && sameMembers(at(schemaOf(spec, 'DocumentRetentionSetting'), 'properties', 'period', 'enum'),
                ['P3M', 'P6M', 'P12M', 'P24M', 'P60M', null]),
        'workspace retention must accept the five calendar periods and null',
    );
    requireValue(
        sameMembers(at(schemaOf(spec, 'DocumentRetention'), 'required'), ['deletes_on', 'kept'])
            && sameMembers(at(schemaOf(spec, 'HiddenDocument'), 'required'), ['id', 'name', 'hidden_on', 'erases_on'])
            && at(schemaOf(spec, 'DocumentVerification'), 'properties', 'erased_at', 'format') === 'date-time',
        'retention state, restoration dates or verification timestamp changed',
    );
    requireValue(
        sameMembers(at(parameter(spec, '/v1/accounts/{accountId}/documents/search', 'get', 'expand'), 'schema', 'enum'),
            ['awaiting_certification'])
            && at(schemaOf(spec, 'Document'), 'properties', 'awaiting_certification', 'type') === 'boolean',
        'document search must support the certification queue flag',
    );
    requireValue(
        at(spec, 'paths', '/v1/signers/{signerId}/documents', 'get', 'responses', '200', 'content',
            'application/json', 'schema', 'allOf', 1, 'properties', 'data', 'items', 'allOf', 1,
            'properties', 'is_readable', 'type') === 'boolean',
        'signer document lists must describe the readability flag',
    );
    const activitiesPath = '/v1/documents/{documentId}/activities';
    const activitiesParameters = at(spec, 'paths', activitiesPath, 'get', 'parameters');
    for (const name of ['Page', 'PerPage']) {
        requireValue(
            Array.isArray(activitiesParameters) && activitiesParameters.some(
                (entry: unknown) => at(entry, '$ref') === `#/components/parameters/${name}`,
            ),
            `document activities must accept ${name}`,
        );
    }
    requireValue(
        at(parameter(spec, activitiesPath, 'get', 'sort'), 'in') === 'query'
            && at(parameter(spec, activitiesPath, 'get', 'sort'), 'schema', 'type') === 'string',
        'document activities must accept sort',
    );
    requireValue(
        at(spec, 'components', 'parameters', 'PerPage', 'schema', 'maximum') === 50,
        'list page size must be capped at 50 (MAX_LIST_PAGE_SIZE)',
    );

    requireValue(
        at(parameter(spec, '/v1/documents/{documentId}', 'delete', 'unassigned_only'), 'schema', 'type') === 'boolean',
        'document deletion must support the unassigned_only guard',
    );
    const pades = at(spec, 'paths', '/v1/signers/downloads/{token}/pades', 'get');
    requireValue(
        sameMembers(at(pades, 'security'), [])
            && at(pades, 'responses', '200', 'content', 'application/pdf', 'schema', 'format') === 'binary'
            && isRecord(at(pades, 'responses', '302')) && isRecord(at(pades, 'responses', '404')),
        'sent PAdES links must return a PDF, expired-link redirect or missing-artifact error',
    );
    const fields = '/v1/accounts/{accountId}/fields';
    for (const body of [requestSchema(spec, fields, 'post'), requestSchema(spec, fields + '/{fieldId}', 'put')]) {
        requireValue(
            at(body, 'properties', 'choices', 'items', 'type') === 'string'
                && sameMembers(at(body, 'properties', 'display', 'enum'), ['menu', 'radio', null]),
            'choice fields must accept labels and a nullable layout',
        );
    }
    const signItem = at(requestSchema(spec, '/v1/documents/{documentId}/assignments/{assignmentId}', 'post'), 'items');
    const variants = at(signItem, 'properties', 'value', 'oneOf');
    requireValue(
        sameMembers(at(signItem, 'required'), ['itemId', 'fieldId', 'pageId'])
            && Array.isArray(variants)
            && sameMembers(variants.flatMap((variant) => at(variant, 'type')), ['string', 'null', 'number', 'boolean']),
        'collect signing must accept optional text, numeric, boolean or null values',
    );
    const scheduledAuth = at(spec, 'paths', '/v1/accounts/{accountId}/scheduled-sends', 'get', 'security');
    requireValue(
        Array.isArray(scheduledAuth)
            && scheduledAuth.some((entry) => sameMembers(at(entry, 'oauth2'), ['documents:read', 'documents:write'])),
        'listing scheduled sends requires both document scopes',
    );

    const documentArtifacts = at(
        parameter(spec, '/v1/documents/{documentId}/download/{artifactName}', 'get', 'artifactName'),
        'schema',
        'enum',
    );
    requireValue(
        Array.isArray(documentArtifacts) && documentArtifacts.includes('pades'),
        'document downloads must include pades',
    );
    requireValue(
        sameMembers(
            at(parameter(spec, '/v1/signers/{signerId}/documents/{documentId}/download/{artifactName}',
                'get', 'artifactName'), 'schema', 'enum'),
            ['original'],
        ),
        'signer downloads must offer only original',
    );

    for (const path of [
        '/v1/documents/{documentId}/assignments',
        '/v1/documents/{documentId}/assignments/estimate-cost',
        '/v1/accounts/{accountId}/templates/{templateId}/documents',
        '/v1/accounts/{accountId}/templates/{templateId}/documents/estimate-cost',
    ]) {
        const methods = at(
            spec,
            'paths',
            path,
            'post',
            'requestBody',
            'content',
            'application/json',
            'schema',
            'properties',
            'signers',
            'items',
            'properties',
            'verification_method',
            'enum',
        );
        requireValue(
            sameMembers(methods, ['Email', 'Whatsapp', 'DigitalCertificate', 'IdDocumentFaceMatchBasic']),
            `${path} verification methods changed`,
        );
    }
    const templateSigner = at(
        spec,
        'paths',
        '/v1/accounts/{accountId}/templates/{templateId}/documents',
        'post',
        'requestBody',
        'content',
        'application/json',
        'schema',
        'properties',
        'signers',
        'items',
    );
    const templateSignerProperties = at(templateSigner, 'properties');
    requireValue(
        sameMembers(at(templateSigner, 'required'), ['role_id'])
            && isRecord(templateSignerProperties)
            && sameMembers(
                Object.keys(templateSignerProperties),
                [
                    'role_id',
                    'id',
                    'email',
                    'name',
                    'whatsapp_phone_number',
                    'verification_method',
                    'notification_methods',
                    'embedded',
                    'step',
                    'sign_as',
                ],
            ),
        'template signer identity and channel fields changed',
    );

    requireValue(
        at(
            spec,
            'paths',
            '/v1/documents/{documentId}/assignments',
            'post',
            'requestBody',
            'content',
            'application/json',
            'schema',
            'properties',
            'entries',
            'items',
            'properties',
            'fields',
            'items',
            'properties',
            'display_settings',
            '$ref',
        ) === '#/components/schemas/DisplaySettings',
        'assignment display_settings must reference DisplaySettings',
    );
    requireValue(
        isRecord(at(
            spec,
            'paths',
            '/v1/accounts/{accountId}/signers/{signerId}',
            'put',
            'requestBody',
            'content',
            'application/json',
            'schema',
            'properties',
            'government_id',
        )),
        'signer update must include government_id',
    );
    requireValue(
        at(
            spec,
            'paths',
            '/v1/signers/self',
            'get',
            'responses',
            '200',
            'content',
            'application/json',
            'schema',
            'allOf',
            1,
            'properties',
            'data',
            '$ref',
        ) === '#/components/schemas/SignerSelf',
        'signers/self must return SignerSelf',
    );
    requireValue(
        at(parameter(spec, '/v1/signature', 'post', 'reuse'), 'schema', 'type') === 'boolean',
        'signature reuse must be a boolean query parameter',
    );
    const preferenceProperties = at(
        spec,
        'components',
        'schemas',
        'NotificationPreferences',
        'properties',
    );
    requireValue(
        isRecord(preferenceProperties)
            && sameMembers(Object.keys(preferenceProperties), [
                'DocumentCompleted',
                'SignerDeclined',
                'DocumentCancelled',
                'DocumentAboutToExpire',
                'DocumentExpired',
                'DocumentExpirationReset',
                'DocumentProcessingFailed',
                'TemplateProcessingFailed',
                'SignerWhatsappFailed',
                'SignerEmailFailed',
                'ContractRenewalNotice',
                'ContractExpiring',
                'ContractExpired',
                'ContractRenewed',
                'PlanLimitNear',
                'PlanLimitReached',
            ]),
        'NotificationPreferences keys changed',
    );
    const contractStatuses = ['draft', 'active', 'expired', 'terminated'];
    const relationTypes = ['amendment', 'renewal', 'termination'];
    requireValue(
        sameMembers(
            at(spec, 'components', 'schemas', 'DocumentContract', 'properties', 'status', 'enum'),
            contractStatuses,
        )
            && at(spec, 'components', 'schemas', 'Document', 'properties', 'has_contract', 'type') === 'boolean',
        'contract status or document has_contract changed',
    );
    requireValue(
        sameMembers(
            at(spec, 'components', 'schemas', 'DocumentContractAmendment', 'properties',
                'relation_type', 'enum'),
            relationTypes,
        )
            && sameMembers(
                at(spec, 'components', 'schemas', 'DocumentContractAmendment', 'properties',
                    'status', 'enum'),
                ['pending', 'applied'],
            ),
        'contract amendment relation or lifecycle states changed',
    );
    const contractInputProperties = at(
        spec, 'components', 'schemas', 'DocumentContractInput', 'properties',
    );
    requireValue(
        isRecord(contractInputProperties)
            && sameMembers(Object.keys(contractInputProperties), [
                'status',
                'counterparty_name',
                'counterparty_taxpayer_id',
                'value',
                'currency',
                'start_date',
                'end_date',
                'auto_renew',
                'renewal_term_months',
                'notice_period_days',
                'owner_id',
                'metadata',
                'external_references',
                'parent_document_id',
                'relation_type',
                'updated_at',
            ])
            && sameMembers(at(contractInputProperties, 'status', 'enum'), contractStatuses)
            && sameMembers(at(contractInputProperties, 'relation_type', 'enum'), relationTypes),
        'DocumentContractInput fields changed',
    );
    requireValue(
        sameMembers(
            at(parameter(spec, '/v1/accounts/{accountId}/contracts', 'get', 'status'),
                'schema', 'items', 'enum'),
            contractStatuses,
        )
            && at(parameter(spec, '/v1/accounts/{accountId}/contracts', 'get', 'ending_within_days'),
                'schema', 'maximum') === 3650,
        'contract list filters changed',
    );
    requireValue(
        at(spec, 'components', 'schemas', 'Assignment', 'properties', 'signing_urls', 'items', '$ref')
            === '#/components/schemas/SigningUrl'
            && at(spec, 'components', 'schemas', 'SigningUrl', 'properties', 'signer_id', 'type') === 'string'
            && sameMembers(at(spec, 'components', 'schemas', 'SigningUrl', 'properties', 'url', 'type'), ['string', 'null'])
            && at(spec, 'components', 'schemas', 'SigningUrl', 'properties', 'embedded', 'type') === 'boolean',
        'assignment signing URL shape changed',
    );
    requireValue(
        isRecord(at(
            spec,
            'components',
            'schemas',
            'AssignmentSigner',
            'allOf',
            1,
            'properties',
            'notification_history',
        )),
        'AssignmentSigner must include notification_history',
    );
    const agreementCode = at(
        spec,
        'components',
        'schemas',
        'DocumentVerification',
        'properties',
        'agreement_code',
    );
    requireValue(
        sameMembers(at(agreementCode, 'type'), ['string', 'null']),
        'DocumentVerification must expose a nullable agreement_code',
    );
    requireValue(
        at(spec, 'components', 'schemas', 'WebhookEndpoint', 'properties', 'signing_enabled', 'type') === 'boolean'
            && at(spec, 'components', 'schemas', 'WebhookEndpointSecret', 'properties', 'secret', 'type') === 'string',
        'WebhookEndpoint must expose signing_enabled and WebhookEndpointSecret a string secret',
    );
    const webhookDispatchProperties = at(
        spec, 'components', 'schemas', 'WebhookDispatch', 'properties',
    );
    requireValue(
        at(spec, 'components', 'schemas', 'WebhookEndpoint', 'properties', 'is_held', 'type') === 'boolean'
            && sameMembers(
                at(spec, 'components', 'schemas', 'WebhookEndpoint', 'properties', 'held_since', 'type'),
                ['integer', 'null'],
            )
            && isRecord(webhookDispatchProperties)
            && sameMembers(
                Object.keys(webhookDispatchProperties),
                [
                    'resource', 'id', 'event', 'activity_id', 'endpoint_id', 'endpoint',
                    'payload', 'delivered', 'webhook_id', 'attempt', 'kind', 'will_retry',
                    'duration_ms', 'http_status', 'response_body', 'error', 'created_at', 'updated_at',
                ],
            ),
        'webhook hold and delivery-attempt fields changed',
    );
    const createEndpointBody = at(
        spec, 'paths', '/v1/accounts/{accountId}/webhooks/endpoints', 'post', 'requestBody',
        'content', 'application/json', 'schema',
    );
    requireValue(
        sameMembers(at(createEndpointBody, 'required'), ['url', 'email', 'events'])
            && at(createEndpointBody, 'properties', 'signing_enabled', 'type') === 'boolean',
        'Webhook endpoint create body must require url/email/events and accept signing_enabled',
    );
    requireValue(
        at(spec, 'paths', '/v1/accounts/{accountId}/webhooks/endpoints', 'post', 'responses',
            '200', 'content', 'application/json', 'schema', 'allOf', 1, 'properties', 'data',
            'allOf', 1, 'properties', 'secret', 'type') === 'string',
        'Webhook endpoint creation must return its signing secret',
    );
    requireValue(
        at(spec, 'paths', '/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}', 'put',
            'responses', '200', 'content', 'application/json', 'schema', 'allOf', 1,
            'properties', 'data', 'allOf', 1, 'properties', 'secret', 'type') === 'string',
        'Webhook endpoint update must return a newly generated signing secret',
    );
    requireValue(
        at(parameter(spec, '/v1/accounts/{accountId}/webhooks/endpoints', 'delete', 'url'), 'required') === true,
        'Webhook deletion by URL must require the url query parameter',
    );
    requireValue(
        at(parameter(spec, '/v1/accounts/{accountId}/webhooks/endpoints', 'get', 'url'), 'schema', 'type') === 'string',
        'Webhook endpoint listing must accept the exact url filter',
    );
    requireValue(
        sameMembers(at(spec, 'paths', '/v1/signers/identity-verification', 'post', 'requestBody',
            'content', 'application/json', 'schema', 'required'), ['consent'])
            && at(spec, 'paths', '/v1/signers/identity-verification', 'post', 'security', 0,
                'signerAccessCode') instanceof Array,
        'Identity verification must require explicit consent and signer-code authentication',
    );
    requireValue(
        sameMembers(at(spec, 'paths', '/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/identity-verification/review',
            'post', 'requestBody', 'content', 'application/json', 'schema', 'properties', 'decision', 'enum'), ['Approved', 'Rejected'])
            && at(spec, 'components', 'schemas', 'SignerIdentityReview', 'properties', 'reason_codes',
                'items', 'properties', 'description', 'type') === 'string',
        'Identity reviews must retain their decision values and reason descriptions',
    );
    const displayRequired = at(spec, 'components', 'schemas', 'DisplaySettings', 'required');
    requireValue(
        Array.isArray(displayRequired)
            && ['left', 'top', 'width', 'height', 'fontSize'].every((key) =>
                displayRequired.includes(key)),
        'DisplaySettings required geometry changed',
    );
    const oauthFlow = at(
        spec,
        'components',
        'securitySchemes',
        'oauth2',
        'flows',
        'authorizationCode',
    );
    requireValue(
        at(oauthFlow, 'authorizationUrl') === 'https://auth.assinafy.com.br/oauth/authorize'
            && at(oauthFlow, 'tokenUrl') === 'https://api.assinafy.com.br/v1/oauth/token',
        'OAuth authorization/token endpoints changed',
    );
    const oauthScopes = at(oauthFlow, 'scopes');
    requireValue(
        isRecord(oauthScopes)
            && [
                'documents:read',
                'documents:write',
                'templates:read',
                'templates:write',
                'account:read',
                'webhooks:write',
                'teams:read',
                'teams:write',
                'openid',
                'profile',
                'email',
                'offline_access',
            ].every((scope) => scope in oauthScopes),
        'OAuth scope catalog changed',
    );
    for (const [path, schema] of [
        ['/v1/oauth/token', 'OAuthTokenRequest'],
        ['/v1/oauth/revoke', 'OAuthRevokeRequest'],
    ] as const) {
        // The SDK sends these bodies form-encoded (RFC 6749, RFC 7009).
        requireValue(
            at(
                spec,
                'paths',
                path,
                'post',
                'requestBody',
                'content',
                'application/x-www-form-urlencoded',
                'schema',
                '$ref',
            ) === `#/components/schemas/${schema}`,
            `${path} must accept a form-encoded ${schema}`,
        );
    }
    const tokenProperties = at(spec, 'components', 'schemas', 'OAuthTokenRequest', 'properties');
    const grantTypes = at(tokenProperties, 'grant_type', 'enum');
    requireValue(
        Array.isArray(grantTypes)
            && grantTypes.length === 3
            && grantTypes.includes('authorization_code')
            && grantTypes.includes('refresh_token')
            // The third grant is reserved for Assinafy's internal service clients.
            && grantTypes.includes('urn:ietf:params:oauth:grant-type:token-exchange'),
        'OAuth token endpoint grant types changed',
    );
    requireValue(
        isRecord(at(tokenProperties, 'code_verifier')),
        'OAuth token endpoint must keep PKCE code_verifier',
    );
    const statsProperties = at(spec, 'components', 'schemas', 'DocumentStatsRow', 'properties');
    requireValue(
        isRecord(statsProperties)
            && [
                'period',
                'documents_uploaded',
                'documents_sent',
                'signature_requests',
                'signature_requests_notification_email',
                'signature_requests_notification_whatsapp',
                'signature_requests_verification_email',
                'signature_requests_verification_whatsapp',
                'signature_requests_verification_digital_certificate',
                'signature_requests_viewed',
                'signature_requests_completed',
                'documents_certified',
            ].every((key) => key in statsProperties),
        'DocumentStatsRow notification/verification counters changed',
    );
    validateSigningSurfaces(spec, requireValue);
    validateTeamsAndIdentity(spec, requireValue);
    return checked;
}

/** Teams, team filing, account identity, signer language and delivery events. */
function validateTeamsAndIdentity(
    spec: OpenApiDocument,
    requireValue: (condition: unknown, message: string) => void,
): void {
    const teams = '/v1/accounts/{accountId}/teams';
    const nullableTeam = (path: string, method: string): boolean =>
        sameMembers(at(requestSchema(spec, path, method), 'required'), ['team_id'])
            && sameMembers(at(requestSchema(spec, path, method), 'properties', 'team_id', 'type'), ['string', 'null']);

    requireValue(
        sameMembers(keysOf(at(schemaOf(spec, 'Team'), 'properties')),
            ['resource', 'id', 'name', 'visibility', 'member_ids', 'created_at', 'updated_at'])
            && sameMembers(at(schemaOf(spec, 'Team'), 'properties', 'visibility', 'enum'), ['team', 'sender'])
            && sameMembers(keysOf(at(schemaOf(spec, 'TeamCredentialReach'), 'properties')), ['user_id', 'api_key', 'oauth_grants'])
            && sameMembers(at(requestSchema(spec, teams, 'post'), 'required'), ['name'])
            && sameMembers(at(requestSchema(spec, `${teams}/{teamId}/members`, 'post'), 'required'), ['user_ids'])
            && at(parameter(spec, `${teams}/{teamId}`, 'delete', 'team_id'), 'allowEmptyValue') === true,
        'team shape, creation, membership or deletion target changed',
    );
    requireValue(
        nullableTeam(`${teams}/{teamId}/move`, 'put')
            && nullableTeam('/v1/documents/{documentId}/team', 'put')
            && nullableTeam('/v1/accounts/{accountId}/envelopes/{envelopeId}/team', 'put')
            && at(requestSchema(spec, '/v1/accounts/{accountId}/members/{userId}/credentials', 'put'),
                'properties', 'oauth_grants', 'additionalProperties', 'type') === 'boolean',
        'team moves or credential reach bodies changed',
    );
    requireValue(
        at(spec, 'paths', '/v1/accounts/{accountId}/documents', 'post', 'requestBody', 'content',
            'multipart/form-data', 'schema', 'properties', 'team_id', 'type') === 'string'
            && isRecord(at(requestSchema(spec, '/v1/accounts/{accountId}/templates/{templateId}/documents', 'post'), 'properties', 'team_id'))
            && isRecord(at(schemaOf(spec, 'Document'), 'properties', 'team_id'))
            && isRecord(at(schemaOf(spec, 'DocumentEnvelope'), 'properties', 'team_id')),
        'documents and envelopes must carry team_id',
    );
    requireValue(
        sameMembers(keysOf(at(schemaOf(spec, 'AccountIdentity'), 'properties')), [
            'resource', 'id', 'name', 'taxpayer_id', 'phone_number', 'email', 'municipal_inscription',
            'state_inscription', 'company', 'address', 'created_at', 'updated_at',
        ])
            && sameMembers(keysOf(at(requestSchema(spec, '/v1/accounts/{accountId}/customer', 'put'), 'properties')), [
                'name', 'taxpayer_id', 'phone_number', 'email', 'municipal_inscription',
                'state_inscription', 'company', 'address',
            ]),
        'account identity shape or update body changed',
    );
    requireValue(
        sameMembers(at(requestSchema(spec, '/v1/signers/language', 'put'), 'properties', 'language', 'enum'), ['pt-BR', 'en'])
            && Array.isArray(at(spec, 'paths', '/v1/signers/language', 'put', 'security', 0, 'signerAccessCode'))
            && sameMembers(at(schemaOf(spec, 'Signer'), 'properties', 'language', 'enum'), ['pt-BR', 'en', null]),
        'signer language selection changed',
    );
    requireValue(
        sameMembers(at(schemaOf(spec, 'AccountUsage'), 'properties', 'type', 'enum'), ['plan', 'custom_contract'])
            && isRecord(at(schemaOf(spec, 'AccountUsage'), 'properties', 'features'))
            && at(schemaOf(spec, 'SignerIdentityReview'), 'properties', 'provider') === undefined,
        'account usage or identity review shape changed',
    );
    requireValue(
        ['signature_request_delivery_failed', 'signature_request_delivered', 'signature_request_opened']
            .every((event) => isRecord(at(spec, 'webhooks', event))),
        'delivery webhook events changed (update WebhookEventType)',
    );
}

/** Contracts behind envelopes, embedded signing, signer reads and refusal codes. */
function validateSigningSurfaces(
    spec: OpenApiDocument,
    requireValue: (condition: unknown, message: string) => void,
): void {

    const envelopes = '/v1/accounts/{accountId}/envelopes';
    requireValue(
        sameMembers(keysOf(at(schemaOf(spec, 'EnvelopeCreateRequest'), 'properties')),
            ['name', 'message', 'reminder', 'max_total_credits', 'signers', 'documents', 'allow_handoff', 'require_signature_image',
                'hide_signers', 'hide_signer_count'])
            && sameMembers(at(schemaOf(spec, 'EnvelopeCreateRequest'), 'properties', 'allow_handoff', 'type'), ['boolean', 'null'])
            && sameMembers(keysOf(at(schemaOf(spec, 'EnvelopeCreateRequest'), 'properties', 'signers', 'items', 'properties')),
                ['id', 'verification_method', 'notification_methods', 'embedded', 'sign_as'])
            && sameMembers(keysOf(at(schemaOf(spec, 'EnvelopeDocumentRequest'), 'properties')),
                ['id', 'method', 'entries', 'signer_ids', 'expires_at', 'copy_receiver_ids'])
            && at(schemaOf(spec, 'EnvelopeCreateRequest'), 'properties', 'signers', 'maxItems') === 20
            && at(schemaOf(spec, 'EnvelopeCreateRequest'), 'properties', 'documents', 'maxItems') === 20,
        'envelope creation body changed',
    );
    requireValue(
        at(schemaOf(spec, 'EnvelopeDocumentRequest'), 'properties', 'entries', 'items', 'properties', 'fields', 'minItems') === undefined,
        'collect envelope pages must allow an empty fields list',
    );
    requireValue(
        sameMembers(
            at(parameter(spec, `${envelopes}/{envelopeId}/download/{artifactName}`, 'get', 'artifactName'), 'schema', 'enum'),
            ['original', 'certificated', 'certificate-page', 'pades', 'bundle'],
        )
            && sameMembers(at(parameter(spec, envelopes, 'get', 'status'), 'schema', 'enum'), ['open', 'closed'])
            && sameMembers(keysOf(at(requestSchema(spec, `${envelopes}/{envelopeId}`, 'patch'), 'properties')),
                ['name', 'message', 'document_ids']),
        'envelope artifacts, filters or update body changed',
    );
    for (const path of [envelopes, '/v1/accounts/{accountId}/templates/{templateId}/documents']) {
        requireValue(
            at(parameter(spec, path, 'post', 'Idempotency-Key'), 'in') === 'header',
            `${path} must accept an Idempotency-Key header`,
        );
    }
    const assignmentBody = requestSchema(spec, '/v1/documents/{documentId}/assignments', 'post');
    for (const body of [assignmentBody, requestSchema(spec, '/v1/documents/{documentId}/assignments/estimate-cost', 'post')]) {
        const approver = at(body, 'properties', 'approvers', 'items');
        requireValue(sameMembers(at(body, 'properties', 'allow_handoff', 'type'), ['boolean', 'null'])
            && sameMembers(at(approver, 'required'), ['id'])
            && sameMembers(at(approver, 'properties', 'verification_method', 'enum'), ['Email', 'Whatsapp']),
        'assignment and estimate approval requirements changed');
    }
    for (const [method, path] of [['get', 'workflow'], ['post', 'approve'], ['post', 'handoff']] as const) {
        requireValue(Array.isArray(at(spec, 'paths', `/v1/signers/${path}`, method, 'security', 0, 'signerAccessCode')),
            `signers/${path} must use a signer access code`);
    }
    const replacement = requestSchema(spec, '/v1/documents/{documentId}/signers/{signerId}/replacement', 'post');
    const handoff = requestSchema(spec, '/v1/signers/handoff', 'post');
    requireValue(sameMembers(at(replacement, 'required'), ['document_ids', 'signer_id', 'reason'])
        && sameMembers(at(replacement, 'properties', 'max_total_credits', 'type'), ['number', 'null'])
        && sameMembers(at(handoff, 'required'), ['document_ids', 'full_name', 'reason'])
        && [replacement, handoff].every(body => at(body, 'properties', 'reason', 'maxLength') === 255),
    'signer replacement or handoff payload changed');
    requireValue(at(requestSchema(spec, '/v1/signers/approve', 'post'), 'properties', 'scrolled_to_end', 'type') === 'boolean',
        'approval must accept a boolean scroll declaration in the body');
    requireValue(
        sameMembers(at(assignmentBody, 'properties', 'max_total_credits', 'type'), ['number', 'null'])
            && at(assignmentBody, 'properties', 'signers', 'items', 'properties', 'embedded', 'type') === 'boolean',
        'assignment creation must accept a nullable max_total_credits and embedded signers',
    );
    requireValue(
        // `signers` is optional so a collect assignment can take them from its fields.
        at(assignmentBody, 'required') === undefined
            && sameMembers(
                (at(assignmentBody, 'properties', 'expires_at', 'oneOf') as unknown[] | undefined)?.map((option) => at(option, 'type')),
                ['string', 'integer', 'null'],
            ),
        'assignment creation must keep signers optional and accept date, Unix-time or null deadlines',
    );
    const assignmentReminder = at(requestSchema(spec, '/v1/documents/{documentId}/assignments', 'post'),
        'properties', 'reminder', 'enum');
    const envelopeReminder = at(schemaOf(spec, 'EnvelopeCreateRequest'), 'properties', 'reminder', 'enum');
    requireValue(
        Array.isArray(assignmentReminder)
            && assignmentReminder.length === 3
            && assignmentReminder.includes('daily')
            && assignmentReminder.includes('weekly')
            && assignmentReminder.includes(null)
            && Array.isArray(envelopeReminder)
            && envelopeReminder.length === 3
            && envelopeReminder.includes('daily')
            && envelopeReminder.includes('weekly')
            && envelopeReminder.includes(null),
        'assignment and envelope automatic reminder values changed',
    );
    requireValue(
        Array.isArray(at(spec, 'paths', '/v1/signers/stop-reminders', 'put', 'security', 0,
            'signerAccessCode'))
            && at(spec, 'paths', '/v1/signers/stop-reminders', 'put', 'requestBody') === undefined
            && at(spec, 'paths', '/v1/signers/stop-reminders', 'put', 'responses', '200',
                'content', 'application/json', 'schema', 'allOf', 1, 'properties', 'data', 'type') === 'array',
        'stopping automatic reminders must use signer-code authentication and no body',
    );
    requireValue(
        sameMembers(at(requestSchema(spec, '/v1/accounts/{accountId}/embed-origins', 'post'), 'required'), ['origin'])
            && sameMembers(keysOf(at(schemaOf(spec, 'EmbedSession'), 'properties')), ['url', 'expires_at'])
            && isRecord(at(spec, 'paths', '/v1/documents/{documentId}/assignments/{assignmentId}/signers/{signerId}/embed-sessions', 'post')),
        'embedded signing origins or sessions changed',
    );
    requireValue(
        sameMembers(keysOf(at(schemaOf(spec, 'NotificationPolicyEvents'), 'properties')), [
            'DocumentCompleted', 'SignerDeclined', 'DocumentCancelled', 'DocumentAboutToExpire',
            'DocumentExpired', 'DocumentExpirationReset', 'DocumentProcessingFailed',
            'TemplateProcessingFailed', 'SignerWhatsappFailed', 'SignerEmailFailed', 'ContractRenewalNotice',
            'ContractExpiring', 'ContractExpired', 'ContractRenewed', 'SignerViewed',
            'SignerSigned', 'SignerIdentityReviewRequired',
        ])
            && sameMembers(keysOf(at(schemaOf(spec, 'PushPreferences'), 'properties')), [
                'SignerViewed', 'SignerSigned', 'DocumentCompleted', 'SignerDeclined',
                'DocumentAboutToExpire', 'DocumentExpired', 'SignerIdentityReviewRequired',
                'SignerWhatsappFailed',
            ]),
        'notification policy or push preference keys changed',
    );
    requireValue(
        sameMembers(at(schemaOf(spec, 'Account'), 'properties', 'signing_features', 'required'), [
            'DigitalCertificate', 'VerificationIdDocumentFaceMatchBasic', 'WhatsappNotification',
            'Embed', 'Teams',
        ])
            && at(parameter(spec, '/v1/accounts/{accountId}', 'get', 'expand'), 'in') === 'query',
        'account signing features changed',
    );
    requireValue(
        at(requestSchema(spec, '/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}/secret/rotate', 'post'),
            'properties', 'keep_previous', 'type') === 'boolean'
            && isRecord(at(spec, 'paths', '/v1/accounts/{accountId}/webhooks/endpoints/{endpointId}/test', 'post')),
        'webhook secret rotation overlap or test delivery changed',
    );
    requireValue(
        sameMembers(at(parameter(spec, '/v1/sign', 'get', 'expand'), 'schema', 'items', 'enum'), ['envelope', 'require_scroll_to_end'])
            && at(parameter(spec, '/v1/sign', 'get', 'document_id'), 'in') === 'query'
            && sameMembers(at(parameter(spec, '/v1/documents/{documentId}', 'get', 'expand'), 'schema', 'items', 'enum'),
                ['envelope_id', 'envelope'])
            && at(spec, 'components', 'parameters', 'SignedRender', 'name') === 'artifact'
            && at(parameter(spec, '/v1/signers/{signerId}/documents', 'get', 'envelope_id'), 'in') === 'query',
        'signing and document read expansions changed',
    );
    requireValue(
        sameMembers(keysOf(at(requestSchema(spec, '/v1/documents/{documentId}/signers/confirm-data', 'put'), 'properties')),
            ['email', 'whatsapp_phone_number', 'has_accepted_terms'])
            && sameMembers(at(schemaOf(spec, 'SigningDocument'), 'required'),
                ['id', 'name', 'status', 'current_signer', 'is_signer_access_closed', 'certified_copy']),
        'signer confirm-data body or signing document shape changed',
    );
    requireValue(
        at(schemaOf(spec, 'ErrorEnvelope'), 'properties', 'code', 'type') === 'string'
            && sameMembers(at(schemaOf(spec, 'ErrorEnvelope'), 'properties', 'errors', 'items', 'required'), ['field', 'code', 'message']),
        'error envelope code or field errors changed',
    );
}

/** Capacities, JPEG signatures, watchers and scheduled sends. */
function validateSchedulingStructure(spec: OpenApiDocument): number {
    let checked = 0;
    const check = (condition: unknown, message: string): void => {
        assertContract(condition, message);
        checked++;
    };
    const body = (path: string): unknown =>
        at(spec, 'paths', path, 'post', 'requestBody', 'content', 'application/json', 'schema');
    const capacities = [
        'Sign', 'Approve', 'Acknowledge', 'Party', 'Witness', 'Intervening', 'Receipt',
        'IssuerEndorserGuarantor', 'IssuerEndorserGuarantorSurety', 'Surety', 'PartySurety',
        'JointDebtor', 'PartyJointDebtor', 'ContractingParty', 'ContractedParty',
        'Landlord', 'Tenant', 'Buyer', 'Seller', 'AttorneyInFact', 'LegalRepresentative',
        'Employer', 'Employee',
    ];
    const assignment = '/v1/documents/{documentId}/assignments';
    const template = '/v1/accounts/{accountId}/templates/{templateId}';
    for (const request of [
        body(assignment), body(`${assignment}/estimate-cost`),
        body(`${template}/documents`), body(`${template}/documents/estimate-cost`),
        schemaOf(spec, 'EnvelopeCreateRequest'),
    ]) {
        check(sameMembers(at(request, 'properties', 'signers', 'items', 'properties', 'sign_as', 'enum'),
            [...capacities, null]), 'signer capacities must match across create and estimate requests');
    }
    check(sameMembers(at(body(assignment), 'properties', 'entries', 'items', 'properties', 'fields', 'items',
        'properties', 'sign_as', 'enum'), capacities), 'collect fields must identify the signer capacity');
    const costSigner = at(body(`${assignment}/estimate-cost`), 'properties', 'signers', 'items', 'properties');
    check(at(costSigner, 'id', 'type') === 'string' && at(costSigner, 'embedded', 'type') === 'boolean',
        'estimates must identify a signer in two capacities');
    for (const path of [assignment, '/v1/documents/{documentId}/scheduled-sends']) {
        check(sameMembers(at(body(path), 'properties', 'require_scroll_to_end', 'type'), ['boolean', 'null']),
            `${path} must accept a scroll requirement`);
    }
    for (const request of [
        body(assignment), body('/v1/documents/{documentId}/scheduled-sends'),
        body(`${template}/documents`), schemaOf(spec, 'EnvelopeCreateRequest'),
    ]) {
        check(sameMembers(at(request, 'properties', 'require_signature_image', 'type'), ['boolean', 'null']),
            'every send must accept the signature image requirement');
    }
    for (const path of [assignment, `${template}/documents`, '/v1/accounts/{accountId}/envelopes']) {
        check(at(parameter(spec, path, 'post', 'Idempotency-Key'), 'in') === 'header'
            && at(spec, 'paths', path, 'post', 'responses', '409', 'content', 'application/json', 'schema',
                'allOf', 1, '$ref') === '#/components/schemas/SendConflict',
        `${path} must deduplicate the Idempotency-Key`);
    }
    for (const path of ['/v1/accounts', ...['documents', 'fields', 'signers', 'tags', 'teams']
        .map((name) => `/v1/accounts/{accountId}/${name}`)]) {
        check(at(parameter(spec, path, 'post', 'Idempotency-Key'), 'in') === 'header',
            `${path} must deduplicate the Idempotency-Key`);
    }
    for (const request of [
        body(assignment), body(`${assignment}/estimate-cost`), body('/v1/documents/{documentId}/scheduled-sends'),
        body(`${template}/documents`), body(`${template}/documents/estimate-cost`), schemaOf(spec, 'EnvelopeCreateRequest'),
    ]) {
        check(['hide_signers', 'hide_signer_count'].every((name) =>
            sameMembers(at(request, 'properties', name, 'type'), ['boolean', 'null'])), 'every send must accept hidden signers');
    }
    for (const request of [body(assignment), schemaOf(spec, 'EnvelopeDocumentRequest')]) {
        const field = at(request, 'properties', 'entries', 'items', 'properties', 'fields', 'items', 'properties');
        check(at(field, 'field_name', 'maxLength') === 255
            && sameMembers(at(field, 'field_required', 'type'), ['boolean', 'null']), 'placed fields must accept a name and a required flag');
    }
    check(sameMembers(at(requestSchema(spec, '/v1/accounts/{accountId}/signers/{signerId}', 'put'), 'properties', 'cancel_previous_links', 'type'),
        ['boolean', 'null']), 'signer updates must accept cancel_previous_links');
    for (const suffix of ['', '/search']) {
        for (const name of ['status', 'method', 'tags', 'sort', 'envelope_id']) {
            check(at(parameter(spec, `/v1/signers/{signerId}/documents${suffix}`, 'get', name), 'in') === 'query',
                `signer documents${suffix} must accept ${name}`);
        }
    }
    const scroll = at(spec, 'components', 'parameters', 'ScrolledToEnd');
    check(at(scroll, 'name') === 'scrolled_to_end' && at(scroll, 'in') === 'query'
        && at(scroll, 'schema', 'type') === 'boolean', 'scroll declaration must be a boolean query parameter');
    for (const [path, method] of [[`${assignment}/{assignmentId}`, 'post'], ['/v1/signers/documents/sign-multiple', 'put']] as const) {
        const params = at(spec, 'paths', path, method, 'parameters');
        check(Array.isArray(params) && params.some(p => at(p, '$ref') === '#/components/parameters/ScrolledToEnd'),
            `${path} must accept the scroll declaration`);
    }
    const move = requestSchema(spec, `${template}/team`, 'put');
    check(sameMembers(at(move, 'required'), ['team_id'])
        && sameMembers(at(move, 'properties', 'team_id', 'type'), ['string', 'null'])
        && isRecord(at(schemaOf(spec, 'Template'), 'properties', 'team_id')), 'template team filing changed');
    check(isRecord(at(spec, 'paths', '/v1/signature', 'post', 'requestBody', 'content', 'image/jpeg')),
        'signature uploads must accept JPEG');
    check(at(spec, 'paths', '/v1/documents/{documentId}/watchers', 'put', 'requestBody',
        'content', 'application/json', 'schema', 'properties', 'watcher_ids', 'maxItems') === 10,
    'watcher sets must be bounded to ten contacts');
    const item = at(schemaOf(spec, 'AssignmentItem'), 'properties');
    check(at(item, 'signer', 'oneOf', 1, 'type') === 'null', 'item signers must be nullable (IAssignmentItem)');
    check([item, at(schemaOf(spec, 'TemplateFieldPlacement'), 'properties')].every((properties) =>
        at(properties, 'display_settings', '$ref') === '#/components/schemas/StoredDisplaySettings')
        && ['left', 'top', 'width', 'height', 'fontSize'].every((name) =>
            sameMembers(at(schemaOf(spec, 'StoredDisplaySettings'), 'properties', name, 'type'), ['number', 'string'])),
    'stored placements must return numbers or text (AssignmentDisplaySettings)');
    check(sameMembers(keysOf(at(schemaOf(spec, 'DocumentContractAmendment'), 'properties', 'terms', 'properties')), [
        'value', 'currency', 'start_date', 'end_date', 'auto_renew', 'renewal_term_months', 'notice_period_days',
        'counterparty_name', 'counterparty_taxpayer_id', 'metadata',
    ]), 'contract amendment terms changed');
    check(sameMembers(keysOf(at(schemaOf(spec, 'RequestLocation'), 'properties')), [
        'city', 'region', 'region_code', 'postal_code', 'country', 'continent', 'latitude', 'longitude', 'timezone', 'metro_code',
    ]), 'request location keys changed (IRequestOrigin)');
    const scheduled = at(spec, 'components', 'schemas', 'ScheduledSend');
    check(sameMembers(at(scheduled, 'properties', 'status', 'enum'),
        ['pending', 'processing', 'sent', 'cancelled', 'failed'])
        && sameMembers(at(scheduled, 'required'), [
            'id', 'type', 'document_ids', 'status', 'send_at', 'next_attempt_at', 'assignment_id',
            'envelope_id', 'failure_reason', 'created_at', 'processed_at',
        ]), 'scheduled send state or required response fields changed');
    return checked;
}

function operationKey(method: string, path: string): string {
    return `${method.toUpperCase()} ${path}`;
}

function officialOperations(spec: OpenApiDocument): Set<string> {
    if (!spec.openapi || !spec.paths || typeof spec.paths !== 'object') {
        throw new Error('The downloaded document is not a valid OpenAPI document with paths.');
    }

    const operations = new Set<string>();
    for (const [path, pathItem] of Object.entries(spec.paths)) {
        if (!pathItem || typeof pathItem !== 'object') continue;
        for (const method of Object.keys(pathItem)) {
            const normalizedMethod = method.toUpperCase();
            if (HTTP_METHODS.has(normalizedMethod)) {
                operations.add(operationKey(normalizedMethod, path));
            }
        }
    }
    return operations;
}

function validateCoverage(markdown: string) {
    const client = new AssinafyClient({ maxRetries: 0 });
    const operations = new Set<string>();
    let appOnly = 0;
    let exportedMethods = 0;
    for (const line of markdown.split(/\r?\n/u)) {
        const [, verb, path, sdkMethod, status] = line.split('|').map(column => column.trim().replace(/^`|`$/gu, ''));
        const method = verb?.toUpperCase() ?? '';
        if (!HTTP_METHODS.has(method) || !path?.startsWith('/')) continue;
        const key = operationKey(method, path);
        if (status !== 'Compatibility extension') {
            if (operations.has(key)) throw new Error(`Duplicate coverage row: ${key}`);
            operations.add(key);
            const url = new URL('markdown', SPEC_URL);
            url.searchParams.set('method', method.toLowerCase());
            url.searchParams.set('path', path);
            if (status === `[Not exposed](${url.href})` && sdkMethod === '—') {
                appOnly++;
                continue;
            }
            if (status !== `[Covered](${url.href})`) throw new Error(`Invalid operation reference: ${key}`);
        }
        const references = [...(sdkMethod ?? '').matchAll(/client\.([A-Za-z][A-Za-z0-9]*)\.([A-Za-z][A-Za-z0-9]*)\s*\(/gu)];
        if (references.length === 0) {
            throw new Error(`Coverage row has no parseable SDK reference: ${method} ${path}`);
        }
        for (const reference of references) {
            const resourceName = reference[1]!;
            const methodName = reference[2]!;
            const resource = (client as unknown as Record<string, unknown>)[resourceName];
            if (!resource || typeof resource !== 'object') {
                throw new Error(
                    `Coverage row references missing SDK resource client.${resourceName}: ${method} ${path}`,
                );
            }
            if (typeof (resource as Record<string, unknown>)[methodName] !== 'function') {
                throw new Error(
                    `Coverage row references missing SDK method client.${resourceName}.${methodName}: ${method} ${path}`,
                );
            }
            exportedMethods++;
        }
    }

    return { operations, exportedMethods, appOnly };
}

function difference(left: Set<string>, right: Set<string>): string[] {
    return [...left].filter((entry) => !right.has(entry)).sort();
}

/**
 * Confirm the OAuth discovery documents are actually served and agree with the
 * spec.
 *
 * They are the only part of the OAuth contract that does not live in the
 * OpenAPI document: an integration reads its endpoint URLs from them, so a
 * silent change there breaks every client without changing the spec at all.
 * RFC 8615 requires both to be bare metadata objects, not this API's envelope.
 */
async function validateOAuthDiscovery(authorizationUrl: string, tokenUrl: string): Promise<number> {
    const flow = { authorizationUrl, tokenUrl };
    const apiOrigin = new URL(tokenUrl).origin;

    const resourceMetadata = await fetchJson(`${apiOrigin}/.well-known/oauth-protected-resource`);
    const issuer = at(resourceMetadata, 'authorization_servers', 0);
    assertContract(
        typeof issuer === 'string' && issuer.length > 0,
        'protected-resource metadata lists no authorization server',
    );

    const serverMetadata = await fetchJson(`${issuer}/.well-known/oauth-authorization-server`);
    for (const [document, scopes] of [
        ['protected resource', at(resourceMetadata, 'scopes_supported')],
        ['authorization server', at(serverMetadata, 'scopes_supported')],
    ] as const) {
        assertContract(
            Array.isArray(scopes) && scopes.includes('webhooks:write'),
            `${document} no longer advertises webhooks:write`,
        );
    }
    for (const [metadataKey, specKey] of [
        ['issuer', undefined],
        ['authorization_endpoint', 'authorizationUrl'],
        ['token_endpoint', 'tokenUrl'],
    ] as const) {
        const published = at(serverMetadata, metadataKey);
        const expected = specKey === undefined ? issuer : at(flow, specKey);
        assertContract(
            published === expected,
            `authorization-server ${metadataKey} (${String(published)}) disagrees with ${String(expected)}`,
        );
    }
    assertContract(
        Array.isArray(at(serverMetadata, 'code_challenge_methods_supported'))
            && (at(serverMetadata, 'code_challenge_methods_supported') as string[]).includes('S256'),
        'authorization server no longer advertises PKCE S256',
    );
    assertContract(
        at(serverMetadata, 'authorization_response_iss_parameter_supported') === true,
        'authorization server no longer sets the RFC 9207 iss parameter',
    );
    return 7;
}

async function fetchJson(url: string): Promise<unknown> {
    const response = await fetch(url, {
        headers: { Accept: 'application/json', 'User-Agent': SDK_USER_AGENT },
        signal: AbortSignal.timeout(30_000),
    });
    assertContract(response.ok, `${url} answered HTTP ${response.status}`);
    return response.json();
}

async function main(): Promise<void> {
    validateFingerprintNormalization();
    const response = await fetch(SPEC_URL, {
        headers: { Accept: 'application/json', 'User-Agent': SDK_USER_AGENT },
        signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) {
        throw new Error(`OpenAPI download failed with HTTP ${response.status}.`);
    }

    const spec = (await response.json()) as OpenApiDocument;
    const currentContractFingerprint = contractFingerprint(spec);
    assertContract(
        currentContractFingerprint === EXPECTED_CONTRACT_FINGERPRINT,
        `full contract fingerprint changed (expected ${EXPECTED_CONTRACT_FINGERPRINT}, got ${currentContractFingerprint})`,
    );
    const official = officialOperations(spec);
    const structuralChecks = validateProductionStructure(spec) + validateSchedulingStructure(spec);
    const markdown = await readFile(COVERAGE_FILE, 'utf8');
    const { operations: coverage, exportedMethods, appOnly } = validateCoverage(markdown);
    const missing = difference(official, coverage);
    const stale = difference(coverage, official);

    if (missing.length > 0 || stale.length > 0) {
        if (missing.length > 0) console.error('Missing SDK coverage rows:\n' + missing.join('\n'));
        if (stale.length > 0) console.error('Rows absent from current OpenAPI:\n' + stale.join('\n'));
        throw new Error(
            `OpenAPI drift detected (${official.size} official, ${coverage.size} documented).`,
        );
    }

    const flow = at(spec, 'components', 'securitySchemes', 'oauth2', 'flows', 'authorizationCode');
    const discoveryChecks = await validateOAuthDiscovery(
        String(at(flow, 'authorizationUrl')), String(at(flow, 'tokenUrl')),
    );
    const operationFingerprint = createHash('sha256')
        .update([...official].sort().join('\n'))
        .digest('hex')
        .slice(0, 16);
    console.log(
        `PASS: ${official.size} operations, ${coverage.size - appOnly} covered and ${appOnly} app-only (${exportedMethods} references and ${structuralChecks + discoveryChecks} named contracts checked; operation-set sha256:${operationFingerprint}; full-contract sha256:${currentContractFingerprint.slice(0, 16)}).`,
    );
}

test('contract fingerprints retain payload names and ignore prose', validateFingerprintNormalization);

test('coverage links must describe the operation in the same row', () => {
    const row = '| GET | /v1/assignments | client.assignments.list() | [Covered](https://api.assinafy.com.br/v1/docs/markdown?method=get&path=%2Fv1%2Fassignments) |';
    expect(validateCoverage(row).exportedMethods).toBe(1);
    expect(() => validateCoverage(row.replace('method=get', 'method=post'))).toThrow('Invalid operation reference');
    expect(() => validateCoverage(row.replace('%2Fassignments', '%2Fsigners'))).toThrow('Invalid operation reference');
});

test.skipIf(process.env['ASSINAFY_CONTRACT_CHECK'] !== '1')(
    'published API operations, schemas, exports and OAuth discovery', main, 120_000,
);
