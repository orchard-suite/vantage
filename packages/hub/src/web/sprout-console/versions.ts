/** What is running, what the pilot tries now beside what everyone has, and how a new version reaches everyone. */
import { dayOf } from '../../day.ts';
import { switches } from '../../live/switches.ts';
import { estateLayer } from '../../sprout/layers.ts';
import { sidesOf, type Side } from '../../sprout/watch/compare.ts';
import { checksOf, type Check } from '../../sprout/watch/checks.ts';
import { openProblems } from '../../sprout/watch/problems.ts';
import { trialsOn, trialsPast, type Trial, type TrialKind } from '../../sprout/watch/trials.ts';
import { agentTemplates } from '../../templates/store.ts';
import { HUB_VERSION } from '../../version.ts';
import { dayWords } from '../../sprout/rollout.ts';
import { sproutHref } from '../sprout-paths.ts';
import { link, pill, row, section, when, type Act, type Block, type Cell, type Form, type Part } from './blocks.ts';
import { modelWord } from './cost.ts';
import { appTitles, count, dollars, seconds, share } from './facts.ts';
import { API, SETTINGS, setting, toggle, type Page } from './page-kit.ts';

const long = (from: Date): string => {
  const days = Math.floor((Date.now() - from.getTime()) / 86_400_000);
  return days < 1 ? 'since today' : `for ${days} ${days === 1 ? 'day' : 'days'}`;
};
const passed = (all: readonly Check[]): string => {
  const ran = all.filter((c) => c.last && (c.last.state === 'passed' || c.last.state === 'failed'));
  return ran.length ? `${ran.filter((c) => c.last!.state === 'passed').length} of ${ran.length}` : 'Not asked yet';
};

/** Both sides of a trial, line by line. */
function sideTable(s: { readonly was: Side; readonly new: Side }, checks: { readonly was: readonly Check[]; readonly new: readonly Check[] }): Part {
  const line = (label: string, say: (x: Side) => string): Cell[] => [{ text: label }, { text: say(s.was) }, { text: say(s.new) }];
  return {
    kind: 'table',
    head: [{ text: '' }, { text: 'In use', n: true }, { text: 'New', n: true }],
    rows: [
      line('Answers that finished', (x) => (x.answers ? share(x.answers - x.dead, x.answers) : 'None yet')),
      line('First word', (x) => (x.firstMs === null ? 'None yet' : seconds(x.firstMs))),
      line('Tool calls that worked', (x) => (x.calls ? share(x.calls - x.errors, x.calls) : 'None yet')),
      line('Cost an answer', (x) => (x.usd === null ? 'None yet' : dollars(x.usd))),
      ...when(checks.was.length, [{ text: 'Your own checks' }, { text: passed(checks.was) }, { text: passed(checks.new) }] satisfies Cell[]),
    ],
  };
}

