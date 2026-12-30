/**
 * One person whose Sprout is broken: what is signed in, what failed, and
 * what an admin can do about it. It shows what is connected, and never what
 * the person asked, what Sprout said, or how much they use it (VAN-3094).
 */
import { dayOf } from '../../day.ts';
import { maybe } from '../../db/db.ts';
import { notFound } from '../../http.ts';
import { signInLink } from '../../live/gate.ts';
import { switches } from '../../live/switches.ts';
import { allowance, refusal, resetsAt, WARN_AT } from '../../revise/limits.ts';
import { begun, dayWords, waveOf } from '../../sprout/rollout.ts';
import { agentTemplates } from '../../templates/store.ts';
import { sproutHref } from '../sprout-paths.ts';
import { pill, row, section, when, type Act, type Block, type ConsolePage, type Part, type Who } from './blocks.ts';
import { appTitles, count, dayFrom, FAIL_WORDS } from './facts.ts';
import { API, type At, type Page } from './page-kit.ts';
import { OWN_TOOLS, wantSignIn } from './ready.ts';

const NOTE = (who: string, use: string): string => `You see what is connected and what failed. You never see what ${who} asked, what Sprout said, or how much ${who} ${use} it.`;
const everyone = ({ ctx, p }: At): Promise<Who[]> => ctx.dbRead.query<Who>('select id as ref, coalesce(display_name, email, subject) as name from users where org_id = $1 and disabled_at is null order by 2', [p.orgId]);
const HEAD = { title: 'Help a person', says: 'Someone says Sprout is broken. Start here.' } as const;

export const helpPage: Page = async (a) => ({
  ...HEAD,
  acts: [],
  blocks: [{ kind: 'find', label: 'Their name', value: '', from: await everyone(a), href: `${sproutHref('help')}/` }, { kind: 'note', text: NOTE('they', 'use') }],
});

