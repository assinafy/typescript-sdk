import { describe, expect, test } from 'bun:test';
import type { AxiosInstance } from 'axios';
import { ValidationError } from '../errors';
import { TeamResource } from './teams';

const team = {
    id: 'team-1',
    name: 'Legal',
    visibility: 'team',
    member_ids: ['user-1'],
    created_at: '2026-12-10T12:00:00Z',
    updated_at: '2026-12-10T12:00:00Z',
};
// Reach reads and updates carry no user_id; only addMembers() credentials do.
const reach = { api_key: false, oauth_grants: [{ id: 'grant-1', client: 'Example CRM', workspace_wide: false }] };
const added = { team, credentials: [{ user_id: 'user-1', ...reach }] };
const document = {
    id: 'doc-1', account_id: 'acc', name: 'nda.pdf', status: 'metadata_ready', team_id: 'team-1', tags: [],
    is_closed: false, created_at: '2026-12-10T12:00:00Z', updated_at: '2026-12-10T12:05:00Z',
};
const envelope = { id: 'env-1', name: 'Onboarding', message: null, documents: [], counts: null, signing_urls: [], team_id: null, created_at: '2026-12-10T12:00:00Z' };

type Call = { method: string; url: string; body?: unknown; config?: unknown };

function mockHttp() {
    const calls: Call[] = [];
    const reply = (data: unknown) => ({ status: 200, data: { status: 200, message: '', data } });
    const http = {
        get: async (url: string) => {
            calls.push({ method: 'GET', url });
            return reply(url.endsWith('/credentials') ? reach : [team]);
        },
        post: async (url: string, body?: unknown) => {
            calls.push({ method: 'POST', url, body });
            return reply(url.endsWith('/members') ? added : team);
        },
        put: async (url: string, body?: unknown) => {
            calls.push({ method: 'PUT', url, body });
            if (url.endsWith('/move')) return reply({ documents: 2, envelopes: 1, templates: 3 });
            if (url.includes('/templates/')) return reply({ id: 'tpl', ...body as object });
            if (url.endsWith('/credentials')) return reply(reach);
            if (url.startsWith('/documents/')) return reply(document);
            if (url.includes('/envelopes/')) return reply(envelope);
            return reply(team);
        },
        delete: async (url: string, config?: unknown) => {
            calls.push({ method: 'DELETE', url, config });
            return reply(url.includes('/members/') ? team : { deleted: true });
        },
    } as unknown as AxiosInstance;
    return { calls, resource: new TeamResource(http, 'acc') };
}

