/**
 * A space's records as one list (VAN-5017): the records that wait on the
 * reader first, with Accept and Decline in place, then every record under
 * its category, each with its seal, key, title, lead, day, and who decided
 * it. Status is a segmented control, category a menu, and the words a
 * filter that narrows as the reader types; Enter asks the hub, which reads
 * the whole record. J and K step through the rows.
 */
import { usePhone } from '../frame/page-bar.ts';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { RecordRow, RecordTag } from '../../../hub/src/web/records-page.ts';
import { Icon } from '../kit/icon.tsx';
import { KeyChip, PageHeader, Seal, InBar } from '../kit/marks.tsx';
import { MenuButton, Segmented } from '../kit/controls.tsx';
import { Time } from '../kit/time.tsx';
import { ApproverMark, Ruling } from '../kit/record.tsx';
import { useActs } from '../lib/acts.tsx';
import { navigate } from '../lib/router.ts';
import { typing } from '../lib/keys.ts';

/** How many rows a category shows before the rest fold. */
const SHOWN = 6;

function Tag({ t }: { readonly t: RecordTag }) {
  if ('pill' in t) return <span className={`pill${t.tone ? ` ${t.tone}` : ''}`}>{t.pill}</span>;
  if ('superseded' in t)
    return (
      <span className="rc-tag">
        Superseded by <KeyChip k={t.superseded.ref} href={t.superseded.href} />
      </span>
    );
  if ('clash' in t)
    return (
      <span className="pill bad rc-clash">
        Clashes with{' '}
        {t.clash.map((k) => (
          <KeyChip key={k.ref} k={k.ref} href={k.href} />
        ))}
      </span>
    );
  return <span className="rc-tag">{t.rule}</span>;
}

function Row({ r, hidden }: { readonly r: RecordRow; readonly hidden: boolean }) {
  return (
    <>
      <div className={`rc-row${r.gone ? ' gone' : ''}`} hidden={hidden}>
        <Seal status={r.status} />
        <KeyChip k={r.ref} href={r.href} card={{ title: r.title, mark: { seal: r.status }, line: r.statusLabel }} />
        <div className="rc-t">
          <a href={r.href}>{r.title}</a>
          {r.lead ? <p>{r.lead}</p> : null}
          {r.tags.length ? (
            <div className="rc-tags">
              {r.tags.map((t, i) => (
                <Tag key={i} t={t} />
              ))}
            </div>
          ) : null}
        </div>
        <Time at={r.on} title={r.onTitle}>
          {r.day}
        </Time>
        {r.who ? <ApproverMark a={r.who} /> : null}
      </div>
      {r.rule && !hidden ? (
        <div className="work-actions dec-rule dec-row-rule" aria-label={`Rule on ${r.ref}`}>
          <Ruling refKey={r.ref} suggested={r.suggested} />
        </div>
      ) : null}
    </>
  );
}

