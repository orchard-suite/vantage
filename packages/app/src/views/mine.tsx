/**
 * My work (VAN-5044 point 4, the approved site plan): the reader's work
 * from now to later. Three small cards on top: how much is the reader's
 * move, how much is coming up, and their orders that move, which open
 * Orchestrate, where orders live. Under them the year's goals in one line
 * that opens to every goal against pace. Then the work as one list with
 * the row every list shares, under the query bar, grouped by the lens the
 * reader keeps: by when, by whose move, or by program. Picked rows raise
 * the bar of acts every list shares: an owner, or a plan, new or open.
 * Work in review rises as one sentence with one act; Later says what its
 * pile lacks.
 */
import { ControlLine, PageHeader } from '../kit/marks.tsx';
import { Alert } from '../kit/alert.tsx';
import { EmptyState } from '../kit/empty-state.tsx';
import { useCallback, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { MineCards } from '../../../hub/src/web/mine-list.ts';
import type { OrdersView } from '../../../hub/src/web/orders-model.ts';
import { MOVE_CHIP } from '../../../hub/src/web/order-words.ts';
import { LENS_WORD, MINE_LENSES } from '../../../hub/src/prefs/mine.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { Icon } from '../kit/icon.tsx';
import { MenuButton, Segmented } from '../kit/controls.tsx';
import { GoalBars } from '../widgets/instruments.tsx';
import { ListEngine } from './list/engine.tsx';
import { BulkBarView, FilterBarView } from './work-bars.tsx';
import { orderAt } from './orders.tsx';

/** The most orders the card lists; Orchestrate holds them all. */
const ORDERS_SHOWN = 3;

/** The goals in one line: how many are behind, a mark for each, and the days left; it opens to every goal against pace. */
function GoalLine({ g }: { readonly g: ViewOf<'mine'>['goals'] }) {
  if (!g.rows.length) return null;
  const behind = g.rows.filter((r) => r.behind).length;
  return (
    <details className="mw-goals">
      <summary>
        <span className="mw-gy">{`${g.year} goals${g.across ? ` across ${g.across}` : ''}`}</span>
        <span className={behind ? 'mw-gb behind' : 'mw-gb'}>{behind ? `${behind} of ${g.rows.length} behind pace` : `${g.rows.length} on pace`}</span>
        <span className="mw-gm" aria-hidden="true">
          {g.rows.map((r) => (
            <i key={r.key} className={r.behind ? 'behind' : undefined} />
          ))}
        </span>
        <span className="mw-gd">{`${g.daysLeft} days left`}</span>
        <Icon name="chevron" size={12} />
      </summary>
      <GoalBars g={g} />
    </details>
  );
}

/** A count of the reader's work, with a bar for its share of everything they hold. */
function Count({ label, n, of, tone }: { readonly label: string; readonly n: number; readonly of: number; readonly tone: 'accent' | 'quiet' }) {
  return (
    <section className="mw-card" aria-label={`${label}: ${n}`}>
      <h2>{label}</h2>
      <p className="mw-n">{n}</p>
      <span className="mw-bar" data-tone={tone}>
        <i style={{ width: `${of ? Math.round((n / of) * 100) : 0}%` }} />
      </span>
    </section>
  );
}

/** The reader's orders that move, each with where it is; the whole list lives in Orchestrate. */
function Orders({ v }: { readonly v: OrdersView }) {
  const moving = v.rows.filter((o) => o.move && o.move !== 'held').slice(0, ORDERS_SHOWN);
  return (
    <section className="mw-card mw-ords" aria-label="Your orders">
      <h2>
        Your orders
        <a href="/orchestrate">Orchestrate →</a>
      </h2>
      {moving.length ? (
        <ul>
          {moving.map((o) => (
            <li key={o.key}>
              <i aria-hidden="true" />
              <a href={o.href}>{o.title}</a>
              <span data-tone={o.move === 'person' ? 'ask' : undefined}>{o.move === 'person' ? MOVE_CHIP.person : orderAt(o)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mw-none">None moving now.</p>
      )}
    </section>
  );
}

function Cards({ c, orders }: { readonly c: MineCards; readonly orders: OrdersView }) {
  return (
    <div className="mw-cards">
      <Count label="Your move" n={c.move} of={c.all} tone="accent" />
      <Count label="Coming up" n={c.coming} of={c.all} tone="quiet" />
      <Orders v={orders} />
    </div>
  );
}

const LENS_LABEL = 'Lay out by, kept for you';

export function MineView({ view: m }: { readonly view: ViewOf<'mine'> }) {
  const { refresh, say } = useActs();
  const [said, setSaid] = useState<string | null>(null);
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set());
  const pickRow = useCallback((key: string, on: boolean) => setPicked((s) => (on ? new Set([...s, key]) : new Set([...s].filter((k) => k !== key)))), []);
  const clear = useCallback(() => setPicked(new Set()), []);
  const pick = (v: string): void => {
    const lens = MINE_LENSES.find((x) => x === v);
    if (!lens) return;
    send('PUT', '/api/v1/me/prefs', { 'mine.lens': lens })
      .then(() => refresh())
      .catch((e: Error) => say(e.message || 'That did not save.'));
  };
  // A person who holds no work yet reads what My work holds and how it fills, not an empty list (VAN-5066).
  if (!m.orders.rows.length && !m.list.source.rows.length && !m.filter.query) return <EmptyState spot="mine" size="l" />;
  return (
    <div className="mw-page">
      <PageHeader tile={{ form: 'icon', icon: 'clock' }} title="My work" actions={<Segmented label={LENS_LABEL} options={MINE_LENSES.map((l) => ({ label: LENS_WORD[l], value: l, pressed: m.lens === l }))} onPick={pick} />} />
      <Cards c={m.list.cards} orders={m.orders} />
      <GoalLine g={m.goals} />
      <ControlLine>
        {/* A phone lays out by the same lens from a menu on the control line, in place of the header's switch. */}
        <span className="mw-lens-ph">
          <MenuButton label={LENS_LABEL} ariaLabel={LENS_LABEL} align="left" items={MINE_LENSES.map((l) => ({ label: LENS_WORD[l], value: l, checked: m.lens === l }))} onPick={pick} />
        </span>
        <FilterBarView key={m.filter.query} f={m.filter} />
      </ControlLine>
      {said ? <Alert live>{said}</Alert> : null}
      <ListEngine src={m.list.source} d={m.list.display} picked={picked} pick={pickRow} clear={clear} say={setSaid} />
      <BulkBarView b={m.bulk} picked={[...picked]} clear={clear} rows={m.list.source.rows} />
    </div>
  );
}