describe('TeamResource', () => {
    test('sends every team operation on its documented route and body', async () => {
        const { resource, calls } = mockHttp();
        expect(await resource.list()).toEqual([team]);
        expect(await resource.create({ name: 'Legal', visibility: 'sender' })).toEqual(team);
        await resource.update('team-1', { name: 'Legal and compliance' }, 'other');
        await resource.delete('team-1');
        await resource.delete('team-1', { team_id: 'team-2' });
        await resource.delete('team-1', { team_id: null });
        expect(await resource.addMembers('team-1', ['user-1'])).toEqual(added);
        expect(await resource.removeMember('team-1', 'user-1')).toEqual(team);
        expect(await resource.moveAll('team-1', null)).toEqual({ documents: 2, envelopes: 1, templates: 3 });
        await resource.moveAll('team-1', 'team-2');
        expect(await resource.moveDocument('doc-1', 'team-1')).toEqual(document);
        expect(await resource.moveEnvelope('env-1', null)).toEqual(envelope);
        expect((await resource.moveTemplate('tpl/1', 'team-1', 'other')).team_id).toBe('team-1');
        expect((await resource.moveTemplate('tpl', null)).team_id).toBeNull();
        expect(await resource.getCredentialReach('user-1')).toEqual(reach);
        await resource.setCredentialReach('user-1', { api_key: false, oauth_grants: { 'grant-1': true } });
        // An empty grant map changes nothing, as the API allows.
        expect(await resource.setCredentialReach('user-1', { api_key: false, oauth_grants: {} })).toEqual(reach);
        // A getter-backed narrowing still reaches the wire, read once.
        class Narrow { get api_key(): boolean { return false; } }
        await resource.setCredentialReach('user-1', new Narrow());
        let reads = 0;
        const flipping = { get 'grant-1'(): boolean { return reads++ > 0; } };
        await resource.setCredentialReach('user-1', { oauth_grants: flipping });
        // Getter-backed team settings are sent, not dropped.
        class SenderOnly { name = 'Legal'; get visibility(): 'sender' { return 'sender'; } }
        await resource.create(new SenderOnly());
        await resource.update('team-1', new SenderOnly());

        expect(calls).toEqual([
            { method: 'GET', url: '/accounts/acc/teams' },
            { method: 'POST', url: '/accounts/acc/teams', body: { name: 'Legal', visibility: 'sender' } },
            { method: 'PUT', url: '/accounts/other/teams/team-1', body: { name: 'Legal and compliance' } },
            { method: 'DELETE', url: '/accounts/acc/teams/team-1', config: {} },
            { method: 'DELETE', url: '/accounts/acc/teams/team-1', config: { params: { team_id: 'team-2' } } },
            // `null` (no team) must arrive as a present, empty parameter: axios drops null params.
            { method: 'DELETE', url: '/accounts/acc/teams/team-1', config: { params: { team_id: '' } } },
            { method: 'POST', url: '/accounts/acc/teams/team-1/members', body: { user_ids: ['user-1'] } },
            { method: 'DELETE', url: '/accounts/acc/teams/team-1/members/user-1', config: undefined },
            { method: 'PUT', url: '/accounts/acc/teams/team-1/move', body: { team_id: null } },
            { method: 'PUT', url: '/accounts/acc/teams/team-1/move', body: { team_id: 'team-2' } },
            { method: 'PUT', url: '/documents/doc-1/team', body: { team_id: 'team-1' } },
            { method: 'PUT', url: '/accounts/acc/envelopes/env-1/team', body: { team_id: null } },
            { method: 'PUT', url: '/accounts/other/templates/tpl%2F1/team', body: { team_id: 'team-1' } },
            { method: 'PUT', url: '/accounts/acc/templates/tpl/team', body: { team_id: null } },
            { method: 'GET', url: '/accounts/acc/members/user-1/credentials' },
            {
                method: 'PUT',
                url: '/accounts/acc/members/user-1/credentials',
                body: { api_key: false, oauth_grants: { 'grant-1': true } },
            },
            { method: 'PUT', url: '/accounts/acc/members/user-1/credentials', body: { api_key: false, oauth_grants: {} } },
            { method: 'PUT', url: '/accounts/acc/members/user-1/credentials', body: { api_key: false } },
            { method: 'PUT', url: '/accounts/acc/members/user-1/credentials', body: { oauth_grants: { 'grant-1': false } } },
            { method: 'POST', url: '/accounts/acc/teams', body: { name: 'Legal', visibility: 'sender' } },
            { method: 'PUT', url: '/accounts/acc/teams/team-1', body: { name: 'Legal', visibility: 'sender' } },
        ]);
    });

    test('rejects malformed input before requesting', async () => {
        const { resource, calls } = mockHttp();
        const requests = [
            () => resource.create({ name: ' ' }),
            () => resource.create(null as never),
            () => resource.update('team-1', 'Legal' as never),
            () => resource.update('', { name: 'Legal' }),
            // A blank visibility would fall back to `team` and widen a sender-only team.
            () => resource.update('team-1', { name: 'Legal', visibility: '' as never }),
            () => resource.create({ name: 'Legal', visibility: 'everyone' as never }),
            () => resource.delete('team-1', { team_id: '' }),
            () => resource.delete('team-1', null as never),
            () => resource.addMembers('team-1', []),
            () => resource.addMembers('team-1', ['']),
            () => resource.removeMember('team-1', '..'),
            () => resource.moveAll('team-1', ''),
            () => resource.moveAll('team-1', undefined as never),
            () => resource.moveDocument('doc-1', ' '),
            () => resource.moveEnvelope('', 'team-1'),
            () => resource.moveTemplate('..', null),
            () => resource.moveTemplate('tpl', ' '),
            () => resource.moveTemplate('tpl', undefined as never),
            () => resource.getCredentialReach(''),
            // A string reach could read as truthy server-side and widen access.
            () => resource.setCredentialReach('user-1', { api_key: 'false' as never }),
            () => resource.setCredentialReach('user-1', { oauth_grants: { 'grant-1': 1 as never } }),
            () => resource.setCredentialReach('user-1', { oauth_grants: [] as never }),
            // A Map would serialise as {} and silently change nothing.
            () => resource.setCredentialReach('user-1', { oauth_grants: new Map([['grant-1', false]]) as never }),
            () => resource.setCredentialReach('user-1', { oauth_grants: null as never }),
            () => new TeamResource({} as AxiosInstance).list(),
        ];
        for (const request of requests) await expect(request()).rejects.toBeInstanceOf(ValidationError);
        expect(calls).toHaveLength(0);
    });
});