export async function personHelp(a: At, id: string): Promise<{ readonly page: ConsolePage; readonly crumb: string }> {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const who = await maybe<{ name: string; email: string | null; signed: boolean; teams: string[] }>(db, "select coalesce(display_name, email, subject) as name, lower(email) as email, pending_since is null as signed, coalesce((select array_agg(t.name order by t.name) from team_members m join teams t on t.id = m.team_id where m.user_id = users.id), '{}') as teams from users where org_id = $1 and id = $2 and disabled_at is null", [p.orgId, id]);
  if (!who) throw notFound('that person');
  const today = dayOf();
  const [folk, wave, want, sw, templates, title, spent, signIns, dead, fails] = await Promise.all([
    everyone(a),
    waveOf(db, s, id),
    wantSignIn(db, p.orgId, today).then((m) => m.get(id) ?? new Set<string>()),
    switches(db, p.orgId),
    agentTemplates(db, p.orgId),
    appTitles(db, p.orgId),
    allowance(db, ctx.config, p.orgId, id),
    db.query<{ app: string; at: Date; today: number }>("select app, min(at) as at, count(*) filter (where at >= $3::date)::int as today from sprout_tool_fails where org_id = $1 and user_id = $2 and kind = 'signin' and at >= $4::date group by app", [p.orgId, id, today, dayFrom(today, -14)]),
    maybe<{ at: Date; why: string | null; since: number }>(db, "select t.created_at as at, t.why, (select count(*)::int from sprout_turns n where n.user_id = t.user_id and n.created_at > t.created_at and n.outcome <> 'failed') as since from sprout_turns t where t.org_id = $1 and t.user_id = $2 and t.outcome = 'failed' and t.created_at >= $3::date order by t.created_at desc limit 1", [p.orgId, id, dayFrom(today, -7)]),
    db.query<{ app: string; kind: keyof typeof FAIL_WORDS; n: number }>("select app, kind, count(*)::int as n from sprout_tool_fails where org_id = $1 and user_id = $2 and kind <> 'signin' and at >= $3::date group by app, kind having count(*) >= 3 order by count(*) desc limit 4", [p.orgId, id, today]),
  ]);
  const first = who.name.split(' ')[0] ?? who.name;
  // People's own tools share one sign-in, so a day that could not be read for the want of it is a want of each.
  const own = sw.filter((x) => x.on).map((x) => x.template);
  const apps = [...new Set([...own, ...[...want].filter((x) => x !== OWN_TOOLS)])];
  const lacks = (app: string): boolean => want.has(app) || (own.includes(app) && want.has(OWN_TOOLS));
  const out = apps.filter(lacks);
  const starts = wave ? wave.starts : s.rest === 'now' || s.rest === 'never' ? undefined : s.rest;
  const has = wave ? begun(wave.starts, today) : s.rest === 'now' || (s.rest !== 'never' && begun(s.rest, today));
  const since = has ? (starts ? `Has had Sprout since ${dayWords(starts)}.` : 'Has Sprout.') : starts ? `Sprout starts ${dayWords(starts)}.` : 'Does not have Sprout yet.';
  const chat = templates.find((t) => t.name === s.hostTemplate);
  const at = refusal(spent);
  const near = [[spent.today, spent.daily], [spent.month, spent.monthly]].some(([n, max]) => max !== null && max !== undefined && n! >= WARN_AT * max);
  const resets = at ? resetsAt(spent) : undefined;
  const link = who.email ? signInLink(ctx, who.email) : undefined;
  const broke = dead && !dead.since ? dead : undefined;
  const worry = !who.signed ? 'Never opened Vantage' : !has ? 'Not started yet' : out.length ? `${out.length === 1 ? title(out[0]!) : 'Mail and files'} ${out.length === 1 ? 'needs' : 'need'} a sign-in` : at ? 'At a limit' : broke ? 'The last answer died' : undefined;
  const works: Part[] = [
    row('Signed in to Vantage', undefined, who.signed ? pill('Yes', 'ok') : pill('Never', 'warn')),
    ...apps.map((app): Part => {
      const f = signIns.find((x) => x.app === app);
      return lacks(app) ? row(title(app), f ? `The sign-in ran out ${dayWords(dayOf(f.at))}.${f.today ? ` ${count(f.today)} ${f.today === 1 ? 'try' : 'tries'} failed today.` : ''}` : 'The sign-in ran out.', pill('Ran out', 'warn')) : row(title(app), undefined, pill('Yes', 'ok'));
    }),
    ...when(want.has(OWN_TOOLS) && !own.length, row('Mail and files', 'The sign-in ran out.', pill('Ran out', 'warn'))),
    ...fails.map((f) => row(title(f.app), `${FAIL_WORDS[f.kind]}, ${count(f.n)} times today.`, pill('In trouble', 'bad'))),
    row('Chat machine', broke?.why === 'machine' ? `It stopped ${dayWords(dayOf(broke.at))}, and no answer finished since.` : chat ? `Starts fine.${chat.approved ? ` Version ${chat.approved.version}.` : ''}` : 'Sprout is off for everyone.', broke?.why === 'machine' ? pill('Stopped', 'bad') : pill(chat ? 'Yes' : 'Off', chat ? 'ok' : 'quiet')),
    row('Limits', at ? `Reached.${resets ? ` It resets ${dayWords(dayOf(resets))}.` : ''}` : near ? 'Near one.' : 'Not near one.', at ? pill('Reached', 'bad') : pill(near ? 'Near' : 'Fine', near ? 'warn' : 'ok')),
  ];
  const url = `${API}/people/${encodeURIComponent(id)}`;
  const things: Part[] = [
    row(`Send ${first} the sign-in`, out.length || !who.signed || want.size ? `One link, in ${first}'s own chat.` : 'Nothing wants one now. It does no harm to send it.', { kind: 'call', label: 'Send', main: true, method: 'POST', url: `${url}/signin`, done: `Sent to ${first}.`, ...(link || !who.signed ? {} : { confirm: 'This hub has no sign-in page for people\'s own tools, so the note links to Vantage. Send it?' }) }),
    row(`Start ${first}'s Sprout fresh`, 'Ends the stuck answer. Keeps every chat.', { kind: 'call', label: 'Start fresh', method: 'POST', url: `${url}/fresh`, confirm: `End what ${first}'s Sprout is doing now? Every chat stays, and the next message starts clean.`, done: 'Done. The next message starts clean.' }),
    row(`Set up Your Sprout for ${first}`, `${first} sees what you set, and can change it back.`, {
      kind: 'form',
      label: 'Open',
      form: {
        says: `It fills only what ${first} left blank, and you are not shown what is there.`,
        method: 'PUT',
        url: `${url}/setup`,
        fields: [
          { kind: 'text', id: 'role', label: 'What they do', rows: 2, max: 4000, hint: 'Like: Leads the Platform team, and runs the store systems.' },
          { kind: 'text', id: 'team', label: 'Who they work with most', rows: 2, max: 4000 },
          { kind: 'text', id: 'strong', label: 'What they know well', rows: 2, max: 4000 },
          { kind: 'text', id: 'new', label: 'What is new to them', rows: 2, max: 4000 },
        ],
        save: 'Set it up',
        done: `Set. ${first} has a note that says so.`,
      },
    }),
    ...when(s.waves.length && who.email, row(`Move ${first} to another wave`, wave ? `Now in ${wave.name}.` : 'Now in no wave.', { kind: 'form', label: 'Move', form: { method: 'PUT', url: `${url}/wave`, fields: [{ kind: 'choice', id: 'wave', label: 'Which wave', value: wave?.name ?? '', options: [...s.waves.map((w) => [w.name, w.name] as const), ['', 'No wave: with everyone else'] as const] }], save: 'Move', done: 'Moved.' } })),
  ];
  const blocks: Block[] = [
    { kind: 'find', label: 'Their name', value: who.name, from: folk, href: `${sproutHref('help')}/` },
    { kind: 'person', name: who.name, says: `${who.teams.length ? `${who.teams.slice(0, 3).join(', ')}. ` : ''}${since}`, pill: worry ? { text: worry, tone: 'warn' } : { text: 'Nothing wrong found', tone: 'ok' } },
    section('works', `What works for ${first}`, works),
    ...when(a.acts, section('do', 'Do something', things)),
    { kind: 'note', text: NOTE(first, 'uses') },
  ];
  return { page: { ...HEAD, acts: [] as Act[], blocks }, crumb: who.name };
}