export function RecordsView({ view: m }: { readonly view: ViewOf<'records'> }) {
  const { act } = useActs();
  const phone = usePhone();
  const l = m.list;
  const [q, setQ] = useState(l?.find.q ?? '');
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => setQ(l?.find.q ?? ''), [l?.find.q]);
  // J and K move between the rows that show, never while the reader types.
  useEffect(() => {
    const press = (e: KeyboardEvent): void => {
      if (e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'j' && e.key !== 'k') || typing(e.target)) return;
      const rows = [...(list.current?.querySelectorAll<HTMLAnchorElement>('.rc-row:not([hidden]) .rc-t>a') ?? [])];
      if (!rows.length) return;
      e.preventDefault();
      const i = rows.indexOf(document.activeElement as HTMLAnchorElement);
      const next = rows[i < 0 ? (e.key === 'j' ? 0 : rows.length - 1) : Math.max(0, Math.min(rows.length - 1, i + (e.key === 'j' ? 1 : -1)))]!;
      next.focus();
      next.closest('.rc-row')?.scrollIntoView({ block: 'nearest' });
    };
    document.addEventListener('keydown', press);
    return () => document.removeEventListener('keydown', press);
  }, []);
  if (!l)
    return (
      <div className="records">
        <PageHeader tile={{ form: 'records' }} title="Decision records" />
        <p className="none-here">
          <b>No decision list yet.</b> Ask an editor to add one.
        </p>
      </div>
    );
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const hides = (r: RecordRow): boolean => words.some((w) => !r.words.includes(w));
  const seen = [...l.waiting, ...l.groups.flatMap((g) => g.rows)].filter((r) => !hides(r)).length;
  const create = l.create ? (
    <InBar>
      <button type="button" className="btn primary sm" aria-label="New record" onClick={() => act(`create:record:${m.slug}`)}>
        <Icon name="plus" size={14} />
        New record
      </button>
    </InBar>
  ) : null;
  const find = (e: FormEvent): void => {
    e.preventDefault();
    const p = new URLSearchParams([...l.find.keep, ...(q.trim() ? [['q', q.trim()] as const] : [])].map(([k, v]) => [k, v]));
    const s = p.toString();
    navigate(`${l.find.action}${s ? `?${s}` : ''}`);
  };
  const facts = [
    <KeyChip key="k" k={l.prefix} href={l.prefixHref} />,
    l.ruledBy ? (
      <span key="r" title={l.ruledBy.title}>
        {l.ruledBy.text}
      </span>
    ) : null,
    l.count,
  ];
  return (
    <div className="records">
      <PageHeader
        tile={{ form: 'records' }}
        title={l.title}
        bar="Decision records"
        sub={phone ? [...facts].reverse() : facts}
        actions={create}
      />
      <div className="rc-bar pline">
        {l.registries.length ? <MenuButton label={l.registries.find((r) => r.on)?.label ?? 'Registry'} ariaLabel="Registry" align="left" items={l.registries.map((r) => ({ label: r.label, href: r.href, checked: r.on }))} /> : null}
        <Segmented label="Status" options={l.statuses.map((s) => ({ label: s.label, href: s.href, pressed: s.on }))} />
        <span className="sp" />
        {l.categories.length ? <MenuButton label="Category: All" ariaLabel="Category" items={l.categories.map((c) => ({ label: c.label, href: c.href, checked: c.on }))} /> : null}
        <form className="rc-find find-ic" onSubmit={find}>
          <label className="sr-only" htmlFor="rc-q">
            Filter records by text
          </label>
          <Icon name="search" size={14} />
          <input id="rc-q" name="q" type="search" placeholder="Filter by text" value={q} onChange={(e) => setQ(e.target.value)} />
        </form>
      </div>
      <div className="rc-list" ref={list}>
        {l.waiting.length ? (
          <section className="rc-waits" aria-labelledby="rc-w">
            <h2 id="rc-w">
              <span className="rc-dot" aria-hidden="true" />
              Needs your approval
              <span className="ct">{l.waiting.length === 1 ? 'You approve it' : `You approve these ${l.waiting.length}`}</span>
            </h2>
            {l.waiting.map((r) => (
              <Row key={r.ref} r={r} hidden={hides(r)} />
            ))}
          </section>
        ) : null}
        {l.groups.map((g) => (
          <details key={g.digit} className="rc-group" open>
            <summary>
              <span className="tw" aria-hidden="true">
                <Icon name="chevron" size={12} />
              </span>
              <span className="rc-digit">{g.digit}</span>
              <b>{g.name}</b>
              <span className="ct">{g.rows.length}</span>
            </summary>
            {g.rows.slice(0, SHOWN).map((r) => (
              <Row key={r.ref} r={r} hidden={hides(r)} />
            ))}
            {g.rows.length > SHOWN ? (
              <details className="rc-more" open={words.length > 0 || undefined}>
                <summary className="btn sm">
                  Show {g.rows.length - SHOWN} more in {g.name}
                </summary>
                {g.rows.slice(SHOWN).map((r) => (
                  <Row key={r.ref} r={r} hidden={hides(r)} />
                ))}
              </details>
            ) : null}
          </details>
        ))}
      </div>
      {l.empty ? (
        <p className="none-here">
          {l.empty === 'filtered' ? (
            'No record matches this filter.'
          ) : (
            <>
              <b>No decisions yet.</b>
              {l.create ? ' Click New record.' : ''}
            </>
          )}
        </p>
      ) : null}
      {words.length && !seen && !l.empty ? <p className="none-here">No record on this page matches. Press Enter to search every field.</p> : null}
    </div>
  );
}
