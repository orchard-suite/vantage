/** The shelf tools a template holds (ORC-1023): each with its product and level, what it does there, and what it can never do. */
import type { HeldRow } from '../../../hub/src/templates/shelf.ts';

export function HeldTools({ rows }: { readonly rows: readonly HeldRow[] }) {
  if (!rows.length) return null;
  return (
    <ul className="st-holds">
      {rows.map((h) => (
        <li key={h.tool}>
          <span>
            <b>{h.level ? `${h.tool}, ${h.level}` : h.tool}</b>: {h.does}
          </span>
          {h.nevers.map((n) => (
            <small key={n}>{n}</small>
          ))}
        </li>
      ))}
    </ul>
  );
}

/** The same, folded under a row whose page is about something else. */
export function HeldFold({ rows }: { readonly rows: readonly HeldRow[] }) {
  if (!rows.length) return null;
  return (
    <details className="st-jm">
      <summary>{rows.length === 1 ? 'The tool it holds' : `The ${rows.length} tools it holds`}</summary>
      <HeldTools rows={rows} />
    </details>
  );
}
