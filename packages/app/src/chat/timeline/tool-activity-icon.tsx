// upstream: t3code timeline.work@6628e205ec27a2f2b179def12fdceba4525dd5e3
/** The mark beside a step: the logo of the app it worked in, else a glyph that says what kind of thing Sprout did. One that failed wears a badge on it. */
import type { WorkLogEntry } from '../work-log/entry.ts';
import { toolGroupAction, workEntryIndicatesToolFailure, type ToolGroupSummaryKind } from '../work-log/presentation.ts';
import { cn } from '../ui/cn.ts';
import { BrainIcon, CloseIcon, ErrorIcon, EyeIcon, HammerIcon, SearchIcon, SquarePenIcon, TerminalIcon, WrenchIcon } from '../ui/icons.tsx';
import { AppIcon, FailedMark } from './source-icon.tsx';


export type WorkEntryIconName = 'brain' | 'circle-alert' | 'eye' | 'hammer' | 'search' | 'square-pen' | 'terminal' | 'wrench' | 'x';

export function toolGroupSummaryIconName(kind: ToolGroupSummaryKind): WorkEntryIconName {
  switch (kind) {
    case 'read':
      return 'eye';
    case 'edit':
      return 'square-pen';
    case 'search':
      return 'search';
    case 'other':
      return 'wrench';
    case 'reasoning':
      return 'brain';
    case 'mixed':
      return 'hammer';
  }
}

export function workEntryIconName(entry: WorkLogEntry): WorkEntryIconName {
  if (entry.itemType === 'reasoning') return 'brain';
  if (!entry.hub && entry.server === undefined) {
    if (entry.toolName === 'Bash') return 'terminal';
    if (entry.toolName === 'ToolSearch') return 'search';
  }
  return toolGroupSummaryIconName(toolGroupAction(entry));
}

const GLYPHS = {
  brain: BrainIcon,
  'circle-alert': ErrorIcon,
  eye: EyeIcon,
  hammer: HammerIcon,
  search: SearchIcon,
  'square-pen': SquarePenIcon,
  terminal: TerminalIcon,
  wrench: WrenchIcon,
  x: CloseIcon,
} as const satisfies Record<WorkEntryIconName, unknown>;

export function ToolActivityIconView({ name, className, muted }: { readonly name: WorkEntryIconName; readonly className: string; readonly muted: boolean }) {
  const Glyph = GLYPHS[name];
  return <Glyph className={cn(className, muted && 'opacity-70')} />;
}

/** The mark of a step, 16 pixels square. */
export function StepIcon({ entry }: { readonly entry: WorkLogEntry }) {
  const mark = entry.itemType === 'tool' && entry.app ? <AppIcon of={entry.app} /> : <ToolActivityIconView name={workEntryIconName(entry)} className="block size-4 shrink-0" muted />;
  return <span className="flex size-4 items-center justify-center text-muted">{workEntryIndicatesToolFailure(entry) ? <FailedMark>{mark}</FailedMark> : mark}</span>;
}
