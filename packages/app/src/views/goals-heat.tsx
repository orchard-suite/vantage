/**
 * The Goals place's heat map (VAN-5054 point 7): one row a scope, one
 * column a month, each cell's color how that scope's goals stood against
 * their pace at the month's end. A cell says it in words too, and opens
 * the table of that scope's goals.
 */
import type { PlaceHeat } from '../../../hub/src/web/goals-heat-model.ts';

export function GoalsHeat({ h, none }: { readonly h: PlaceHeat; readonly none: string }) {
  if (!h.rows.length) return <p className="none-here" dangerouslySetInnerHTML={{ __html: none }} />;
  return (
    <div className="gpl-heat">
      <table aria-label={h.label}>
        <thead>
          <tr>
            <th scope="col">Area</th>
            {h.months.map((m) => (
              <th key={m} scope="col">
                {m}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {h.rows.map((r) => (
            <tr key={r.scope || 'none'}>
              <th scope="row" style={{ paddingLeft: `${8 + r.depth * 14}px` }}>
                {r.href ? <a href={r.href}>{r.name}</a> : r.name}
              </th>
              {r.cells.map((c, i) => (
                <td key={h.months[i]} {...(c.mark ? { 'data-mark': c.mark } : {})} title={c.title}>
                  {c.mark && r.href ? (
                    <a href={r.href} aria-label={c.title}>
                      {c.text}
                    </a>
                  ) : (
                    <span aria-label={c.title}>{c.text}</span>
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      <p className="gpl-key" aria-hidden="true">
        <span data-mark="ahead">Ahead</span>
        <span data-mark="pace">On pace</span>
        <span data-mark="behind">Behind</span>
        <span>Each cell is the area's goals at the month's end, against their pace.</span>
      </p>
    </div>
  );
}
