/**
 * What every agent is told when it connects, by the hub and by the laptop
 * bridge alike. The first paragraph stands alone: some hosts read only
 * that much. Skills point here and do not repeat it.
 */
const LEAD =
  'Vantage holds diagrams (YAML), pages (Markdown), and decision records as text at addresses: workspace/document, workspace/document/pages/x.md, SHOP-2001. Climb: vantage_outline (names and sizes), vantage_find (lines), vantage_read (one part, address#part), vantage_patch (swap one exact string). Never read a whole thing when a part answers. Never write a whole thing when a patch does. Put many reads or edits in one call.';

const REST = [
  'The language and rules are at the address guide: outline it, read the topic you need. A refusal names its topic.',
  'Before you say how a system or standard works, vantage_find it here. When a decision changes it, patch the smallest part now wrong.',
  'Advice is a fix (guide#alignment): before you give a plan, a design, or a recommendation for a program, read its spine, its standard, and the records on what it changes. For each thing it removes, merges, or moves, say where its job goes and the record it follows or changes.',
  'Make slides here as decks, in place of PowerPoint (guide#deck-slides).',
  'Save what a person asked for before you answer (vantage_write to ~ is their own space).',
  'To a person, name a thing only as [KEY (Title)](url) or [Name](url), copied whole from its answer each time; never a key without its title, its contents, or a rel like waits-on.',
  'Comments, history, connectors, publishing, and record moves: vantage_tool.',
  'A rewrite of a thing that exists merges from the version you last read whole: read it first, or patch. Lease a thing before a long edit (vantage_lease); a lease never blocks.',
  'Edit code only in your own session\'s worktree and land from it, never in a shared checkout.',
  'The hub keeps the books (guide#the-hub-keeps-the-books): commits name your item, Fixes KEY when done. Add nothing else.',
  'What must finish before an item: KEY#path.',
  'Your person\'s go means build it, never only file it. Ask them only a ruling, a choice between two top answers, or a step only they can do. Tell them only of your own work, never what is next.',
];

const LAPTOP = 'You have a disk here. For more than a line or two, vantage_checkout into a folder, edit with your own tools, and vantage_sync. Give a path where a tool takes content.';

export function agentInstructions(opts: { readonly laptop?: boolean } = {}): string {
  return [LEAD, ...REST, ...(opts.laptop ? [LAPTOP] : [])].join('\n');
}

export const INSTRUCTIONS_LEAD = LEAD;
