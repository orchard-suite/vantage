/**
 * A copied space's move report, in its settings: how much of what its team
 * uses in the tracker comes across, who the hub cannot name, what the
 * sign-in could not read, and each part with every thing in it and what
 * Vantage does in its place. The hub kept all of it; this only draws it.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import { percentAcross } from '../../../hub/src/web/space-words.ts';
import { Row, Sec } from '../kit/settings.tsx';

type Move = NonNullable<ViewOf<'space-settings'>['move']>;
type Part = Move['report']['parts'][number];
type Answer = Part['lines'][number]['answer'];

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** The answers of a thing the team does not use: they are listed last and not counted. */
const IDLE: ReadonlySet<Answer> = new Set(['dropped', 'not used']);
const TONE: Partial<Record<Answer, string>> = { 'comes across': ' ok', 'no answer yet': ' warn' };

/** The people the hub cannot name, in one line, those who hold the most first. */
function peopleLine(p: Move['report']['people']): string {
  if (!p.count) return 'Everyone the work names is known here.';
  const holding = p.names.filter((n) => n.open);
  const shown = holding.slice(0, 8).map((n) => `${n.name} (${n.open})`);
  const rest = holding.length - shown.length;
  const held = p.open ? `They hold ${p.open} open item${p.open === 1 ? '' : 's'}` : 'They hold no open item';
  return `${held}${shown.length ? `: ${shown.join(', ')}${rest > 0 ? `, and ${rest} more` : ''}` : ''}. Work goes to them here once they sign in.`;
}

function PartFold({ p }: { readonly p: Part }) {
  const used = p.lines.filter((l) => !IDLE.has(l.answer));
  const lines = [...used, ...p.lines.filter((l) => IDLE.has(l.answer))];
  const whole = used.filter((l) => l.answer === 'comes across').length;
  return (
    <details className="mv-part">
      <summary>
        <b>{cap(p.part)}</b> <span>{used.length ? `${whole} of ${used.length} come across` : 'None in use'}</span>
      </summary>
      <ul>
        {lines.map((l, i) => (
          <li key={i}>
            <span>
              <b>{l.name}</b>
              <small>{l.says}</small>
              {l.notes?.map((n) => (
                <small key={n}>{n}</small>
              ))}
            </span>
            <span className={`pill${TONE[l.answer] ?? ''}`}>{cap(l.answer)}</span>
          </li>
        ))}
        {p.more ? (
          <li>
            <small>And at least {p.more} more, not listed or counted.</small>
          </li>
        ) : null}
      </ul>
    </details>
  );
}

export function MoveReportSec({ m }: { readonly m: Move }) {
  const r = m.report;
  return (
    <Sec id="sp-move" title="Move report" lead={`What this team uses in ${m.tracker} project ${m.project}, and what Vantage does in its place. Last read: ${m.when}.`}>
      <Row label={`${percentAcross(r)} comes across`} small={`${r.across} of the ${r.total} things this team uses come across whole. The rest say below what happens to them.`} />
      <Row label={r.people.count ? `${r.people.count} ${r.people.count === 1 ? 'person has' : 'people have'} no account here` : 'People'} small={peopleLine(r.people)} />
      {r.unread.length ? (
        <Row
          label="What could not be read"
          small={r.unread.map((u) => (
            <span key={u.part} className="block">
              {cap(u.part)}: {u.why} To open it: {u.reach}.
            </span>
          ))}
        />
      ) : null}
      <div className="mv-parts">
        {r.parts.map((p) => (
          <PartFold key={p.part} p={p} />
        ))}
      </div>
    </Sec>
  );
}
