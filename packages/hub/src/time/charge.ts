/**
 * Which program a time system's charge line serves (VAN-3097), from the
 * organization's charge lines at `time` (VAN-3095): the scope whose line
 * names the same project (by `project-id`, or by `project` against the
 * project's name) and agrees on every other key it names (`task`, `code`,
 * `service-item`), on the day charged. Where several agree, the line that
 * names the most keys wins, so a program that names a task takes it from
 * one that names only the project. Names compare without case.
 */
import { lineOn, type ChargeLine, type TimeSetting } from './settings.ts';

/** A charge line as the time system names it. */
export interface SystemLine {
  readonly projectId: string;
  readonly projectName?: string | null;
  readonly taskName?: string | null;
  readonly taskCode?: string | null;
  readonly serviceItem?: string | null;
}

const same = (a: string | null | undefined, b: string | null | undefined): boolean => !!a && !!b && a.trim().toLowerCase() === b.trim().toLowerCase();

/** How many keys a setting's line agrees on with the system's line, or 0 when it names another project or disagrees on a key. */
function fits(l: ChargeLine, s: SystemLine, projectOnly: boolean): number {
  // Planned time names only the project's name, so a line matches by its project id or by its project's name.
  const project = same(l['project-id'], s.projectId) || same(l.project, s.projectName) || same(l.project, s.projectId);
  if (!project) return 0;
  const keys = [l.task, l.code, l['service-item']].filter((k) => k !== undefined && k !== '').length;
  if (projectOnly) return keys ? 0 : 1;
  if (l.task && !same(l.task, s.taskName)) return 0;
  if (l.code && !same(l.code, s.taskCode)) return 0;
  if (l['service-item'] && !same(l['service-item'], s.serviceItem)) return 0;
  return 1 + keys;
}

/**
 * The scope a line is charged to on a day, or null when no scope's line
 * fits. With `projectOnly`, only a line that names the project and nothing
 * under it fits: a project's whole cost cannot be split by task.
 */
export function programOf(setting: TimeSetting, s: SystemLine, day?: string, projectOnly = false): string | null {
  let best: { scope: string; score: number } | null = null;
  for (const [scope, lines] of Object.entries(setting['charge-lines'])) {
    for (const l of lines) {
      if (day && !lineOn(l, day)) continue;
      const score = fits(l, s, projectOnly);
      if (score > (best?.score ?? 0)) best = { scope, score };
    }
  }
  return best?.scope ?? null;
}
