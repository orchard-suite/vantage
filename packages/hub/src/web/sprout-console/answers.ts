/** Whether what Sprout says is any good: the thumbs, what people turned it back on, what became of its drafts, and the organization's own checks. */
import { dayOf, monthKey, timeZone } from '../../day.ts';
import { remindedIn } from '../../sprout/old-items.ts';
import { gapsIn } from '../../sprout/gaps.ts';
import { checksOf, ranWhen, type Check } from '../../sprout/watch/checks.ts';
import { thumbsIn, turnedBackIn } from '../../sprout/corrections-read.ts';
import { dayWords } from '../../sprout/rollout.ts';
import { sproutConfigured } from '../../sprout/credential.ts';
import { usersOf } from '../admin-pane/counted.ts';
import { bar, link, row, section, when, type Act, type Block, type Field, type Part, type Stat } from './blocks.ts';
import { draftsIn, settled } from './drafts.ts';
import { chiefBeside, costBlock, didBlock, keptLine } from './doing.ts';
import { count, countsIn, FEW, lastDays, share, usedIn, versus } from './facts.ts';
import { API, periods, type Page } from './page-kit.ts';
import { timeOf } from './trouble.ts';

const none = (text: string): Part[] => [{ kind: 'words', text, quiet: true }];

export const checkFields = (c?: Pick<Check, 'ask' | 'must'>): Field[] => [
  { kind: 'text', id: 'ask', label: 'The question', rows: 2, max: 600, needed: true, hint: 'Like: Which holidays do we close for?', ...(c ? { value: c.ask } : {}) },
  { kind: 'text', id: 'must', label: 'What the answer must do', rows: 2, max: 600, needed: true, hint: 'Like: Name all 9 days.', ...(c?.must ? { value: c.must } : {}) },
];

function checkRow(c: Check, acts: boolean): Part {
  const last = c.last;
  const pill: Act = !last || last.state === 'asked' ? { kind: 'pill', text: last ? 'Being asked now' : 'Not asked yet', tone: 'quiet' } : last.state === 'passed' ? { kind: 'pill', text: 'Passed', tone: 'ok' } : last.state === 'failed' ? { kind: 'pill', text: `Failed ${ranWhen(last)}`, tone: 'bad' } : { kind: 'pill', text: 'Could not be asked', tone: 'warn' };
  const must = `Must ${c.must.charAt(0).toLowerCase()}${c.must.slice(1)}`.replace(/([^.!?])$/, '$1.');
  return row(c.ask, last?.state === 'failed' && last.says ? `${must} ${last.says}` : must, pill, ...when(acts, { kind: 'form' as const, label: 'Change', form: { method: 'PUT' as const, url: `${API}/checks/${c.id}`, fields: checkFields(c), save: 'Save', remove: { label: 'Take it away', method: 'DELETE' as const, url: `${API}/checks/${c.id}`, confirm: 'Take this question away? Sprout stops being asked it.' } } }));
}

/** A share beside what it was: less of it is better. */
function lessStat(label: string, now: number, of: number, was: number, wasOf: number): Stat {
  if (!of) return { label, value: '0%', says: 'No answers yet' };
  const [is, before] = [share(now, of), share(was, wasOf)];
  if (!wasOf) return { label, value: is, says: `${count(now)} of ${count(of)} answers` };
  const up = now / of > was / wasOf;
  return { label, value: is, says: versus(is, before, up), ...(is === before ? {} : { tone: up ? ('bad' as const) : ('ok' as const) }) };
}

