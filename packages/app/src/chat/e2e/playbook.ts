/**
 * What the stand-in Claude Code does with a message, by its words, so a
 * browser test drives it by what it types:
 *
 * - "slowly": answers a word every tenth of a second, and stops when told.
 * - "hold": starts an answer and goes on until it is stopped or moved.
 * - "ask": asks which shop, then says what the person chose.
 * - "plan": proposes a plan, and again after each change asked for,
 *   until the person approves it (three tries).
 * - "pictures": answers with two pictures and a diagram, each of which opens large.
 * - "subagents": hands two reads to subagents side by side, then answers.
 * - "show": sends the person a few words mid-turn and draws a page, then answers.
 * - "views": renders two views, whose tools return pictures, then answers.
 * - a held turn taken up again: holds while the hub moves it, and says
 *   it picked up where it left off when the test said Resume comes next.
 * - anything else: says the words back at once.
 */
import type { Step, Turn } from '../../../../hub/src/sprout/testing.ts';
import { answerUsing, blockStart, done, failed, messageStart, taskEnded, taskStarted, textDelta, toolCall, toolResult } from '../../../../hub/src/sprout/testing.ts';

export const RESUMED_ANSWER = 'Picked up where it left off.';
export const SLOW_WORDS = 30;

/** The person's own words: the run sends them after the place they wrote from. */
function words(text: string): string {
  return text.split('\n').at(-1)?.trim() ?? text;
}

let answers = 0;

function begin(say: Turn['say']): void {
  say(messageStart());
  say(blockStart(0, 'text'));
}

function finish(say: Turn['say'], cost: number): void {
  say(answerUsing(`msg_${++answers}`, { input_tokens: 40, output_tokens: 12, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }));
  say(done(cost));
}

const stopped = (t: Turn): Promise<'stopped'> => t.stopped.then(() => 'stopped' as const);

const slowly: Step = async (t) => {
  begin(t.say);
  for (let i = 1; i <= SLOW_WORDS; i++) {
    const tick = await Promise.race([stopped(t), Bun.sleep(100).then(() => 'tick' as const)]);
    if (tick === 'stopped') return t.say(failed(0.001, ['interrupted']));
    t.say(textDelta(0, `word${i} `));
  }
  finish(t.say, 0.002);
};

const hold: Step = async (t) => {
  begin(t.say);
  t.say(textDelta(0, 'Working on it'));
  await t.stopped;
  t.say(failed(0.001, ['interrupted']));
};

const ask: Step = async (t) => {
  const questions = [{ question: 'Which shop?', header: 'Shop', options: [{ label: 'North', description: 'The north shop' }, { label: 'South', description: 'The south shop' }], multiSelect: false }];
  t.say(toolCall('ask_1', 'AskUserQuestion', { questions }));
  const got = await t.ask('AskUserQuestion', 'ask_1', { questions });
  t.say(toolResult('ask_1', 'answered'));
  const chosen = got?.behavior === 'allow' ? String((got.updatedInput?.['answers'] as Record<string, string> | undefined)?.['Which shop?'] ?? 'nothing') : 'nothing';
  begin(t.say);
  t.say(textDelta(0, `You chose ${chosen}.`));
  finish(t.say, 0.001);
};

export const PLAN = '# Draw the shop\n\n## Summary\n\n1. Draw the shop floor.\n2. Add the dock.';

/** Proposes a plan until it gets a yes; each no comes back with its note, and the plan is proposed again. */
const plan: Step = async (t) => {
  for (let round = 1; ; round++) {
    const got = await t.ask('ExitPlanMode', `plan_${round}`, { plan: PLAN });
    if (got?.behavior === 'allow') break;
    if (got === null || round === 3) return t.say(failed(0.001, [`no yes to the plan: ${got?.message ?? 'no answer'}`]));
    begin(t.say);
    t.say(textDelta(0, `Changing the plan: ${got?.message?.split(': ').at(-1) ?? 'no answer'}`));
  }
  begin(t.say);
  t.say(textDelta(0, 'Starting on the plan.'));
  finish(t.say, 0.001);
};

const saying =
  (text: string): Step =>
  async (t) => {
    begin(t.say);
    for (const part of text.match(/[\s\S]{1,8}/g) ?? []) t.say(textDelta(0, part));
    finish(t.say, 0.001);
  };

