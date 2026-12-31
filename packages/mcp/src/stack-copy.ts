/**
 * This machine's copy of the person's stack of instructions (ORC-0080
 * point 7, VAN-5081): the same layers, lowest first, that every
 * conversation the hub opens for them reads. The plugin's session-start
 * hook (scripts/stack-check.sh) refreshes it in two parts with a shell and
 * curl alone, so a laptop with no runtime installed gets it (VAN-3167).
 * All of who the person is (the organization's layer, the persona, the
 * layers handed out with their tools, and their own words), which is the
 * same wherever they work, is the whole of the user memory file the
 * runtime loads (`~/.claude/CLAUDE.md`, or the file `VANTAGE_STACK_INTO` names), with
 * the machine's facts the estate generates on top
 * (`VANTAGE_MACHINE_FACTS`). Nothing in it is written by hand: the first
 * time, what the person had written there goes to the hub as their own
 * instructions, and from then the hub is the source. The instructions of
 * where a session works, its space and the area in it, are handed to that
 * session alone as the hook's own words, so two sessions in two spaces
 * never read each other's. The hub works out what the hook says
 * (`POST /session/stack`); this file holds the words both sides share.
 */

/** The first line of a file the plugin writes whole. */
export const WHOLE_LEAD = '<!-- Written whole by the Vantage plugin';

/** Text with every hub's block taken out: the stack copy the plugin wrote is never the person's own. */
function withoutBlocks(text: string): string {
  return text.replace(/<!-- vantage stack from [^\n]*-->[\s\S]*?<!-- end of the vantage stack from [^\n]*-->/g, '');
}

/** What the file holds that the plugin did not write: the person's own words, to bring in once. A file the plugin wrote whole holds none, and the machine's facts, which another tool wrote there, are not theirs. */
export function ownWords(file: string, facts = ''): string {
  if (file.startsWith(WHOLE_LEAD)) return '';
  const machine = facts.trim();
  const own = withoutBlocks(file);
  return (machine ? own.replace(machine, '') : own).replace(/\n{3,}/g, '\n\n').trim();
}

export interface StackPartLine {
  readonly layer: string;
  readonly name: string;
  readonly version: string;
}

/** The parts a stack lists, as one short phrase: "estate 3, space shop 2, person standing 1a2b". */
const partsLine = (parts: readonly StackPartLine[]): string => parts.map((p) => `${p.layer}${p.name === p.layer ? '' : ` ${p.name}`} ${p.version}`).join(', ');

/** The line a session starts with: the stack's version and parts, and where the shared part is. */
export function stackLine(hub: string, a: { readonly version: string; readonly parts: readonly StackPartLine[]; readonly space?: string | undefined; readonly into?: string | undefined; /** Whether the words before this line hold the space's own. */ readonly here?: boolean }): string {
  const what = a.parts.length ? `version ${a.version} (${partsLine(a.parts)})` : 'no layers yet';
  const where = a.into ? `; they are in ${a.into}${a.here ? ', and those of where you work are above' : ''}` : '';
  return `Your instructions from ${hub} ${a.space ? `for work in ${a.space}` : 'for work in no space'}: ${what}${where}.`;
}
