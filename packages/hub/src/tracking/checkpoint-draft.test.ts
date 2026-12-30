/** What a job drafts a round from (VAN-3161): a round that opens reads source measures again, the pack names each field that waits for a draft and each draft the record moved past, a goal's round holds its record since the last checkpoint, and a goal carried into a new year follows the one it came from. */
import { describe, expect, test } from 'bun:test';
import { gitConnector, type Connector } from '@vantage/connectors';
import { world } from '../testing.ts';
import { HttpError } from '../http.ts';
import type { Principal } from '../auth/principal.ts';
import { read as readText } from '../text/read.ts';
import { workspaceAt } from '../text/workspace-at.ts';
import { fileAsks } from './checkpoint-ask.ts';
import { keepCheckpoint } from './checkpoint.ts';
import { link } from './link-write.ts';
import { measure } from './measure.ts';
import { listsFor } from './projects.ts';
import { find } from './read.ts';
import { move, note, put } from './write.ts';

const refusal = (run: Promise<unknown>): Promise<HttpError> => run.then(() => { throw new Error('not refused'); }, (e: unknown) => e as HttpError);

const CHECKPOINTS = `[ { id: mid-year, name: Mid-year review, due: { month: 6 }, system: the review system, goal: [ { id: status, name: Status, reads: percent }, { id: comment, name: Comment, drafted: true, max: 600 } ], person: [ { id: story, name: Narrative, drafted: true } ] }, { id: year-end, name: Year-end review, due: { month: 12 }, goal: [ { id: comment, name: Comment, drafted: true } ], person: [] } ]`;

const years = new Map<number, ReturnType<typeof yearOf>>();

