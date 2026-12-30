/** Helpers with their own job, the versions of them that wait for a yes, the know-how Sprout picks up, and the jobs that run by themselves. */
import { liveInstalls } from '../../jobs/install.ts';
import { lastRuns } from '../../jobs/last-run.ts';
import { runStand } from '../../jobs/run-state.ts';
import { CHIEF_OF_STAFF, skillBody } from '../../sprout/instructions.ts';
import { calledName } from '../../sprout/skills/names.ts';
import { SKILL_MAX_CHARS } from '../../sprout/skills/check.ts';
import { liveSkills, skillUses, type SkillRow } from '../../sprout/skills/store.ts';
import { trialsOn } from '../../sprout/watch/trials.ts';
import { runsAgents } from '../../templates/store.ts';
import { agentsData, agentsPage as agentsModel, type AgentRow } from '../admin-agents.ts';
import { jobsHref } from '../jobs.ts';
import { sproutHref } from '../sprout-paths.ts';
import { link, pill, row, section, when, type Act, type Block, type Part, type Who } from './blocks.ts';
import { count, people } from './facts.ts';
import { API, roster, SETTINGS, setting, writers, type At, type Page } from './page-kit.ts';

const CHIEF = `${API}/skills/chief`;
const DAY_MS = 86_400_000;
/** Skills the page names, the most used first, and how long one goes unused before the page offers to take it away. */
const SKILLS = 12;
const UNUSED_DAYS = 60;
/** Fewest runs that failed, and the share of all, before an agent is in trouble. */
const FAILS = 3;
const SHARE = 0.1;

interface Used {
  readonly agent: string;
  readonly people: number;
  readonly n: number;
  readonly failed: number;
}

const words = (name: string): string => name.replace(/^[^:]*:/, '').replace(/[-_]+/g, ' ').replace(/^./, (c) => c.toUpperCase());

function agentPart(r: AgentRow, u: Used | undefined): Part {
  const who = r.everyones || r.given.some((g) => g.kind === 'org') ? 'Everyone' : r.given.length > 3 ? `${r.given.slice(0, 2).map((g) => g.name).join(', ')}, and ${r.given.length - 2} more` : r.given.map((g) => g.name).join(', ') || 'Nobody yet';
  const bad = u !== undefined && u.failed >= FAILS && u.failed / u.n >= SHARE;
  const used = u ? ` ${people(u.people)} people this week.${bad ? ` Fails 1 run in ${Math.max(1, Math.round(u.n / u.failed))}.` : ''}` : ' Nobody used it this week.';
  return { ...(row(r.title, `${who}.${used} ${r.line.split(' · ').find((x) => /^(Version|No version)/.test(x)) ?? ''}`.trim().replace(/([^.])$/, '$1.'), u ? pill(bad ? 'In trouble' : 'Fine', bad ? 'bad' : 'ok') : pill('Not used', 'quiet')) as Extract<Part, { kind: 'row' }>), href: sproutHref('agents/all') };
}

/** Who writes skills beside the packs: the spaces an admin let, and the words a person's chief of staff follows. */
function writing({ s, acts }: At, skills: readonly SkillRow[], spaces: readonly (Who & { readonly id: string })[]): Block {
  const picked = spaces.filter((w) => s.workspaces.has(w.id)).map(({ ref, name }) => ({ ref, name }));
  const own = skills.filter((r) => r.origin === 'estate');
  const now = own.find((r) => calledName(r) === s.chief);
  const told = (now && skillBody(now.files['SKILL.md'] ?? '')) || CHIEF_OF_STAFF;
  return section('write', 'Who writes skills', [
    row('Spaces that write their own', picked.length ? `${picked.map((w) => w.name).join(', ')}. The owners write them, and only that space has them.` : 'None yet. The owners of a space you pick write skills for the people in it.', ...when<Act>(acts, { kind: 'form', label: 'Change', form: { method: 'PATCH', url: SETTINGS, into: 'set', fields: [{ kind: 'who', id: 'skills.workspaces', label: 'Spaces', value: picked, from: ['space'], none: 'None' }], save: 'Save' } })),
    row(
      'The chief of staff',
      `Plans each person's day. ${now ? `It follows your own words, ${words(calledName(now)).toLowerCase()}.` : 'It follows the words that come with Vantage.'}`,
      ...(acts
        ? [
            ...when<Act>(own.length, { kind: 'form', label: 'Pick another', form: { method: 'PUT', url: CHIEF, fields: [{ kind: 'choice', id: 'use', label: 'Whose words it follows', value: now ? calledName(now) : '', options: [['', 'The ones that come with Vantage'], ...own.map((r) => [calledName(r), words(calledName(r))] as const)] }], save: 'Save' } }),
            { kind: 'form', label: 'Edit', form: { says: `${now ? '' : 'What you save becomes a skill of your own, and the chief follows it. '}Each person's next day follows the new words.`, method: 'PUT', url: CHIEF, fields: [{ kind: 'text', id: 'text', label: 'What it is told', value: told, rows: 14, max: SKILL_MAX_CHARS, needed: true }], save: 'Save' } } satisfies Act,
          ]
        : [{ kind: 'details', label: 'Read it', rows: [{ label: 'What it is told', now: told }] } satisfies Act]),
    ),
  ]);
}

