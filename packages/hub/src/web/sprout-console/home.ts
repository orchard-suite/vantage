/** The section's first page: how Sprout is, what waits on an admin, and what is left of its setup. */
import { dayOf, monthStart } from '../../day.ts';
import { chatsOn } from '../../sprout/settings.ts';
import { estateLayer } from '../../sprout/layers.ts';
import { orgCard, orgCardLines } from '../../cards/org.ts';
import { orgLimits } from '../../revise/limits.ts';
import { GOALS } from '../../sprout/watch/incidents.ts';
import { checksOf } from '../../sprout/watch/checks.ts';
import { closedProblems } from '../../sprout/watch/problems.ts';
import { nowOf } from '../../sprout/watch/peaks.ts';
import { thumbsIn } from '../../sprout/corrections-read.ts';
import { switches } from '../../live/switches.ts';
import { sproutHref } from '../sprout-paths.ts';
import { row, section, when, type Act, type Block, type Stat } from './blocks.ts';
import { costEach, count, countsIn, dollars, lastDays, peopleUse, seconds, share, usedIn, usedOf, versus } from './facts.ts';
import { draftsIn, settled } from './drafts.ts';
import type { At, Page } from './page-kit.ts';
import { sproutNeeds } from './needs.ts';
import { failsIn, grave, timeOf, troubleIn } from './trouble.ts';

export const PRIVATE_NOTE = 'Nobody here can open a conversation. These pages count what happened. They never show what was said.';

/** How a share or a time stands beside its goal. */
export const goalStat = (label: string, value: number | undefined, goal: number, say: (n: number) => string, better: 'more' | 'less', none: string): Stat =>
  value === undefined ? { label, value: none, says: `Goal is ${say(goal)}` } : { label, value: say(value), says: `Goal is ${say(goal)}`, tone: (better === 'more' ? value >= goal : value <= goal) ? 'ok' : 'bad' };
export const asShare = (n: number): string => share(n, 1);

/** The steps that set Sprout up, each with where it is done. */
async function setup({ ctx, p, s }: At): Promise<readonly { readonly done: boolean; readonly left: string; readonly href: string }[]> {
  const [layer, limits, checks, on] = await Promise.all([estateLayer(ctx.dbRead, p.orgId), orgLimits(ctx.dbRead, ctx.config, p.orgId), checksOf(ctx.dbRead, p.orgId), switches(ctx.dbRead, p.orgId)]);
  const card = (id: 'who' | 'rules' | 'cannot'): boolean => orgCardLines(orgCard(id), layer.cards[id]).length > 0;
  return [
    { done: chatsOn(s), left: 'say where a chat runs', href: sproutHref('models') },
    { done: s.waves.some((w) => w.pilot && w.who.length), left: 'name a pilot, who gets what is new first', href: sproutHref('people') },
    { done: card('who') || layer.text.trim().length > 0, left: 'write who you are', href: sproutHref('voice/card/who') },
    { done: card('rules'), left: 'turn on your house rules', href: sproutHref('voice/card/rules') },
    { done: card('cannot'), left: 'write what Sprout says when it cannot help', href: sproutHref('voice/card/cannot') },
    { done: on.some((x) => x.on), left: 'turn on an app', href: sproutHref('apps') },
    { done: limits.dailyUsd !== null || limits.monthlyUsd !== null, left: 'set what a person may spend', href: sproutHref('limits') },
    { done: checks.length > 0, left: 'add a question you know the answer to', href: sproutHref('answers') },
  ];
}