export const answersPage: Page = async (a) => {
  const { ctx, p } = a;
  const db = ctx.dbRead;
  const month = a.period === 'month';
  const n = month ? 30 : 7;
  const span = lastDays(n);
  const [now, was, drafts, checks, thumbs, back, missing] = await Promise.all([countsIn(db, p.orgId, span), countsIn(db, p.orgId, lastDays(n, 1)), draftsIn(db, p.orgId, span), checksOf(db, p.orgId), thumbsIn(db, p.orgId, timeOf(span)), turnedBackIn(db, p.orgId, timeOf(span), FEW), gapsIn(db, p.orgId, span, timeZone())]);
  const [folk, used, chief] = await Promise.all([usersOf(ctx, p.orgId, a.s), usedIn(db, p.orgId, [span]), remindedIn(db, p.orgId, monthKey(new Date()), timeZone()).then((old) => chiefBeside(a, old))]);
  const kept = keptLine(folk, dayOf());
  const up = thumbs.reduce((t, x) => t + (x.rating === 'up' ? x.n : 0), 0);
  const rated = thumbs.reduce((t, x) => t + x.n, 0);
  const kinds = back.kinds.slice(0, FEW);
  const ran = checks.filter((c) => c.last?.state === 'passed' || c.last?.state === 'failed');
  const failed = ran.filter((c) => c.last!.state === 'failed');
  const done = settled(drafts);
  const word = month ? 'month' : 'week';
  const stats: Stat[] = [
    { label: 'Thumbs up', value: count(up), says: rated ? `of ${count(rated)} ratings` : 'Nobody gave one yet' },
    lessStat('Asked again right away', now.n('again'), now.answers(), was.n('again'), was.answers()),
    lessStat('Stopped part way', now.n('turn', 'stopped'), now.answers(), was.n('turn', 'stopped'), was.answers()),
    checks.length ? { label: 'Your own checks', value: ran.length ? `${ran.length - failed.length} of ${ran.length}` : 'Not yet', says: failed.length ? `${failed.length === 1 ? 'One' : failed.length} failed ${ranWhen(failed[0]!.last!)}` : ran.length ? 'All of them passed' : 'Asked tonight', ...(ran.length ? { tone: failed.length ? ('bad' as const) : ('ok' as const) } : {}) } : { label: 'Your own checks', value: 'None', says: 'Add a question below' },
  ];
  const add: Act = { kind: 'form', label: 'Add a question', form: { says: 'Sprout is asked it as you, with what you can see, and never in your own chats.', method: 'POST', url: `${API}/checks`, fields: checkFields(), save: 'Add it', done: 'Added. Sprout is asked it in a few minutes, then each night.' } };
  const blocks: Block[] = [
    { kind: 'stats', stats },
    {
      kind: 'pair',
      parts: [
        section('why', 'What people turned back', kinds.length ? kinds.map((x) => bar(x.label, x.n, kinds[0]!.n, count(x.n))) : none(back.answers ? 'The kinds show here a few minutes after people write again.' : `Nobody turned an answer back this ${word}.`), back.answers ? { says: `${count(back.answers)} ${back.answers === 1 ? 'answer' : 'answers'}, by a thumb down or in what they wrote next. Nobody is asked why.` } : {}),
        section('drafts', done ? `What became of ${count(done)} ${done === 1 ? 'draft' : 'drafts'}` : 'What became of its drafts', done ? [bar('Kept as written', drafts.kept, done, share(drafts.kept, done)), bar('Changed, then used', drafts.changed, done, share(drafts.changed, done)), bar('Thrown away', drafts.thrown, done, share(drafts.thrown, done))] : none(`Nobody sent or dropped a draft this ${word}.`)),
      ],
    },
    section('checks', 'Your own checks', checks.length ? checks.map((c) => checkRow(c, a.acts)) : none(sproutConfigured(ctx.config) ? 'No questions yet. Start with one your people ask every week.' : 'Checks need a model credential on this hub.'), {
      says: 'Questions you know the answer to. Sprout is asked each night, and you hear when an answer goes wrong.',
      ...(a.acts ? { acts: [...when(ran.length, { kind: 'call' as const, label: 'Ask them now', method: 'POST' as const, url: `${API}/checks/ask`, done: 'Asking. Each answer shows here in a few minutes.' }), add] } : {}),
    }),
    section('wanted', 'What they wanted instead', back.said.length ? back.said.map((x) => row(x.said, `${x.label ? `${x.label}. ` : ''}${dayWords(dayOf(x.at))}.`, ...when<Act>(a.acts, { kind: 'form', label: 'Turn into a check', form: { method: 'POST', url: `${API}/checks`, fields: checkFields({ ask: '', must: '' }), save: 'Add the check', done: 'Added. Sprout is asked it in a few minutes, then each night.' } }))) : none(`Nothing yet this ${word}.`), { says: "Vantage writes each line itself, with no name and none of the person's words. You never get the chat.", acts: [link('Open Friction', '/admin/friction')] }),
    // What people wanted that no agent here makes, so an admin sees what is worth building next (ORC-0069 point 10).
    ...when(missing.length, section('missing', 'Asked for, and nothing here makes it', missing.map((g) => bar(g.makes, g.times, missing[0]!.times, count(g.times))), { says: 'Counted by the kind of thing alone, never by who asked or their words.' })),
    didBlock(now, word),
    costBlock(now, used[0]!, a.s.seat?.usd_month, word),
    chief,
    { kind: 'note', text: `Nobody here can open a conversation. This page counts what happened, and never shows what was said.${kept ? ` ${kept}` : ''}` },
  ];
  return { title: 'Answers', says: 'Is what it says any good, and what did it do?', acts: [periods('answers', month ? 'month' : 'week', [['week', 'Week'], ['month', 'Month']])], blocks };
};