export const agentsPage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const ago = (days: number): Date => new Date(Date.now() - days * DAY_MS);
  const [data, used, skills, month, lately, spaces, installs, trials] = await Promise.all([
    agentsData(ctx, p),
    db.query<Used>("select split_part(ran_on->>'agent', '@', 1) as agent, count(distinct user_id)::int as people, count(*)::int as n, count(*) filter (where outcome = 'failed')::int as failed from sprout_turns where org_id = $1 and created_at >= $2 and ran_on->>'agent' is not null group by 1", [p.orgId, ago(7)]),
    liveSkills(db, p.orgId),
    skillUses(db, p.orgId, ago(30)),
    skillUses(db, p.orgId, ago(UNUSED_DAYS)),
    writers(ctx, p),
    liveInstalls(db, p.orgId),
    trialsOn(db, p.orgId),
  ]);
  const model = agentsModel(data);
  const usedBy = (name: string): number => used.find((u) => u.agent === name)?.n ?? 0;
  const pilot = s.waves.some((w) => w.pilot && w.who.length > 0);
  const waiting = model.waiting.map((w): Part => {
    const t = data.templates.find((x) => x.name === w.name)!;
    const read = w.approve ? { version: w.approve.version, mark: w.approve.mark } : undefined;
    const onTrial = trials.some((x) => x.kind === 'agent' && x.name === w.name);
    const rows = [...w.reach, ...when(w.holds.length, { label: 'Holds', now: w.holds.map((h) => `${h.product}: ${h.does}`).join('. ') })];
    return row(
      `${w.title} ${t.now?.version ?? ''}`.trim(),
      onTrial ? 'The pilot has it now.' : w.line,
      { kind: 'details', label: 'See what changed', rows },
      ...(onTrial
        ? [link('See how it does', sproutHref('versions'))]
        : when<Act>(
            a.acts && read && runsAgents(p),
            ...when<Act>(pilot && t.approved, { kind: 'call', label: 'Try on the pilot', method: 'POST', url: `${API}/trials`, body: { kind: 'agent', name: w.name, ...read } }),
            { kind: 'call', label: 'Say yes', main: true, method: 'POST', url: `${API}/agents/${encodeURIComponent(w.name)}/give`, body: read, confirm: w.approve?.confirm ?? '' },
          )),
    );
  });
  const mine = new Map(skills.map((r) => [calledName(r), r]));
  const from = (r: SkillRow | undefined): string => (!r ? 'From a pack' : r.origin === 'estate' ? 'From your organization' : `From ${spaces.find((w) => w.id === r.workspace_id)?.name ?? 'a space'}`);
  const names = [...new Set([...mine.keys(), ...month.keys()])].sort((x, y) => (month.get(y) ?? 0) - (month.get(x) ?? 0) || x.localeCompare(y));
  const stale = (name: string): boolean => mine.has(name) && !lately.has(name) && mine.get(name)!.created_at.getTime() < ago(UNUSED_DAYS).getTime();
  const shown = [...names.filter((n) => !stale(n)).slice(0, SKILLS), ...names.filter(stale).slice(0, SKILLS)];
  const skillPart = (name: string): Part => {
    const r = mine.get(name);
    const on = !s.skillsOff.has(name);
    const flip = (next: boolean): unknown => setting('skills.off', next ? [...s.skillsOff].filter((x) => x !== name) : [...new Set([...s.skillsOff, name])]);
    if (stale(name)) return row(words(name), `Not used in ${UNUSED_DAYS} days. ${from(r)}.`, ...when<Act>(a.acts, { kind: 'call', label: 'Remove', method: 'DELETE', url: `${API}/skills/${encodeURIComponent(name)}`, confirm: `Take ${words(name)} away? Its versions stay, so it can be written again.` }));
    const n = month.get(name) ?? 0;
    return row(words(name), `${n ? `Used ${count(n)} ${n === 1 ? 'time' : 'times'} this month` : 'Not used this month'}. ${from(r)}.`, r ? { kind: 'switch', label: words(name), on, method: 'PATCH', url: SETTINGS, bodyOn: flip(true), bodyOff: flip(false) } : pill('By Toolshed', 'quiet'));
  };
  const jobs = installs.filter((i) => i.mode !== 'live');
  const runs = [...(await lastRuns(ctx, p.orgId, jobs, null)).values()].filter((r) => new Date(r.at).getTime() >= ago(1).getTime());
  const stopped = runs.filter((r) => runStand(r.state) === 'failed').length;
  const blocks: Block[] = [
    section('agents', 'Agents', model.agents.length ? [...model.agents].sort((x, y) => usedBy(y.name) - usedBy(x.name)).map((r) => agentPart(r, used.find((u) => u.agent === r.name))) : [{ kind: 'words', text: model.note ?? 'No agent yet.', quiet: true }], { says: 'Who may use each one, its version, and how it is doing.' }),
    ...when(waiting.length, section('waiting', 'Waits for your yes', waiting)),
    section('skills', 'Skills', shown.length ? shown.map(skillPart) : [{ kind: 'words', text: 'None yet. A skill is a short how-to that Sprout reads when a job calls for it.', quiet: true }], { acts: [link('Where they come from', sproutHref('agents/skills'))] }),
    writing(a, skills, spaces),
    section('jobs', 'Jobs that run by themselves', [row(`${count(jobs.length)} ${jobs.length === 1 ? 'job' : 'jobs'}${stopped ? `, ${count(stopped)} stopped in the last day` : ''}`, 'They live in the Jobs room.', link('Open Jobs', jobsHref('installs')))]),
  ];
  return { title: 'Agents and skills', says: 'Helpers with their own job, and the know-how Sprout picks up.', acts: [link('Every agent', sproutHref('agents/all'), ...when(a.acts, true as const))], blocks, ...(await roster(a, 'space')) };
};
