// upstream: t3code timeline.work@6628e205ec27a2f2b179def12fdceba4525dd5e3
/** The glyph beside a step or a group of steps: what kind of thing Sprout did. */
import type { WorkLogEntry } from '../work-log/entry.ts';
import { toolGroupAction, type ToolGroupSummaryKind } from '../work-log/presentation.ts';
import { cn } from '../ui/cn.ts';
import { BrainIcon, CloseIcon, ErrorIcon, EyeIcon, HammerIcon, SearchIcon, SquarePenIcon, WrenchIcon } from '../ui/icons.tsx';

/** A step that failed keeps its glyph, washed out, with a mark after its label. */
export const failedToolIconClassName = 'text-bad-ink/60';

export type WorkEntryIconName = 'brain' | 'circle-alert' | 'eye' | 'hammer' | 'search' | 'square-pen' | 'wrench' | 'x';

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
  return entry.itemType === 'reasoning' ? 'brain' : toolGroupSummaryIconName(toolGroupAction(entry));
}

const GLYPHS = {
  brain: BrainIcon,
  'circle-alert': ErrorIcon,
  eye: EyeIcon,
  hammer: HammerIcon,
  search: SearchIcon,
  'square-pen': SquarePenIcon,
  wrench: WrenchIcon,
  x: CloseIcon,
} as const satisfies Record<WorkEntryIconName, unknown>;

export function ToolActivityIconView({ name, className, muted }: { readonly name: WorkEntryIconName; readonly className: string; readonly muted: boolean }) {
  const Glyph = GLYPHS[name];
  return <Glyph className={cn(className, muted && 'opacity-70')} />;
}
