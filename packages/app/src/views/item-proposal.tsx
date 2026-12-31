/**
 * A proposal on its item's page (VAN-3028, VAN-5017): what it rests on,
 * and each change drawn on what it changes, a new item as the card it
 * would be on its list. Its owner unticks a card to leave it out, and
 * accepts the rest in one act, on the move card that holds them.
 */
import type { ItemModel } from '../../../hub/src/web/item-model.ts';
import type { ProposalCard } from '../../../hub/src/web/item-body.ts';
import { Alert } from '../kit/alert.tsx';
import { Icon } from '../kit/icon.tsx';
import { useWrite } from '../lib/write.ts';
import { WriteError } from '../kit/controls.tsx';

type P = NonNullable<ItemModel['proposal']>;

/** Prose the hub rendered and escaped. */
const Html = ({ html, className, as: Tag = 'div' }: { readonly html: string; readonly className?: string; readonly as?: 'div' | 'p' | 'span' }) => <Tag {...(className ? { className } : {})} dangerouslySetInnerHTML={{ __html: html }} />;

/** The word a card leads with, by what it does to the plan. */
const VERB: Readonly<Record<ProposalCard['kind'], string>> = { new: 'New item', field: 'Change', drop: 'Drop', link: 'Link', order: 'Move', done: 'Done', page: 'Page' };

/** The changes that can no longer be made, which approving leaves out, each with its reason's first fact, so the line fits a phone. */
export function LeftOut({ why }: { readonly why: readonly string[] }) {
  const facts = [...new Set(why.map((w) => w.split(/, which is closed|; /)[0]!))];
  return <Alert tone="info" closable={false}>{`${why.length} left out: ${facts.join(', ')}.`}</Alert>;
}

/** A stale page's change: why the page is out of date, then the words that go and the words that take their place. */
export function PageEdits({ page }: { readonly page: NonNullable<ProposalCard['page']> }) {
  return (
    <div className="ip-page">
      {page.why.length ? (
        <ul>
          {page.why.map((w) => (
            <li key={w}>{w}</li>
          ))}
        </ul>
      ) : null}
      {page.edits.map((e, i) => (
        <div key={i} className="ip-swap">
          <del>{e.old}</del>
          {e.new ? <ins>{e.new}</ins> : null}
        </div>
      ))}
    </div>
  );
}

function Card({ c, tick, on, set }: { readonly c: ProposalCard; readonly tick: boolean; readonly on: boolean; readonly set: (on: boolean) => void }) {
  const fresh = c.kind === 'new' && !c.key;
  return (
    <article className={`ip-card ch-${c.kind}${on ? '' : ' off'}`}>
      <div className="ip-top">
        {tick ? (
          <label className="ip-tick">
            <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} aria-label={`Accept: ${c.title}`} />
          </label>
        ) : null}
        <span className="ip-verb">{fresh ? `+ ${VERB.new}` : VERB[c.kind]}</span>
        <span className="ip-where">{fresh ? (c.where ?? '') : c.key}</span>
      </div>
      <h3>{c.page ? <a href={c.page.href}>{c.title}</a> : c.title}</h3>
      {c.lead ? <Html as="p" className="ip-lead" html={c.lead.html} /> : null}
      {!fresh && c.to !== undefined ? (
        <p className="ip-diff">
          {c.field ? <span>{c.field}</span> : null}
          {c.from !== undefined ? <del>{c.from}</del> : null}
          {c.from !== undefined ? <Icon name="right" size={12} /> : null}
          <ins>{c.to}</ins>
        </p>
      ) : null}
      {c.note ? <p className="ip-lead">{c.note}</p> : null}
      {c.page ? <PageEdits page={c.page} /> : null}
      {c.tags?.length || c.doneWhen ? (
        <div className="ip-tags">
          {c.tags?.map((t) => (
            <span key={t}>{t}</span>
          ))}
          {c.doneWhen ? <span>{c.doneWhen === 1 ? '1 done-when line' : `${c.doneWhen} done-when lines`}</span> : null}
        </div>
      ) : null}
      {c.rest ? (
        <details className="ip-more">
          <summary>Read it all</summary>
          <Html className="rec-body" html={c.rest.html} />
        </details>
      ) : null}
    </article>
  );
}

/** What it rests on, its cards, and what it does to the milestones. */
export function ProposalCards({ p, off, set }: { readonly p: P; readonly off: ReadonlySet<string>; readonly set: (id: string, on: boolean) => void }) {
  const tick = p.open && p.cards.length > 1;
  return (
    <>
      {p.evidence ? (
        <p className="ip-ev">
          Rests on <Html as="span" html={p.evidence.html} />
        </p>
      ) : null}
      {p.view.stale.length ? <Alert tone="warn" closable={false}>{`${p.view.stale.join(', ')} changed since this was proposed. Each change below reads against the roadmap as it is now.`}</Alert> : null}
      {p.view.gone.length && p.cards.length ? <LeftOut why={p.view.gone.map((g) => g.why)} /> : null}
      {p.cards.length ? (
        <div className="ip-cards">
          {p.cards.map((c) => (
            <Card key={c.id} c={c} tick={tick} on={!off.has(c.id)} set={(on) => set(c.id, on)} />
          ))}
        </div>
      ) : null}
      {p.view.changes.filter((c) => !p.cards.length || !(p.cards.some((x) => x.id === c.id) || p.view.gone.some((g) => g.id === c.id))).map((c) => (
        <p key={c.id} className="ic-says">
          {c.line}
        </p>
      ))}
      {p.view.lenses.map((l) => (
        <div key={l.name} className="ip-lens">
          <h3>{l.name.charAt(0).toUpperCase() + l.name.slice(1)}</h3>
          <ul>
            {l.lines.map((x, i) => (
              <li key={i}>{x}</li>
            ))}
          </ul>
        </div>
      ))}
    </>
  );
}

/** Accept every change left ticked, in one act: all of them, or the ones named. */
export function AcceptChanges({ api, p, off }: { readonly api: string; readonly p: P; readonly off: ReadonlySet<string> }) {
  const w = useWrite();
  const ids = p.cards.map((c) => c.id).filter((id) => !off.has(id));
  const n = p.cards.length;
  const label = ids.length === n ? (n === 1 ? 'Accept' : `Accept ${n} changes`) : `Accept ${ids.length} of ${n}`;
  return (
    <>
      <button type="button" className="btn primary" disabled={w.busy || !ids.length} onClick={() => void w.run('POST', `${api}/move`, { accept: ids.length === n ? true : ids })}>
        {label}
      </button>
      <WriteError text={w.error} />
    </>
  );
}
