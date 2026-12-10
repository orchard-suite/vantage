/**
 * The Money room (VAN-5048 point 4): one total for the month across
 * agents, jobs, Sprout, and the hub model; every budget the hub keeps as a
 * meter, by the system that keeps it; the agent work that reported no
 * cost, as defects; then Agent spend and Model use, the two pages it took
 * in, each at its own anchor.
 */
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { MeterGroup, MoneyModel } from '../../../hub/src/web/money.ts';
import { AgentFace, PageHeader } from '../kit/marks.tsx';
import { SpendPart, UsePart } from './admin-spend.tsx';

function Total({ m }: { readonly m: MoneyModel }) {
  return (
    <div className="mn-total">
      <b>{m.total}</b>
      <p>{m.totalLine}</p>
      <span className="mn-split" aria-hidden="true">
        {m.sources.map((s) => (s.share ? <i key={s.id} className={`mn-s-${s.id}`} style={{ width: `${s.share}%` }} /> : null))}
      </span>
      <nav className="mn-srcs" aria-label="Where the money went">
        {m.sources.map((s) => (
          <a key={s.id} className="mn-src" href={s.href}>
            <span className={`mn-key mn-s-${s.id}`} aria-hidden="true" />
            <b>{s.title}</b>
            <span>{s.amount}</span>
            <small>{s.line}</small>
          </a>
        ))}
      </nav>
      {m.others ? <p>{m.others}</p> : null}
    </div>
  );
}

function Group({ g }: { readonly g: MeterGroup }) {
  return (
    <div className="mn-group" id={`mn-${g.id}`}>
      <h3>
        {g.title}
        {g.set ? (
          <a className="link" href={g.set.href}>
            {g.set.label}
          </a>
        ) : null}
      </h3>
      <p>{g.about}</p>
      {g.meters.length ? (
        <ul className="mn-meters">
          {g.meters.map((x, i) => (
            <li key={i} className={x.tone}>
              <span>
                {x.href ? (
                  <a className="link" href={x.href}>
                    {x.name}
                  </a>
                ) : (
                  <b>{x.name}</b>
                )}
                {x.detail ? <small>{x.detail}</small> : null}
              </span>
              <span className="mn-bar" role="meter" aria-label={x.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={x.pct}>
                <i style={{ width: `${x.pct}%` }} />
              </span>
              <span className="mn-used">{x.used}</span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mn-none">{g.none}</p>
      )}
    </div>
  );
}

export function AdminMoney({ view: v }: { readonly view: ViewOf<'admin-money'> }) {
  const m = v.money;
  const u = m.unpriced;
  return (
    <div className="adm">
      <PageHeader tile={{ form: 'icon', icon: 'coin' }} title="Money" sub={[`What the hub cost in ${m.month}, and every budget that limits it.`]} />
      <Total m={m} />

      <section className="st-sec" aria-labelledby="h-budgets">
        <div className="st-h">
          <h2 id="h-budgets">Budgets</h2>
          <p>Every budget the hub keeps, as it stands now.</p>
        </div>
        <div className="mn-groups">
          {m.budgets.map((g) => (
            <Group key={g.id} g={g} />
          ))}
        </div>
      </section>

      <section className="st-sec st-anchor mn-part" id="unpriced" aria-labelledby="h-unpriced">
        <div className="st-h">
          <h2 id="h-unpriced">Agent work with no cost</h2>
          <span className="n">{u.agents.length || ''}</span>
          <p>{u.line}</p>
        </div>
        {u.agents.length ? (
          <ul className="mn-defects">
            {u.agents.map((a) => (
              <li key={a.agent}>
                <AgentFace label={a.agent} size="lg" />
                <span>
                  <b>{a.agent}</b>
                  <small>
                    {a.runs}
                    {a.people ? `, for ${a.people}` : ''}. Last on{' '}
                    <a className="link" href={a.href}>
                      {a.key}
                    </a>
                  </small>
                </span>
                <span className="hl-num">last {a.last}</span>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      <SpendPart m={v.spend} />
      <UsePart m={v.use} />
    </div>
  );
}
