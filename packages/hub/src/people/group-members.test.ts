/** A person who never signed in is in the groups the catalog lists them in, until their first sign-in says. */
import { describe, expect, test } from 'bun:test';
import type { ObservedModel } from '@vantage/connectors';
import { bare, testUser } from '../testing.ts';
import { ensureUser, memberTeams } from '../auth/identity.ts';
import { pendingTrackerPerson } from '../auth/people.ts';
import { viewedPrincipal } from '../auth/view-as.ts';
import { groupPeopleInModel, replacePendingTeams } from './group-members.ts';

const at = '2026-11-01T00:00:00Z';
const entity = (id: string, type: string, name: string, facts: ObservedModel['entities'][string]['facts'] = {}): ObservedModel['entities'][string] => ({ key: `c:${id}`, source: 'c', id, type, name, facts, tags: [], firstObserved: at, observed: at, provenance: { source: 'c', sourceId: id, observed: at } });
const relation = (from: string, to: string, label: string): ObservedModel['relations'][string] => ({ key: `c:${from}>${to}#${label}#`, source: 'c', from, to, label, tags: [label], firstObserved: at, observed: at, provenance: { source: 'c', sourceId: `${from}>${to}`, observed: at } });

/** The checkout team, its sign-in group, and the people the catalog lists in it. */
function model(people: readonly string[]): ObservedModel {
  const persons = people.map((p) => entity(`person:${p}`, 'person', p, { email: `${p}@example.com` }));
  return {
    entities: Object.fromEntries([entity('team:checkout', 'team', 'Checkout'), entity('group:7f3a', 'group', 'Checkout People'), ...persons].map((e) => [e.key, e])),
    relations: Object.fromEntries([relation('team:checkout', 'group:7f3a', 'group'), ...people.map((p) => relation('team:checkout', `person:${p}`, 'people'))].map((r) => [r.key, r])),
  };
}

const setting = { kinds: ['team'], addresses: ['email'], groups: { team: 'group' }, groupClaim: 'name' as const, members: { team: 'people' } };

describe('groups before a first sign-in', () => {
  test('each group lists the addresses of the people its scope names; no members relation lists none', () => {
    expect(groupPeopleInModel(model(['grace', 'ada']), setting)).toEqual([{ group: 'Checkout People', people: [['grace@example.com'], ['ada@example.com']] }]);
    expect(groupPeopleInModel(model(['grace']), { ...setting, members: {} })).toEqual([]);
  });

  test('a pending person joins the teams of their groups, and leaves one the catalog stops listing; a signed-in person is never touched', async () => {
    const { ctx } = await bare();
    const ada = await testUser(ctx, 'ada', { groups: ['Ledger People'] });
    const org = ada.principal.orgId;
    await ctx.db.query("insert into person_addresses (org_id, address, user_id, source) values ($1, 'ada@example.com', $2, 'sign-in') on conflict do nothing", [org, ada.principal.userId]);
    const grace = await ctx.db.transaction((tx) => pendingTrackerPerson(tx, org, { address: 'tracker:jira.example.com/grace', email: 'grace@example.com', name: 'Grace Example' }));
    const adaTeams = await memberTeams(ctx.db, ada.principal.userId);

    expect(await replacePendingTeams(ctx.db, org, groupPeopleInModel(model(['grace', 'ada']), setting), ctx.log)).toEqual({ joined: 1, left: 0 });
    const checkout = (await ctx.db.query<{ id: string }>("select id from teams where org_id = $1 and external_group = 'Checkout People'", [org]))[0]!.id;
    expect(await memberTeams(ctx.db, grace)).toEqual([checkout]);
    expect(await memberTeams(ctx.db, ada.principal.userId)).toEqual(adaTeams);
    // An admin viewing as Grace sees what the group opens to them.
    const boss = await testUser(ctx, 'admin', { admin: true });
    expect((await viewedPrincipal(ctx.db, boss.principal, grace))?.teamIds).toEqual([checkout]);
    // The same fill again moves nothing.
    expect(await replacePendingTeams(ctx.db, org, groupPeopleInModel(model(['grace', 'ada']), setting), ctx.log)).toEqual({ joined: 0, left: 0 });

    expect(await replacePendingTeams(ctx.db, org, groupPeopleInModel(model(['ada']), setting), ctx.log)).toEqual({ joined: 0, left: 1 });
    expect(await memberTeams(ctx.db, grace)).toEqual([]);
  });

  test("a first sign-in's groups claim takes over from the catalog", async () => {
    const { ctx } = await bare();
    const org = (await testUser(ctx, 'ada')).principal.orgId;
    const grace = await ctx.db.transaction((tx) => pendingTrackerPerson(tx, org, { address: 'tracker:jira.example.com/grace', email: 'grace@example.com', name: 'Grace Example' }));
    await replacePendingTeams(ctx.db, org, groupPeopleInModel(model(['grace']), setting), ctx.log);
    const signedIn = await ensureUser(ctx.db, ctx.log, org, { subject: 'grace-subject', email: 'grace@example.com', groups: ['Ledger People'] });
    expect(signedIn.user.id).toBe(grace);
    const ledger = (await ctx.db.query<{ id: string }>("select id from teams where org_id = $1 and external_group = 'Ledger People'", [org]))[0]!.id;
    expect(signedIn.teamIds).toEqual([ledger]);
    // Once Grace signed in, a fill no longer changes their groups.
    expect(await replacePendingTeams(ctx.db, org, groupPeopleInModel(model(['grace']), setting), ctx.log)).toEqual({ joined: 0, left: 0 });
    expect(await memberTeams(ctx.db, grace)).toEqual([ledger]);
  });
});
