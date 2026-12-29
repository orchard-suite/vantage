/** The shelf the preview hub's runtime tells of (ORC-1023): the tools its templates hold, each once. */
import type { ShelfTold } from '../packages/hub/src/templates/shelf.ts';

export const SHELF: readonly ShelfTold[] = [
  { id: 'code', description: 'The team repositories, through git.', authority: 'forge', levels: [{ name: 'read', description: 'Clones and fetches.' }, { name: 'use', description: 'Pushes too.', changes: true }] },
  { id: 'hub', description: "This hub, as a job's own agent.", authority: 'hub', levels: [{ name: 'work', description: 'Reads the guide and works items.', changes: true }, { name: 'write', description: 'Writes pages too.', changes: true }] },
  {
    id: 'mail',
    description: "The person's own mail.",
    authority: 'person',
    product: 'mail.example.com',
    levels: [{ name: 'read', description: 'Reads mail.' }, { name: 'draft', description: 'Writes drafts too.', changes: true }, { name: 'send', description: 'Sends mail too.', changes: true, sends_out: true }],
  },
  { id: 'stock', description: 'Stock counts in every store.', authority: 'person', product: 'stock.example.com', levels: [{ name: 'read', description: 'Reads counts.' }, { name: 'use', description: 'Changes counts too.', changes: true }] },
  {
    id: 'vantage',
    description: 'Vantage, as the person.',
    authority: 'person',
    product: 'vantage.example.com',
    levels: [
      { name: 'items', description: 'Reads pages, and works items.', changes: true },
      { name: 'pages', description: 'Writes pages too.', changes: true },
      { name: 'journal', description: 'Keeps the journal too.', changes: true },
      { name: 'all', description: 'Everything the person may do.', changes: true },
    ],
  },
  { id: 'web', description: 'Public web pages.', authority: 'public', levels: [{ name: 'read', description: 'Opens a page and reads it.' }] },
];
