// upstream: t3code composer.usage@7c6d78336c9655ac43953bbe0d82c0fa165269a2
/**
 * The model's usage limits for the credential Sprout spends, as Claude Code
 * last told them: a notice above the box when the conversation is near one,
 * and when it is out, with when it resets. Sprout has one provider and one
 * credential, so there is no account list and no other model to fall back to.
 */
import type { Conversation } from '../state/conversation.ts';
import { ErrorIcon, WarningIcon } from '../ui/icons.tsx';
import type { ComposerBannerStackItem } from './banner.tsx';

const WINDOWS: Readonly<Record<string, string>> = { five_hour: '5-hour', seven_day: 'weekly', seven_day_opus: 'weekly Opus', seven_day_sonnet: 'weekly Sonnet', overage: 'extra usage' };

const time = (iso: string): string => new Intl.DateTimeFormat(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));

/** The notice the limits call for now, or none while they are clear or a reset has passed. */
export function usageLimitsItem(c: Conversation | undefined, now: number, onDismiss: (id: string) => void): ComposerBannerStackItem | null {
  const l = c?.limits;
  if (!l || l.status === 'allowed') return null;
  const past = l.resetsAt !== undefined && Date.parse(l.resetsAt) <= now;
  if (past) return null;
  const id = `usage-limits:${l.seq}`;
  const at = l.resetsAt ? time(l.resetsAt) : null;
  if (l.status === 'rejected') return { id, variant: 'error', icon: <ErrorIcon />, title: 'Usage limit reached', description: at ? `Resets ${at}` : 'Reset time unavailable; retry manually' };
  const window = l.window ? `${WINDOWS[l.window] ?? l.window.replaceAll('_', ' ')} ` : '';
  const used = l.used !== undefined ? `${Math.round(l.used * 100)}% of the ${window}limit used` : `Near the ${window}limit`;
  return { id, variant: 'warning', icon: <WarningIcon />, title: 'Near the usage limit', description: at ? `${used} · resets ${at}` : used, dismissLabel: 'Dismiss usage limits', onDismiss: () => onDismiss(id) };
}
