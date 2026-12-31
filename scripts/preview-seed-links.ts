/**
 * The preview hub's pages that name each other (VANW-267): Beacon's words,
 * a page on opening a store that uses them with no markup and names an
 * item, a record, and a person, a page that says the same thing word for
 * word, and a page that links to it, so a page's Linked from, a term's and
 * an item's Named in, and the insights on words and copies each show
 * something real.
 */
type Call = (method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const page = (title: string, extra = ''): string => `title: ${title}\nviews:\n  - { id: main, kind: doc, title: ${title}, file: pages/main.md${extra} }\n`;

const WORDS = '## Shelf date\n\nThe day a new price has to be on the shelf in every store.\n\n## Price book\n\nEvery price a store sells at, with the day each one starts.\n\nOther names: PB\n\n## Dry run\n\nA store opens for its own staff first, with real labels and no customers.\n';

const CHECKS = '# Checks before a store opens\n\n## The day before\n\nPrint one label from each printer. Hold it against the shelf.\n\n## The morning\n\nWalk the store with its manager. Fix what is wrong before the doors open.\n';

export async function seedLinks(call: Call, space: string, names: { readonly item: string; readonly record: string; readonly person: string }): Promise<void> {
  const make = (name: string, text: string, extra?: string) => call('POST', `/workspaces/${space}/documents`, { name, yaml: page(name, extra), pages: { 'pages/main.md': text } });
  await make('Beacon words', WORDS, ', glossary: workspace');
  await make('Checks before a store opens', CHECKS);
  await make('Store checks again', CHECKS);
  await make('How a store opens', `# How a store opens\n\nA new store has three weeks from its keys to its first customer. ${names.person} runs each opening.\n\n## Three weeks before\n\nPick the Shelf date with the store's manager. Load the Price book that starts on it, and print the first labels. The work on label sizes is ${names.item}, and ${names.record} says how prices are kept.\n\n## The week before\n\nHold a Dry run with the staff. Print every label again on the morning of it, because the PB may have moved. Send the POS team the count of labels that did not match.\n\n## The day before\n\nGo through the [checks](view:checks-before-a-store-opens>main). When the POS does not read a label, stop and ask.\n`);
  await make('Who opens a store', '# Who opens a store\n\nThe opening team is three people for three weeks. They follow [How a store opens](view:how-a-store-opens>main), and they own the Shelf date.\n');
  await make('What we learned in spring', `# What we learned in spring\n\nTwo stores opened late. Both skipped the Dry run. [How a store opens](/w/${space}/how-a-store-opens) now says when to hold it, and ${names.item} fixed the labels.\n`);
}