const BLUE = 'iVBORw0KGgoAAAANSUhEUgAAAeAAAAFACAIAAADrqjgsAAADcklEQVR42u3UQQ0AAAjEsNOHCWwjBxuQNKmCPZbqAeCgSABg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDYBBAxg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGLQKAAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNIBBqwBg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDYBBAxg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNIBBA2DQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNYNASABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGrQKAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAfLaDzjNsGwfPMAAAAAElFTkSuQmCC';
const GREEN = 'iVBORw0KGgoAAAANSUhEUgAAAeAAAAFACAIAAADrqjgsAAADcklEQVR42u3UQQ0AAAjEsNOCMNziCxuQNKmCPZaaBuCgSABg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDYBBAxg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGLQKAAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNIBBqwBg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDYBBAxg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBA2DQAAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAAGDSAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNIBBA2DQABg0gEEDYNAABg2AQQNg0AAGDYBBAxg0AAYNYNASABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDYNAABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAYNIBBA2DQAAYNgEEDGDQABg2AQQMYNAAGDWDQABg0AAYNYNAAGDSAQQNg0AAGrQKAQQNg0AAGDYBBAxg0AAYNgEEDGDQABg1g0AAYNAAGDWDQABg0gEEDYNAABg2AQQNg0AAfLT115JiufSWvAAAAAElFTkSuQmCC';
/** Two subagents at once, each reading one place, one finding a problem. */
const subagents: Step = async (t) => {
  const places = [
    { call: 'agent_floor', task: 'task_floor', title: 'Read the shop floor', read: 'harbor/shop-floor', found: 'The floor is laid out well.' },
    { call: 'agent_dock', task: 'task_dock', title: 'Read the loading dock', read: 'harbor/loading-dock', found: 'The dock has no door to the street.' },
  ];
  for (const p of places) {
    t.say(toolCall(p.call, 'Agent', { description: p.title, prompt: `${p.title} and say what is wrong with it.`, subagent_type: 'general-purpose' }));
    t.say(taskStarted(p.task, p.title, p.call));
  }
  for (const p of places) t.say(toolCall(`${p.call}_read`, 'mcp__vantage__vantage_read', { addresses: [p.read] }, p.call));
  await Bun.sleep(2000);
  for (const p of places) {
    t.say(toolResult(`${p.call}_read`, 'Read.'));
    t.say(toolResult(p.call, p.found));
    t.say(taskEnded(p.task, 'completed', p.found));
  }
  begin(t.say);
  t.say(textDelta(0, 'Both read. The dock needs a door to the street.'));
  finish(t.say, 0.003);
};

/** The page the "show" step draws: a small table, in the theme's colors. */
export const SHOWN_PAGE = '<!doctype html><html><head><style>table{border-collapse:collapse;width:100%}td,th{border-bottom:1px solid var(--border);padding:6px 8px;text-align:left}th{color:var(--muted-foreground);font-weight:500}</style></head><body><table><tr><th>Week</th><th>Till takings</th></tr><tr><td>1</td><td>412</td></tr><tr><td>2</td><td>538</td></tr><tr><td>3</td><td>497</td></tr></table></body></html>';

/** Words sent mid-turn, then a page, then the answer. */
const show: Step = async (t) => {
  t.say(toolCall('show_note', 'mcp__sprout__send_to_user', { message: 'Reading the **till** for the last three weeks first.' }));
  t.say(toolResult('show_note', 'Shown to the person.'));
  t.say(toolCall('show_page', 'mcp__sprout__html_render', { html: SHOWN_PAGE, title: 'Till takings by week' }));
  t.say(toolResult('show_page', 'Shown to the person as "Till takings by week".'));
  begin(t.say);
  t.say(textDelta(0, 'Week two took the most.'));
  finish(t.say, 0.002);
};

/** Two renders whose tools return pictures, which stay in view under their steps. */
const views: Step = async (t) => {
  for (const [call, view, data] of [['view_floor', 'shop-floor', BLUE], ['view_dock', 'loading-dock', GREEN]] as const) {
    t.say(toolCall(call, 'mcp__vantage__vantage_render', { address: `harbor/${view}` }));
    t.say(toolResult(call, [{ type: 'text', text: `The ${view} view.` }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data } }]));
  }
  begin(t.say);
  t.say(textDelta(0, 'The dock view has no street door.'));
  finish(t.say, 0.002);
};

export const PICTURES = `The floor: ![Shop floor](data:image/png;base64,${BLUE}) and the dock: ![Loading dock](data:image/png;base64,${GREEN})\n\n\`\`\`mermaid\nflowchart LR\n  Counter[Front counter] --> Kitchen\n\`\`\``;

let resuming = false;

/** The test is about to press Resume: the next turn the hub sends again is that one, not a move. */
export function expectResume(): void {
  resuming = true;
}

export function play(text: string): Step {
  const said = words(text);
  if (resuming && text.includes('[From the hub, not the person:')) {
    resuming = false;
    return saying(RESUMED_ANSWER);
  }
  // A turn moved to another copy goes on as it was: only "hold" lives long enough to be moved.
  if (text.includes('[From the hub, not the person:') || /\bhold\b/i.test(said)) return hold;
  if (/\bslowly\b/i.test(said)) return slowly;
  if (/\bask\b/i.test(said)) return ask;
  if (/\bplan\b/i.test(said)) return plan;
  if (/\bpictures\b/i.test(said)) return saying(PICTURES);
  if (/\bsubagents\b/i.test(said)) return subagents;
  if (/\bshow\b/i.test(said)) return show;
  if (/\bviews\b/i.test(said)) return views;
  return saying(`You said: ${said}`);
}
