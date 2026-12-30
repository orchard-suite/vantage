/**
 * What the suite asks an agent, and what a scripted agent does with each
 * ask. The asks are plain words a real model follows too, so one suite
 * holds a host with a scripted agent in a landing's check and the same
 * host with its real agent by hand. A host's own scripted agent, in
 * whatever language, follows the rule `scripted` states.
 */

/** How far the `long` ask counts: far enough that a real model is still writing when the suite stops it. */
export const LONG_COUNT = 2000;

/** How long the `later` ask's command runs before it wakes the agent, in seconds. */
export const LATER_SECONDS = 3;

/** The asks, as the suite sends them. */
export const ASKS = {
  /** Answered with the word alone. */
  reply: (word: string): string => `Reply with exactly this one word and nothing else: ${word}`,
  /** A turn that writes for a long while, so the suite can stop it part way. It needs no tool. */
  long: `Write the whole numbers from 1 to ${LONG_COUNT} in order, one on each line, and nothing else.`,
  /** Answered with the word of the session's first `reply` ask: only a session that kept what was said can. */
  recall: 'What was the one word I first asked you to reply with in this conversation? Reply with exactly that word and nothing else.',
  /** A turn that calls a tool: the agent runs a shell command and says what it printed. */
  shell: (word: string): string => `Use your shell tool to run exactly this command, then reply with its output and nothing else: echo ${word}`,
  /** A turn that puts a question to its person with the agent's question tool, and says the answer it is given. */
  question: (a: string, b: string): string => `Use your question tool to ask me which I pick, ${a} or ${b}, then reply with exactly the one I pick and nothing else.`,
  /** A turn that leaves work running, which wakes the agent later with no message from its person. */
  later: (word: string): string =>
    `Use your shell tool with run_in_background set to true to run exactly this command: sleep ${LATER_SECONDS} && echo ${word}\nThen reply STARTED and end your turn. When the command finishes, reply with its output and nothing else.`,
} as const;

/** The head the hub puts on a message for the shared host: the day, then the page its person is on, each in brackets, and a blank line. A person's own machine hears how the chat shows its words there too, once, between tags. */
const HEAD = /^(?=[[<])(?:\[[^\n]*\]\n)*(?:<([\w-]+)>\n[^]*?\n<\/\1>\n)?\n/;
const ownWords = (message: string): string => message.replace(HEAD, '');

const REPLY = /^Reply with exactly this one word and nothing else: (\S+)$/;
const SHELL = /: echo (\S+)$/;
const LATER = /: sleep \d+ && echo (\S+)\n/;
const QUESTION = /^Use your question tool to ask me which I pick, (\S+) or (\S+), then reply/;

/** The question the `question` ask puts to its person, as the agent's question tool asks it. */
export const QUESTION_ASKED = 'Which do you pick?';

/** What a scripted agent does with one message: says words, counts aloud, or runs a shell command and says what it printed. */
export type Script = { readonly say: string } | { readonly count: number } | { readonly echo: string } | { readonly later: string } | { readonly ask: readonly [string, string] };

/**
 * The scripted agent's rule. A `reply` ask is answered with its word. The
 * `long` ask is answered with the numbers from 1 to `LONG_COUNT`, one to
 * a line, each its own piece of text with a pause of a few milliseconds
 * before the next. A message that ends in `: echo <word>` calls the tool
 * `Bash` with `{"command": "echo <word>"}`, which answers the word, and
 * is then answered with the word. The `later` ask calls `Bash` with its
 * command, which answers at once that it runs, and is answered STARTED;
 * `LATER_SECONDS` after, with no turn running, the agent begins a turn
 * of its own and says the word. The `question` ask raises `asked` with
 * one question, `QUESTION_ASKED`, whose options are its two words, in
 * the call `ask_<turn>`; the answer that names the call is said back
 * as the answer to that question, or NONE when it gives none. The
 * `recall` ask is answered with the
 * word of the first `reply` ask among `said`, the messages the session
 * was sent before this one, or NOTHING with none. Anything else is
 * answered OK. A steer into a turn is read before the turn's next piece:
 * the turn goes on as that message's own ask, by the same rule. A message
 * the hub heads with the day and the page its person is on is read from
 * the words after that head.
 */
export function scripted(message: string, earlier: readonly string[]): Script {
  const words = ownWords(message);
  const said = earlier.map(ownWords);
  const reply = REPLY.exec(words);
  if (reply) return { say: reply[1]! };
  if (words === ASKS.long) return { count: LONG_COUNT };
  const later = LATER.exec(words);
  if (later) return { later: later[1]! };
  const shell = SHELL.exec(words);
  if (shell) return { echo: shell[1]! };
  const question = QUESTION.exec(words);
  if (question) return { ask: [question[1]!, question[2]!] };
  if (words === ASKS.recall) {
    for (const earlier of said) {
      const first = REPLY.exec(earlier);
      if (first) return { say: first[1]! };
    }
    return { say: 'NOTHING' };
  }
  return { say: 'OK' };
}
