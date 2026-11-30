/** The small marks every list shares (VAN-5010): a state's ring and an agent's face. */
import type { Row } from '../tracking/read.ts';
import { escapeHtml } from './html.ts';

/** The status ring every list draws: a state's class, or a proposed record. */
export function ring(cls: Row['class'] | 'proposed'): string {
  return `<span class="ring ${cls}" aria-hidden="true"></span>`;
}

/** An agent's face: the mark's colors in a rounded square, with a dot while it works. */
export function agentFace(label: string, live: boolean): string {
  return `<span class="agent-face${live ? ' live' : ''}" title="${escapeHtml(label)}" aria-hidden="true"></span>`;
}
