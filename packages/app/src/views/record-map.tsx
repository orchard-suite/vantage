/**
 * How a record connects (VAN-5044): a small picture of the records it
 * leans on, on the left, and the boxes and views that use it, on the
 * right, with the record between them. A side with more than fit folds
 * the rest into Every link; on a phone the picture gives way to the same
 * links as a list.
 */
import type { RailRow } from '../../../hub/src/web/record-view.ts';

/** The most nodes a side draws; the rest are one "more" node. */
const SIDE = 4;
const W = 426;
const NODE_W = 132;
const NODE_H = 44;
const GAP = 14;
const TOP = 28;
const ME_W = 96;
const ME_H = 50;
/** How many characters of a title fit on a node's line. */
const FIT = 19;

const cut = (s: string): string => (s.length > FIT ? `${s.slice(0, FIT - 1).trimEnd()}...` : s);

interface Node {
  readonly key: string;
  readonly line: string;
  readonly href?: string;
  readonly y: number;
}

/** One side's nodes, top to bottom, centred on the record; a side with more than fit ends in a count. */
function side(rows: readonly RailRow[], mid: number): Node[] {
  const shown = rows.length > SIDE ? rows.slice(0, SIDE - 1) : rows;
  const nodes: Omit<Node, 'y'>[] = shown.map((r) => ({ key: r.key, line: cut(r.title), href: r.href }));
  if (rows.length > SIDE) nodes.push({ key: `${rows.length - shown.length} more`, line: 'in Every link' });
  const span = nodes.length * NODE_H + (nodes.length - 1) * GAP;
  return nodes.map((n, i) => ({ ...n, y: mid - span / 2 + i * (NODE_H + GAP) }));
}

/** A link's curve from one side's edge to the record's. */
const curve = (x1: number, y1: number, x2: number, y2: number): string => {
  const mx = (x1 + x2) / 2;
  return `M${x1} ${y1} C${mx} ${y1} ${mx} ${y2} ${x2} ${y2}`;
};

function Box({ n, x, w }: { readonly n: Node; readonly x: number; readonly w: number }) {
  const body = (
    <>
      <rect className="rm-nd" x={x} y={n.y} width={w} height={NODE_H} rx={7} />
      <text className="rm-k" x={x + 10} y={n.y + 18}>
        {n.key}
      </text>
      <text x={x + 10} y={n.y + 34}>
        {n.line}
      </text>
    </>
  );
  return n.href ? <a href={n.href}>{body}</a> : <g>{body}</g>;
}

export function RecordMap({ me, leans, used }: { readonly me: string; readonly leans: readonly RailRow[]; readonly used: readonly RailRow[] }) {
  const rows = Math.max(1, Math.min(SIDE, Math.max(leans.length, used.length)));
  const h = TOP + rows * NODE_H + (rows - 1) * GAP + 8;
  const mid = TOP + (h - TOP) / 2 - 4;
  const left = side(leans, mid);
  const right = side(used, mid);
  const meX = (W - ME_W) / 2;
  const rightX = W - NODE_W;
  const words = `${me} leans on ${leans.length} ${leans.length === 1 ? 'record' : 'records'}, and ${used.length} ${used.length === 1 ? 'place uses' : 'places use'} it.`;
  return (
    <div className="rm">
      <svg className="rm-pic" viewBox={`-2 0 ${W + 4} ${h}`} role="img" aria-label={words}>
        <text className="rm-lab" x={0} y={14}>
          Leans on
        </text>
        <text className="rm-lab" x={rightX} y={14}>
          Used in
        </text>
        {left.map((n) => (
          <path key={`l${n.key}`} className="rm-ed" d={curve(NODE_W, n.y + NODE_H / 2, meX, mid)} />
        ))}
        {right.map((n) => (
          <path key={`r${n.key}`} className="rm-ed" d={curve(meX + ME_W, mid, rightX, n.y + NODE_H / 2)} />
        ))}
        {left.map((n) => (
          <Box key={`l${n.key}`} n={n} x={0} w={NODE_W} />
        ))}
        {right.map((n) => (
          <Box key={`r${n.key}`} n={n} x={rightX} w={NODE_W} />
        ))}
        <rect className="rm-me" x={meX} y={mid - ME_H / 2} width={ME_W} height={ME_H} rx={8} />
        <text className="rm-k" x={meX + 12} y={mid - 3}>
          {me}
        </text>
        <text x={meX + 12} y={mid + 14}>
          this record
        </text>
        {!leans.length ? (
          <text className="rm-none" x={0} y={mid + 4}>
            nothing yet
          </text>
        ) : null}
        {!used.length ? (
          <text className="rm-none" x={rightX} y={mid + 4}>
            nothing yet
          </text>
        ) : null}
      </svg>
      {leans.length > SIDE || used.length > SIDE ? (
        <details className="rm-all">
          <summary>Every link</summary>
          <Lists leans={leans} used={used} />
        </details>
      ) : null}
      <div className="rm-list">
        <Lists leans={leans} used={used} />
      </div>
    </div>
  );
}

const Lists = ({ leans, used }: { readonly leans: readonly RailRow[]; readonly used: readonly RailRow[] }) => (
  <>
    <List label="Leans on" rows={leans} />
    <List label="Used in" rows={used} />
  </>
);

/** The same links as a list, for a phone, where the picture would be too small to read. */
function List({ label, rows }: { readonly label: string; readonly rows: readonly RailRow[] }) {
  return (
    <div className="rm-side">
      <span className="caps">{label}</span>
      {rows.length ? (
        <ul>
          {rows.map((r) => (
            <li key={r.href + r.key}>
              <a href={r.href}>
                <span className="key">{r.key}</span>
                <span>{r.title}</span>
              </a>
              {r.note ? <small>{r.note}</small> : null}
            </li>
          ))}
        </ul>
      ) : (
        <p className="none">Nothing yet.</p>
      )}
    </div>
  );
}
