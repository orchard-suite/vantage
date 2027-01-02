/**
 * Who reads a Playbook and who decides in it (VAN-3223). Everyone in its
 * space reads it, and so does everyone who stands on its desk. The desk's
 * managers decide, with the space's owner; who may ask at all is the
 * owner's alone. An answer holds from the moment it is given.
 */
import { audit } from '../../audit.ts';
import { requireWorkspace } from '../../authz.ts';
import type { Principal } from '../../auth/principal.ts';
import type { AppContext } from '../../context.ts';
import { randomId } from '../../crypto.ts';
import { badRequest, forbidden, HttpError } from '../../http.ts';
import { givesStarts } from '../../starters.ts';
import { queueTargets } from '../../tracking/target-queue.ts';
import { workspaceById } from '../../workspace-by-id.ts';
import { handsOf } from '../hand.ts';
import { queueQuiet } from '../quiet-queue.ts';
import { desksOf, keepsDesk, type Standing } from '../roster.ts';
import { answersIn, tried } from './answers.ts';
import { bookOf, saysOf, standsOf } from './book.ts';
import { tell, toTell, type Told } from './news.ts';
import { asked, daysOf, detailsFor, questionOf, sameAnswer, type Answer, type PlaybookQuestion } from './questions.ts';
import { carried, writeSetting } from './settings.ts';

/** The most other closed days, and the most people, one answer names. */
const DAYS_MAX = 30;
const PEOPLE_MAX = 10;

/** A space's Playbook, as the reader stands to it. */
export interface Place {
  readonly id: string;
  readonly slug: string;
  readonly name: string;
  /** It keeps a service desk. */
  readonly desk: boolean;
  readonly standing?: Standing;
  /** The reader answers its questions. */
  readonly decides: boolean;
  /** They answer its owner's too. */
  readonly owns: boolean;
}

/** The Playbook asked for, or the reader's own desk's: one they run before one they work. */
export async function placeOf(ctx: AppContext, p: Principal, slug?: string): Promise<Place> {
  const mine = await desksOf(ctx.dbRead, p);
  const on = slug === undefined ? (mine.find((d) => d.standing === 'manager') ?? mine[0]) : mine.find((d) => d.slug === slug);
  if (!on && slug === undefined) throw new HttpError(404, 'You work no service desk, so name the space whose Playbook you want.');
  const ws = on ? await workspaceById(ctx.dbRead, on.id) : await requireWorkspace(ctx.dbRead, p, slug!, 'viewer');
  if (!ws || ws.kind !== 'team') throw new HttpError(404, "There is no Playbook here. A team's space keeps one.");
  const owns = givesStarts(p, ws);
  return { id: ws.id, slug: ws.slug, name: ws.name, desk: await keepsDesk(ctx.dbRead, p.orgId, ws.id), ...(on ? { standing: on.standing } : {}), decides: owns || on?.standing === 'manager', owns };
}

/** An answer a person sent, held to what its question offers. */
export async function checkedAnswer(ctx: AppContext, place: Place, id: string, a: Answer): Promise<{ readonly q: PlaybookQuestion; readonly answer: Answer }> {
  const q = questionOf(id);
  if (!q || !asked(q, place.desk)) throw new HttpError(404, `the Playbook of ${place.slug} has no question ${id}`);
  const offered = q.choices.filter((c) => place.desk || !c.desk).map((c) => c.id);
  const pick = offered.filter((c) => a.pick.includes(c));
  if (!pick.length || pick.length !== new Set(a.pick).size || (!q.many && pick.length > 1)) throw badRequest(`pick ${q.many ? 'at least one' : 'one'} of ${offered.join(', ')}`);
  const details = detailsFor(q, pick);
  const other = Object.keys(a.with).find((k) => !details.some((d) => d.id === k));
  if (other) throw badRequest(`${id} has no ${other} with that answer`);
  const given: Record<string, string> = {};
  for (const d of details) {
    const v = a.with[d.id] ?? d.usual;
    if (d.kind === 'switch' && v !== 'on' && v !== 'off') throw badRequest(`${d.id} is on or off`);
    if (d.kind === 'pick' && !d.options.some((o) => o.value === v)) throw badRequest(`${d.id} is one of ${d.options.map((o) => o.value).join(', ')}`);
    if (d.kind === 'days') {
      const days = [...new Set(daysOf(v))].sort();
      if (days.length > DAYS_MAX || days.some((x) => Number.isNaN(Date.parse(`${x}T00:00:00Z`)) || !/^\d{4}-\d{2}-\d{2}$/.test(x))) throw badRequest(`${d.id} is at most ${DAYS_MAX} days, each as 2026-12-31`);
      given[d.id] = days.join(',');
      continue;
    }
    if (d.kind === 'people') {
      const ids = [...new Set(daysOf(v))];
      const hands = new Set((await handsOf(ctx.dbRead, place.id)).map((h) => h.id));
      if (!ids.length || ids.length > PEOPLE_MAX || ids.some((x) => !hands.has(x))) throw badRequest(`name one to ${PEOPLE_MAX} people who work this desk`);
      given[d.id] = ids.join(',');
      continue;
    }
    given[d.id] = v;
  }
  return { q, answer: { pick, with: given } };
}

/** Whether a reader answers this question. */
export const mayDecide = (place: Place, q: PlaybookQuestion): boolean => (q.owner ? place.owns : place.decides);

/** Refuses whoever does not. */
export function requireDecides(place: Place, q: PlaybookQuestion): void {
  if (!mayDecide(place, q)) throw forbidden(q.owner ? `only the owner of ${place.slug} decides who may ask it` : `only the people who run this desk and the owner of ${place.slug} decide how it works`);
}

/** Gives an answer: the desk works by it from now on, and is told what is new. */
export async function decide(ctx: AppContext, p: Principal, by: string, place: Place, id: string, sent: Answer, told?: Told | 'said'): Promise<void> {
  const { q, answer } = await checkedAnswer(ctx, place, id, sent);
  requireDecides(place, q);
  const ws = (await workspaceById(ctx.db, place.id))!;
  const [now, then, book] = await Promise.all([answersIn(ctx.db, p.orgId, place.id), tried(ctx.db, p.orgId, place.id, id, answer), bookOf(ctx.db, p.orgId, place)]);
  const stood = standsOf(book).find((s) => s.q.id === id)!;
  const news = await toTell(ctx, p, place, stood.own !== undefined || !sameAnswer(stood.answer, answer), told);
  const dayHours = then.way.calendar.dayHours;
  await ctx.db.transaction(async (tx) => {
    await tx.query('insert into playbook_answers (id, org_id, workspace_id, question, answer, by) values ($1, $2, $3, $4, $5::jsonb, $6)', [randomId(), p.orgId, place.id, id, JSON.stringify(answer), p.userId]);
    await writeSetting(tx, p.orgId, ws, dayHours, id, answer);
    // A promise made in working days is as many hours as the desk's day now has.
    if (id === 'hours' && dayHours !== now.calendar.dayHours) await carried(tx, ws, now.calendar.dayHours, dayHours);
    if (news) await tell(tx, p, place, id, saysOf(stood, book), news);
    await audit(tx, ctx.log, { orgId: p.orgId, who: by, what: 'workspace.playbook', surface: p.surface, target: `workspace:${place.id}`, details: { question: id, answer } });
  });
  if (!place.desk) return;
  await queueTargets(ctx.db, p.orgId, place.id);
  await queueQuiet(ctx.db, p.orgId);
}
