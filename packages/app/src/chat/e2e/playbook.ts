/**
 * What the stand-in Claude Code does with a message, by its words, so a
 * browser test drives it by what it types:
 *
 * - "ask": asks which shop, then says what the person chose.
 * - anything else: says the words back.
 */
import type { Step, Turn } from '../../../../hub/src/sprout/testing.ts';
import { answerUsing, blockStart, done, messageStart, textDelta, toolCall, toolResult } from '../../../../hub/src/sprout/testing.ts';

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

const saying =
  (text: string): Step =>
  async (t) => {
    begin(t.say);
    for (const part of text.match(/[\s\S]{1,8}/g) ?? []) t.say(textDelta(0, part));
    finish(t.say, 0.001);
  };

export function play(text: string): Step {
  const said = words(text);
  if (/\bask\b/i.test(said)) return ask;
  return saying(`You said: ${said}`);
}
