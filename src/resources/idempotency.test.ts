import { describe, expect, test } from 'bun:test';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { AssinafyClient } from '../client';
import { ValidationError } from '../errors';

const pdf = { buffer: Buffer.from('%PDF-1.4 example'), fileName: 'a.pdf' };

/** Every creation route that deduplicates an Idempotency-Key and takes it as an option. */
const creations: Array<[string, (client: AssinafyClient, options?: { idempotencyKey?: string }) => Promise<unknown>]> = [
    ['/v1/accounts', (client, options) => client.workspaces.create({ name: 'W' }, options)],
    ['/v1/accounts/acc/documents', (client, options) => client.documents.upload(pdf, options)],
    ['/v1/accounts/acc/fields', (client, options) => client.fields.create({ type: 'text', name: 'F' }, undefined, options)],
    ['/v1/accounts/acc/signers', (client, options) => client.signers.create({ full_name: 'S', email: null }, undefined, options)],
    ['/v1/accounts/acc/tags', (client, options) => client.tags.create({ name: 'T' }, undefined, options)],
    ['/v1/accounts/acc/teams', (client, options) => client.teams.create({ name: 'T', visibility: null }, undefined, options)],
];

describe('Idempotency-Key on creation routes', () => {
    test.each(creations)('POST %s replays a 429 with the same key and body, and only with a key', async (path, create) => {
        const requests: Array<{ url: string | undefined; key: string | string[] | undefined; body: string }> = [];
        const server = createServer((request, response) => {
            const chunks: Buffer[] = [];
            request.on('data', (chunk: Buffer) => chunks.push(chunk));
            request.on('end', () => {
                // The multipart boundary may differ between attempts; the parts may not.
                const body = Buffer.concat(chunks).toString('latin1').replace(/--[^\r\n]*[Bb]oundary[^\r\n]*/gu, '--');
                requests.push({ url: request.url, key: request.headers['idempotency-key'], body });
                const limited = requests.length % 2 === 1;
                response.writeHead(limited ? 429 : 200, { 'content-type': 'application/json', 'retry-after': '0' });
                response.end(JSON.stringify(limited ? { status: 429, message: 'Slow down' } : { status: 200, data: { id: 'created' } }));
            });
        });
        await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
        try {
            const client = new AssinafyClient({
                apiKey: 'k', accountId: 'acc', baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
            });
            expect(await create(client, { idempotencyKey: 'key-1' })).toEqual({ id: 'created' });
            expect(requests).toHaveLength(2);
            expect(requests[0]).toEqual(requests[1]!);
            expect(requests[0]).toMatchObject({ url: path, key: 'key-1' });
            expect(requests[0]!.body.length).toBeGreaterThan(0);
            await expect(create(client)).rejects.toMatchObject({ statusCode: 429 });
            expect(requests).toHaveLength(3);
            expect(requests[2]!.key).toBeUndefined();
            await expect(create(client, { idempotencyKey: ' ' })).rejects.toBeInstanceOf(ValidationError);
            await expect(create(client, null as never)).rejects.toBeInstanceOf(ValidationError);
            expect(requests).toHaveLength(3);
        } finally {
            await new Promise((resolve) => server.close(resolve));
        }
    });
});
