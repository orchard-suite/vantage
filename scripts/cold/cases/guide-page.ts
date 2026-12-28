import type { ColdCase } from '../case.ts';

/** The guide's front page, where a person who has never seen Vantage starts (VAN-5098). */
export default {
  description: 'The front page of the Vantage guide, for a person who has never opened it.',
  what: 'page',
  text: (w) => w.page('/guide'),
} satisfies ColdCase;
