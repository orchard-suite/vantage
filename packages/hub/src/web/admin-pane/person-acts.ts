/**
 * What an administrator changes for one person from their page (VAN-5048):
 * the persona their agent speaks as, the department the directory does not
 * name, a word to them that their own instructions are long, and a call to
 * their computers to read again. The person is told what was changed for
 * them, and each is a line of the log.
 */
import type { AppContext } from '../../context.ts';
import type { Principal } from '../../auth/principal.ts';
import { audit } from '../../audit.ts';
import { maybe } from '../../db/db.ts';
import { badRequest, conflict, notFound } from '../../http.ts';
import { personPrincipal } from '../../models/desk.ts';
import { readPrefs, writePrefs } from '../../prefs/repo.ts';
import { requireRoom } from '../../roles.ts';
import { listScopes } from '../../scopes/repo.ts';
import { scopeSetting } from '../../scopes/setting.ts';
import { people, mailOf } from '../../shared/facts.ts';
import { helped } from '../../sprout/admin/person.ts';
import { tell } from '../../sprout/admin/tell.ts';
import { askReread, computerReads } from '../../sprout/computer-reads.ts';
import { countOwn, ownTotal } from '../../sprout/own-words.ts';
import { openPersonas } from '../../sprout/persona-follow.ts';
import { personReads } from './person-reads.ts';
import { titled } from './reads.ts';

const mine = '/settings/sprout';

export async function setPersona(ctx: AppContext, p: Principal, id: string, persona: string): Promise<void> {
  requireRoom(p, 'sprout', 'act');
  await helped(ctx, p.orgId, id);
  const as = await personPrincipal(ctx.db, id);
  if (!as) throw notFound('that person');
  if (persona && !(await openPersonas(ctx, as)).names.includes(persona)) throw badRequest('That persona is not open to them.');
  const before = (await readPrefs(ctx.db, id))['sprout.persona'];
  if (before === persona) return;
  await writePrefs(ctx.db, id, { 'sprout.persona': persona }, 'admin');
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'sprout.person.persona', surface: p.surface, target: `user:${id}`, details: { before, after: persona } });
  await tell(ctx, p.orgId, id, 'An admin changed how your Sprout speaks', { text: persona ? `An admin picked the ${titled(persona)} persona for you. You can pick another at any time.` : 'An admin set your Sprout to speak as everyone’s does. You can pick another way at any time.', link: { label: 'Open Your Sprout', href: `${ctx.config.PUBLIC_URL}${mine}` } });
}

/** Places somebody the directory does not: the directory's own word takes over once it has one. */
export async function setDepartment(ctx: AppContext, p: Principal, id: string, scope: string): Promise<void> {
  requireRoom(p, 'people', 'act');
  await helped(ctx, p.orgId, id);
  const place = (await listScopes(ctx.db, p.orgId, (await scopeSetting(ctx.db, p.orgId)).source)).find((s) => s.id === scope);
  if (!place) throw notFound('that department');
  const folk = await people(ctx.db, p.orgId);
  const u = folk.byId.get(id);
  const addresses = [...new Set([...(mailOf(folk).get(id) ?? []), ...(u?.email ? [u.email.toLowerCase()] : u ? [u.subject.toLowerCase()] : [])])];
  const known = await maybe<{ scope: string }>(ctx.db, 'select scope from person_places where org_id = $1 and (user_id = $2 or address = any($3::text[])) and not by_hand limit 1', [p.orgId, id, addresses]);
  if (known) throw conflict('The directory already says where they work, so it is changed there.');
  await ctx.db.transaction(async (tx) => {
    await tx.query('delete from person_places where org_id = $1 and by_hand and (user_id = $2 or address = any($3::text[]))', [p.orgId, id, addresses]);
    await tx.query('insert into person_places (org_id, address, user_id, scope, by_hand) values ($1, $2, $3, $4, true)', [p.orgId, addresses[0], id, scope]);
  });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'person.department', surface: p.surface, target: `user:${id}`, details: { department: place.name } });
}

/** Tells a person their own instructions leave little room, and where they cut them. */
export async function askToTrim(ctx: AppContext, p: Principal, id: string): Promise<{ readonly sent: boolean }> {
  requireRoom(p, 'people', 'act');
  await helped(ctx, p.orgId, id);
  const [own, reads] = await Promise.all([countOwn(ctx, id), personReads(ctx, p, id)]);
  const [n, left] = [own ? ownTotal(own) : 0, Math.max(0, reads.budget - reads.total)];
  const sent = await tell(ctx, p.orgId, id, 'Your instructions are close to the limit', {
    text: `Your agent starts with ${reads.total.toLocaleString('en-US')} of the ${reads.budget.toLocaleString('en-US')} characters it can hold, and ${n.toLocaleString('en-US')} of them are your own words. ${left ? `Only ${left.toLocaleString('en-US')} are left` : 'None are left'}, so a change by your organization may not fit. An admin asks you to cut what you no longer need.`,
    link: { label: 'Open your instructions', href: `${ctx.config.PUBLIC_URL}${mine}/words` },
  });
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'person.trim', surface: p.surface, target: `user:${id}`, details: { chars: n } });
  return { sent };
}

export async function reread(ctx: AppContext, p: Principal, id: string): Promise<{ readonly told: number }> {
  requireRoom(p, 'people', 'act');
  await helped(ctx, p.orgId, id);
  if (!(await computerReads(ctx.db, p.orgId, id)).length) throw conflict('No computer of theirs read its instructions lately. The next one to start reads the newest.');
  const told = await askReread(ctx.db, p.orgId, id, p.userId);
  await audit(ctx.db, ctx.log, { orgId: p.orgId, who: p.userId, what: 'person.reread', surface: p.surface, target: `user:${id}`, details: { told } });
  return { told };
}
