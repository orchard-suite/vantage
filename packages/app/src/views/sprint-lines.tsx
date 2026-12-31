/**
 * A running sprint in one line (VAN-3211), on Today and a space's
 * Overview: its name, its space and day, a bar of its five groups, how
 * many need the reader, and its likely day, opening the sprint. More than
 * a few fold to Orchestrate. When nothing runs, Today's one quiet line
 * names the reader's drafts that should have started, and opens
 * Orchestrate's Plans, where Start is.
 */
import type { SprintLines } from '../../../hub/src/web/sprint-lines.ts';

const GROUPS = ['you', 'building', 'ready', 'waiting', 'shipped'] as const;

function Mini({ counts }: { readonly counts: SprintLines['lines'][number]['counts'] }) {
  return (
    <span className="spl-mini" aria-hidden="true">
      {GROUPS.map((g) => (counts[g] ? <span key={g} style={{ flex: counts[g], background: `var(--group-${g})` }} /> : null))}
    </span>
  );
}

/** How many sprints run, those folded to Orchestrate too. */
export const sprintsRun = (s: SprintLines): number => s.lines.length + s.more;

/** The running sprints as a block of a page's side, under what the page is for. */
export function RunningSprints({ s }: { readonly s: SprintLines }) {
  return (
    <section className="spl-box" id="sprints" aria-label={s.waiting ? 'Sprints to start' : 'Running sprints'}>
      <h2 className="wg-name">{s.waiting ? 'Sprints to start' : 'Running sprints'}</h2>
      <SprintLinesView s={s} />
    </section>
  );
}

function SprintLinesView({ s }: { readonly s: SprintLines }) {
  if (s.waiting) {
    const n = s.waiting.names.length;
    return (
      <div className="spl">
        <a className="spl-l" href={s.waiting.href}>
          <b>{n === 1 ? '1 sprint waits to start' : `${n} sprints wait to start`}</b>
          <span className="muted">{s.waiting.names.join(' · ')}</span>
          <span className="go">Orchestrate ›</span>
        </a>
      </div>
    );
  }
  return (
    <div className="spl">
      {s.lines.map((l) => (
        <a key={l.key} className="spl-l" href={l.href}>
          <span className="nm">{l.title}</span>
          <span className="muted">{[l.space, l.day].filter(Boolean).join(' · ')}</span>
          <Mini counts={l.counts} />
          {l.counts.you ? (
            <span className="lead">
              <b>{l.counts.you}</b> needs you
            </span>
          ) : (
            <span className="muted">nothing needs you</span>
          )}
          {l.likely ? <span>{l.likely}</span> : null}
          <span className="go">Open ›</span>
        </a>
      ))}
      {s.more ? (
        <a className="spl-more" href={s.orchestrate}>
          and {s.more} more in Orchestrate
        </a>
      ) : null}
    </div>
  );
}
