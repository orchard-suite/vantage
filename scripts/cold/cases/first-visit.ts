import type { ColdCase } from '../case.ts';

/** Today on a person's first visit (VAN-5066): what applies to them, and what each empty spot says. */
export default {
  description: 'Dee joined the shop today and holds nothing yet: her Today, and her Inbox, as she first sees them.',
  what: 'page',
  text: async (w) => `${await w.page('/', 'dee')}\n\n---\n\n${await w.page('/inbox', 'dee')}`,
} satisfies ColdCase;
