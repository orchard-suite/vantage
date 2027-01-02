/**
 * A card's headline (VAN-3188): the question someone asked, the move that
 * waits on the reader, or what the card is. The hub makes up no question.
 */
import { titleOf } from '../tracking/card-box.ts';
import { isRelease } from './gates.ts';
import type { DeskRow } from './queue.ts';
import { recordAsk } from './record-case.ts';
import type { BareStage } from './stage.ts';

/** What a check card says to its reader: what it is. Nobody asked them anything, so it asks nothing (VAN-3188). */
const CHECK_SAYS: Partial<Record<DeskRow['form'], string>> = {
  orphan: 'It shipped, and nobody marked it done.',
  freed: 'What it waited on is done. It is free to start.',
  stopped: 'The agent stopped before it finished.',
  due: 'This is due soon.',
  unasked: 'The hub took this off your Inbox.',
};

/** A card's headline: the question it asks, where someone asked one or the kind names a move that waits on the reader; else what the card is. The hub makes up no question (VAN-3188). */
export function askOf(s: BareStage): string {
  switch (s.form) {
    case 'record':
      return recordAsk(s.case.title, s.row.what);
    case 'batch':
      return `${s.rows.length} records drafted together wait on you. Accept them?`;
    case 'conflict':
      return s.row.title;
    case 'question':
      // The asker's own title is the headline, so the reader knows what it is about before they read on.
      return titleOf(s.card) ?? (s.card.step ? 'This step is yours to do.' : 'Can you answer this?');
    case 'proposal':
      return s.starts?.ask ?? 'Approve this roadmap change?';
    case 'insight':
      return 'Vantage noticed this.';
    case 'move':
      if (s.row.form === 'task') return 'This is yours to do.';
      if (!s.acts.some((a) => a.primary)) return 'This waits on you.';
      if (s.opening) return 'Do we take this on?';
      if (s.row.lane === 'approve') return 'Approve it?';
      return s.acts.length === 1 || !s.acts[1]?.primary ? `${s.acts[0]?.label ?? 'Move it'}?` : 'What happens next?';
    case 'approval':
      return 'Approve it?';
    case 'gate':
      return isRelease(s.gate) ? 'Approve the new version?' : 'Let it run?';
    case 'review':
      return s.row.title;
    case 'mention':
      return 'Can you reply?';
    case 'check':
      return CHECK_SAYS[s.row.form] ?? 'This needs a look.';
  }
}