export const homePage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const [week, before] = [lastDays(7), lastDays(7, 1)];
  const soFar = { from: dayOf(monthStart()), to: dayOf() };
  const [now, folk, used, needs, closed, fails, steps, busy, drafts, month, thumbs] = await Promise.all([
    countsIn(db, p.orgId, week),
    peopleUse(db, p.orgId, s),
    usedIn(db, p.orgId, [before, week, soFar]),
    sproutNeeds(ctx, p.orgId, s),
    closedProblems(db, p.orgId, new Date(Date.now() - 7 * 86_400_000)),
    failsIn(db, p.orgId, week),
    setup(a),
    nowOf(db, p.orgId).then((m) => m.get(p.orgId)),
    draftsIn(db, p.orgId, week),
    countsIn(db, p.orgId, soFar),
    thumbsIn(db, p.orgId, timeOf(week)),
  ]);
  const trouble = await troubleIn(db, p.orgId, now, fails);
  const has = folk.filter((u) => u.has);
  const [was, is] = [usedOf(folk, used[0]!), usedOf(folk, used[1]!)];
  const { usd } = costEach(month, used[2]!);
  const calls = now.calls();
  const past = fails.reduce((t, f) => t + f.past, 0);
  const troubled = new Set(trouble.filter(grave).map((x) => x.app)).size;
  const up = thumbs.reduce((t, x) => t + (x.rating === 'up' ? x.n : 0), 0);
  const down = thumbs.reduce((t, x) => t + x.n, 0) - up;
  const sent = now.n('did', 'drafted');
  const done = steps.filter((x) => x.done).length;
  const left = steps.find((x) => !x.done);
  const says = !chatsOn(s) ? 'It is off here. Say where a chat runs to turn it on.' : troubled ? `It is working, with ${troubled === 1 ? 'one app' : `${troubled} apps`} in trouble.` : now.answers() ? 'It is working well.' : 'It is on, and nobody asked it anything this week.';
  const blocks: Block[] = [
    {
      kind: 'stats',
      stats: [
        { label: 'Used it this week', value: `${count(is)} of ${count(has.length)}`, says: is === was ? 'The same as the week before' : versus(count(is), count(was), is > was), ...(is === was ? {} : { tone: is > was ? ('ok' as const) : ('bad' as const) }) },
        goalStat('Answers that finished', now.finished(), GOALS.finish, asShare, 'more', 'None yet'),
        goalStat('First word comes in', now.time('ms-first'), GOALS.firstMs, seconds, 'less', 'None yet'),
        { label: 'Cost for each person', value: usd === undefined ? '$0' : dollars(usd), says: s.seat?.usd_month ? `A bought seat is $${s.seat.usd_month}` : 'This month, of those who used it', ...(usd !== undefined && s.seat?.usd_month ? { tone: usd <= s.seat.usd_month ? ('ok' as const) : ('bad' as const) } : {}) },
      ],
    },
    section('needs', 'Needs you', needs.length ? needs.map((n, i) => row(n.title, n.says, { kind: 'link', label: n.label, href: n.href, ...(i === 0 ? { main: true as const } : {}) })) : [{ kind: 'words', text: 'Nothing waits on you.', quiet: true }], needs.length ? { acts: [{ kind: 'pill', text: String(needs.length), tone: 'warn' }] } : {}),
    {
      kind: 'cards',
      cards: [
        { title: 'Adoption', href: sproutHref('adoption'), says: `${count(has.filter((u) => u.first).length)} of ${count(has.length)} have tried it. ${count(has.filter((u) => u.days >= 3).length)} use it three days a week or more.` },
        { title: 'Answers', href: sproutHref('answers'), says: `${up || down ? `${count(up)} thumbs up, ${count(down)} down.` : 'Nobody gave a thumb this week.'} ${settled(drafts) ? `${share(drafts.kept, settled(drafts))} of drafts are kept as written.` : sent ? `${count(sent)} drafts written.` : 'No drafts written.'}` },
        { title: 'Failures', href: sproutHref('failures'), says: `${trouble.length ? `${trouble.length} ${trouble.length === 1 ? 'problem' : 'problems'}.` : closed.length ? `No problems open; ${closed.length} closed this week.` : 'No problems.'} ${calls.fails ? `Sprout found its own way past ${count(past)} of ${count(calls.fails)} failed calls.` : 'No call failed this week.'}` },
        { title: 'Service', href: sproutHref('service'), says: `${count(busy?.open ?? 0)} chats open now. ${busy?.waiting ? `${count(busy.waiting)} ${busy.waiting === 1 ? 'person is' : 'people are'} waiting.` : 'Nobody is waiting.'}` },
      ],
    },
    ...when(left, section('setup', 'Setup', [{ kind: 'meter', parts: [{ pct: (done / steps.length) * 100, name: 'Done', fill: 'yours' }], says: `${done} of ${steps.length} steps done. ${left ? `Left: ${left.left}${steps.length - done > 1 ? `, and ${steps.length - done - 1} more` : ''}.` : ''}` }], { acts: a.acts && left ? [{ kind: 'link', label: 'Finish it', href: left.href }] : [] })),
    { kind: 'note', text: PRIVATE_NOTE },
  ];
  const ask: Act = { kind: 'ask', label: 'Ask Sprout about this', prompt: 'Read admin/sprout, then tell me how Sprout is doing here and what I should fix first.' };
  return { title: 'Sprout', says, leaf: true, acts: [ask], blocks };
};
