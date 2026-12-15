import type { ColdCase } from '../case.ts';

/** The Inbox with one question waiting (VAN-0014 point 10). */
export default {
  description: "Ada's Inbox, with the one question that waits on her.",
  what: 'page',
  text: (w) => w.page('/inbox'),
} satisfies ColdCase;