/** Ada owns a department goal for a year, in a space with a code reader the hub runs. */
function yearOf(year: number) {
  return world(async (t) => {
    const ada = await t.bearer('ada', { admin: true });
    const mine = (await workspaceAt(t.ctx, ada.principal, '~', 'author')).slug;
    const team = ((await t.json('/api/v1/workspaces', { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Checkout Team' }) })).body as { slug: string }).slug;
    expect((await t.json(`/api/v1/workspaces/${team}/documents`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ yaml: `title: Department goals\nkind: { prefix: DEPT, name: Department goals, base: goal, goals: { checkpoints: ${CHECKPOINTS} } }\nviews: []\n` }) })).status).toBe(201);
    // The worker gives a person's own space its task list; the ask goes there.
    for (const w of await t.ctx.db.query<{ id: string }>('select id from workspaces where slug = $1', [mine])) await listsFor(t.ctx, w.id);
    const ship = (await put(t.ctx, ada.principal, { kind: 'DEPT', title: 'Ship faster', owner: 'me', labels: { year, weight: 60, baseline: 0, target: 100 } }, 'g1')).key;
    return { ada, mine, team, ship };
  }, { connectors: [gitConnector as Connector] });
}

async function seeded(year: number) {
  if (!years.has(year)) years.set(year, yearOf(year));
  const t = await years.get(year)!();
  const { ada, mine, team, ship } = t.made;
  const a = ada.principal;
  const goal = async (title: string, labels: Record<string, string | number>, idem: string): Promise<string> => (await put(t.ctx, a, { kind: 'DEPT', title, owner: 'me', labels: { year, ...labels } }, idem)).key;
  const text = async (address: string): Promise<string> => (await readText(t.ctx, a, [address])).text;
  // A job's words are a draft: it acts for Ada in a background run.
  const job: Principal = { ...a, background: { kind: 'routine', ref: 'goals' } };
  const ask = async (): Promise<string> => (await find(t.ctx, a, { owner: 'me', limit: 50 })).rows.find((r) => r.labels['checkpoint'] === 'mid-year')!.key;
  return { t, ada, a, job, org: a.orgId, mine, team, ship, goal, text, ask };
}

describe('what a job drafts a round from (VAN-3161)', () => {
  test("a round that opens reads its person's source measures again, once", async () => {
    const { t, ada, org, team, goal } = await seeded(2027);
    const git = await t.json(`/api/v1/workspaces/${team}/connectors`, { method: 'POST', headers: ada.headers, body: JSON.stringify({ name: 'Shop code', slug: 'shop-code', connector: 'git', config: { forge: 'github', token: 'secret:gh', repositories: ['acme/shop'] }, clientId: 'c-git' }) });
    expect(git.status).toBe(201);
    // The hub's pool runs it, so the hub can queue its run.
    await t.ctx.db.query('update sources set every_minutes = 60, approval = \'approved\' where id = $1', [git.body['id'] as string]);
    await goal('Deploy every day', { weight: 40, baseline: 0, target: 200, measure: 'source', reads: 'shop-code:acme-shop#deployments' }, 'g2');
    const runs = async (): Promise<unknown[]> => (await t.ctx.db.query<{ payload: unknown }>("select payload from jobs where kind = 'connector-run' order by created_at")).map((r) => r.payload);
    // The day before the round opens, nothing is read.
    await fileAsks(t.ctx, org, '2027-06-15');
    expect(await runs()).toEqual([]);
    expect((await fileAsks(t.ctx, org, '2027-06-16')).length).toBe(1);
    expect(await runs()).toEqual([{ sourceId: git.body['id'], trigger: 'event', who: 'checkpoint' }]);
    // A later day of the same round files no ask, and reads nothing again.
    await fileAsks(t.ctx, org, '2027-06-17');
    expect((await runs()).length).toBe(1);
  });

  test('the pack names each field that waits for a draft, and a draft the record moved past; the person\'s words and a sent round are left', async () => {
    // The record is written today, so the round is this year's: its last checkpoint was last year's close.
    const year = new Date().getUTCFullYear();
    const { t, a, job, org, mine, ship, goal, text, ask } = await seeded(year);
    const label = await goal('Label every shelf', { weight: 40, baseline: 0, target: 10 }, 'g2');
    await measure(t.ctx, a, ship, { value: 60, note: 'Three teams ship daily.' }, 'm1');
    await fileAsks(t.ctx, org, `${year}-06-16`);
    const round = `${mine}#goals.mid-year:${year}`;
    const before = await text(round);
    // `~` names the person's own space, so a job reads the pack without knowing its slug.
    expect((await text(`~#goals.mid-year:${year}`)).split('\n').slice(1)).toEqual(before.split('\n').slice(1));
    expect(before).toContain(`opens ${year}-06-16, due ${year}-06-30`);
    // The goals come first, then the person's own fields.
    expect(before.indexOf(ship)).toBeLessThan(before.indexOf('For the whole review:'));
    // A goal nobody noted or measured since the last checkpoint has nothing to be drafted from: it is not asked for.
    expect(before).toContain(`to draft: ${ship}. Write each field from its goal's record since ${year - 1}-12-31, never from nothing: vantage_read ${ship}#checkpoint.mid-year:${year} holds it`);
    expect(before).toContain(`nothing noted or measured since ${year - 1}-12-31: there is nothing to draft it from, so leave it`);
    expect(before).toContain("to draft for the whole review, from the goals' fields above: Narrative");
    // Once its record says something, it waits for a draft too.
    await measure(t.ctx, a, label, { value: 2, note: 'Two aisles are labelled.' }, 'm2');
    const both = await text(round);
    expect(both).toContain(`to draft: ${ship}, ${label}.`);
    expect(both).not.toContain('nothing noted or measured since');
    // The job drafts one goal's comment and the narrative; only the other goal still waits.
    await keepCheckpoint(t.ctx, job, ship, { checkpoint: 'mid-year', occurrence: String(year), fields: { comment: 'Three of five teams ship daily.' } }, 'c1');
    await keepCheckpoint(t.ctx, job, await ask(), { checkpoint: 'mid-year', fields: { story: 'Shipping is ahead; labels have just started.' } }, 'c2');
    const drafted = await text(round);
    expect(drafted).toContain(`to draft: ${label}.`);
    expect(drafted).not.toContain('to draft for the whole review');
    expect(drafted).not.toContain('the record moved since');
    // The record moves: the draft is behind it, and so is the narrative written from it.
    await note(t.ctx, a, ship, 'The fourth team shipped daily this week.', 'n1');
    const moved = await text(round);
    expect(moved).toContain(`to draft: ${ship}, ${label}.`);
    expect(moved).toContain('characters; the record moved since, so it wants drafting again):');
    expect(moved).toContain("to draft for the whole review, from the goals' fields above: Narrative");
    // Drafted again, it stands; once the person writes it, the record moving never asks for a draft.
    await keepCheckpoint(t.ctx, job, ship, { checkpoint: 'mid-year', occurrence: String(year), fields: { comment: 'Four of five teams ship daily.' } }, 'c3');
    expect(await text(round)).toContain(`to draft: ${label}.`);
    await keepCheckpoint(t.ctx, a, ship, { checkpoint: 'mid-year', occurrence: String(year), fields: { comment: 'Four teams ship daily, and the fifth is close.' } }, 'c4');
    await note(t.ctx, a, ship, 'The fifth team shipped daily.', 'n2');
    expect(await text(round)).toContain(`to draft: ${label}.`);
    // A round the person sent on asks for no draft at all.
    await move(t.ctx, a, await ask(), { to: 'done' }, 'v1');
    const sent = await text(round);
    expect(sent).not.toContain('to draft');
    expect(sent).not.toContain('the record moved since');
  });

  test("a goal's round holds its record since the last checkpoint: what a drafted field is written from", async () => {
    // The record is written today, so the round is this year's: its last checkpoint was last year's close.
    const year = new Date().getUTCFullYear();
    const { t, a, ship, goal, text } = await seeded(year);
    await measure(t.ctx, a, ship, { value: 40, note: 'Two teams ship daily.' }, 'm1');
    await note(t.ctx, a, ship, 'The release train moved to twice a day.', 'n1');
    await note(t.ctx, a, ship, 'For the next run only.', 'n2', undefined, 'next');
    await measure(t.ctx, a, ship, { value: 60, note: 'Three teams ship daily.' }, 'm2');
    const part = await text(`${ship}#checkpoint.mid-year:${year}`);
    const lines = part.split('\n').filter((l) => /^ {2}\d{4}-\d{2}-\d{2} /.test(l)).map((l) => l.trim().slice(11));
    expect(part).toContain(`its record since ${year - 1}-12-31, the last checkpoint, oldest first:`);
    expect(lines).toEqual(['measured 40: Two teams ship daily.', 'noted The release train moved to twice a day.', 'measured 60: Three teams ship daily.']);
    // A goal nobody noted or measured says so, and so does a round whose last checkpoint is still ahead.
    const quiet = await goal('Label every shelf', { weight: 40, baseline: 0, target: 10 }, 'g2');
    expect(await text(`${quiet}#checkpoint.mid-year:${year}`)).toContain(`its record says nothing since ${year - 1}-12-31, the last checkpoint: a field is never drafted from nothing, so leave it`);
    expect(await text(`${ship}#checkpoint.mid-year:${year + 1}`)).toContain(`its record says nothing since ${year}-12-31`);
  });

  test('a goal carried into a new year follows the one it came from, and each names the other', async () => {
    const { t, a, team, ship, goal, text } = await seeded(2027);
    const next = (await put(t.ctx, a, { kind: 'DEPT', title: 'Ship faster, every team', owner: 'me', labels: { year: 2028, baseline: 60, target: 100 } }, 'g8')).key;
    await link(t.ctx, a, next, { rel: 'follows', target: ship }, 'l1');
    expect(await text(`${next}#links`)).toContain(`Carries on:\n  ${ship} Ship faster`);
    expect(await text(`${ship}#links`)).toContain(`Carried on by:\n  ${next} Ship faster, every team`);
    // Only a goal follows, only a goal of an earlier year, and never both ways.
    const same = await goal('Label every shelf', { weight: 40 }, 'g2');
    expect((await refusal(link(t.ctx, a, same, { rel: 'follows', target: ship }, 'l2'))).message).toContain('a goal carries on one of an earlier year');
    expect((await refusal(link(t.ctx, a, ship, { rel: 'follows', target: next }, 'l3'))).message).toContain('a goal carries on one of an earlier year');
    expect((await t.json(`/api/v1/workspaces/${team}/documents`, { method: 'POST', headers: (await t.bearer('ada', { admin: true })).headers, body: JSON.stringify({ yaml: 'title: Team work\nkind: { prefix: TW, name: Team work, base: work-item }\nviews: []\n' }) })).status).toBe(201);
    const work = (await put(t.ctx, a, { kind: 'TW', title: 'Fix the build' }, 'w1')).key;
    expect((await refusal(link(t.ctx, a, work, { rel: 'follows', target: ship }, 'l4'))).message).toContain('is not a goal');
    expect((await refusal(link(t.ctx, a, next, { rel: 'follows', target: work }, 'l5'))).message).toContain('is not a goal');
  });
});