export const versionsPage: Page = async (a) => {
  const { ctx, p, s } = a;
  const db = ctx.dbRead;
  const [on, past, sw, templates, layer, problems, title, checks] = await Promise.all([trialsOn(db, p.orgId), trialsPast(db, p.orgId, 40), switches(db, p.orgId), agentTemplates(db, p.orgId), estateLayer(db, p.orgId), openProblems(db, p.orgId), appTitles(db, p.orgId), checksOf(db, p.orgId)]);
  const nameOf = (t: Trial): string => (t.kind === 'model' ? `New model, ${modelWord(t.new.model ?? '')},` : t.kind === 'rules' ? `Your rules, version ${t.new.version ?? ''},` : `${templates.find((x) => x.name === t.name)?.title ?? title(t.name)} ${t.new.copy?.version ?? ''}`);
  const waiting: Part[] = (
    await Promise.all(
      on.map(async (t): Promise<Part[]> => {
        const [sides, asked] = await Promise.all([sidesOf(db, p.orgId, t), checksOf(db, p.orgId, t.id)]);
        const enough = sides.new.answers >= s.rollout.pilot_answers;
        const what = nameOf(t).replace(/,$/, '');
        return [
          row(
            `${nameOf(t)} on the pilot ${long(t.startedAt)}`,
            `${count(sides.new.answers)} ${sides.new.answers === 1 ? 'answer' : 'answers'} so far.${enough ? '' : ` ${count(s.rollout.pilot_answers)} say enough to judge by.`}`,
            ...when<Act>(
              a.acts,
              { kind: 'call', label: 'Give it to everyone', main: true, method: 'POST', url: `${API}/trials/${t.id}/give`, confirm: `Give everyone ${what.charAt(0).toLowerCase()}${what.slice(1)}? You can go back from here.` },
              { kind: 'call', label: 'Go back', method: 'POST', url: `${API}/trials/${t.id}/back`, confirm: 'End the try? The pilot goes back to what everyone has.' },
            ),
          ),
          sideTable(sides, { was: checks, new: asked }),
        ];
      }),
    )
  ).flat();
  /** The way back from the last version everyone was given of a thing, while what came before is kept. */
  const back = (kind: TrialKind, name: string, now: number | string | undefined): readonly Act[] => {
    const last = past.find((t) => t.kind === kind && t.name === name);
    const is = last?.state === 'given' && (kind === 'model' ? last.new.model : kind === 'rules' ? last.new.version : last.new.copy?.version) === now;
    const was = kind === 'model' ? modelWord(last?.was.model ?? '') : kind === 'rules' ? last?.was.version : last?.was.copy?.version;
    return is && was ? when<Act>(a.acts, { kind: 'call', label: `Go back to ${was}`, method: 'POST', url: `${API}/trials/${last.id}/back`, confirm: `Go back to ${was} for everyone?` }) : [];
  };
  const value = (text: string): Act => ({ kind: 'words', text, strong: true });
  const chat = templates.find((t) => t.name === s.hostTemplate);
  const broke = (x: { readonly template: string; readonly version: number }): boolean => problems.some((y) => y.app === x.template && y.version === x.version && y.before !== null);
  const tools = sw.filter((x) => x.on).sort((x, y) => Number(broke(y)) - Number(broke(x))).map((x): Part => {
    const bad = problems.find((y) => y.app === x.template && y.version === x.version);
    const newer = templates.find((t) => t.name === x.template)?.now?.version;
    return row(`${title(x.template)} tools`, `Everyone${bad?.before !== undefined && bad.before !== null ? '. Fails since this version' : ''}${newer !== undefined && newer !== x.version ? `. Version ${newer} waits at Apps and tools.` : ''}`, bad && bad.before !== null ? pill(String(x.version), 'bad') : value(String(x.version)), ...back('tools', x.template, x.version));
  });
  const arrive: Form = { method: 'PATCH', url: SETTINGS, into: 'set', fields: [{ kind: 'number', id: 'rollout.pilot_days', label: 'Days at least', value: s.rollout.pilot_days, min: 1, max: 30, step: 1, unit: 'days' }, { kind: 'number', id: 'rollout.pilot_answers', label: 'Answers at least', value: s.rollout.pilot_answers, min: 10, max: 10_000, step: 10, unit: 'answers' }], save: 'Save' };
  const pilot = s.waves.find((w) => w.pilot && w.who.length > 0);
  // What went straight to everyone was never tried, so it is no part of what the pilot did.
  const ended = past.filter((t) => t.endedAt && t.endedAt.getTime() - t.startedAt.getTime() > 60_000).slice(0, 5);
  const blocks: Block[] = [
    section('waiting', 'Waits for you', waiting.length ? waiting : [{ kind: 'words', text: pilot ? 'Nothing new is on the pilot.' : 'Nothing new. With a pilot, a new version is tried there before everyone has it.', quiet: true }], pilot ? {} : { acts: [link('Pick a pilot', sproutHref('people'))] }),
    section('now', 'Running now', [
      row('Vantage', 'Everyone', value(HUB_VERSION)),
      ...tools,
      row('Your voice and rules', layer.version ? 'Everyone' : 'Not written yet', ...when<Act>(layer.version, value(String(layer.version))), ...back('rules', '', layer.version)),
      row('The model chats start on', 'Everyone who picked no other', value(modelWord(s.model)), ...back('model', '', s.model)),
      row('Chat machine', chat ? 'Everyone' : 'Off', ...when<Act>(chat?.approved, value(String(chat?.approved?.version ?? ''))), ...(chat ? back('agent', chat.name, chat.approved?.version) : [])),
    ]),
    section('arrive', 'How new things arrive', [
      row('The pilot gets it first', `For ${count(s.rollout.pilot_days)} ${s.rollout.pilot_days === 1 ? 'day' : 'days'}, and at least ${count(s.rollout.pilot_answers)} answers.`, ...when<Act>(a.acts, { kind: 'form', label: 'Change', form: arrive }), toggle('The pilot gets it first', 'rollout.pilot_first', s.rollout.pilot_first, { fixed: !a.acts })),
      row('Go back by itself', 'When it fails twice as often as the one before.', toggle('Go back by itself', 'rollout.go_back', s.rollout.go_back, { fixed: !a.acts })),
      row('Everyone gets it', undefined, { kind: 'pick', label: 'Everyone gets it', options: ([['ask', 'When I say yes'], ['auto', 'By itself if it does well']] as const).map(([id, label]) => ({ label, on: s.rollout.everyone === id, ...(a.acts ? { call: { method: 'PATCH' as const, url: SETTINGS, body: setting('rollout.everyone', id) } } : {}) })) }),
    ]),
    ...when(
      ended.length,
      section('ended', 'What was tried before', ended.map((t) => row(nameOf(t).replace(/,$/, ''), `${t.state === 'given' ? 'Everyone got it' : 'Taken back'} ${dayWords(dayOf(t.endedAt!))}${t.byRule === 'bad' ? ', by itself: it failed twice as often' : t.byRule === 'good' ? ', by itself: it did well' : ''}.`))),
    ),
  ];
  return { title: 'Versions', says: 'What is running, and who gets the new one first.', acts: [], blocks };
};
