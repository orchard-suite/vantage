/**
 * The parts the admin console's pages share: a button that sends one
 * admin API call after the reader says yes to its question, pills, a
 * section, the disk bar and its key, the treemap that draws workspaces and
 * diagrams by what they hold, the ranked lists of workspaces and people,
 * and the connectors and publications that flow in and out. The hub's
 * models carry every number and word; these only draw them.
 */
import { AboutPop } from './controls.tsx';
import { adminPersonHref } from '../../../hub/src/web/admin-pane/paths.ts';
import { useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import type { DiskBar as DiskBarModel, DiskKey as DiskKeyModel, DiskWhole as DiskWholeModel, MapTile, PersonRow, Pill as PillModel, WsRow } from '../../../hub/src/web/admin-view.ts';
import type { AdminCall, FlowLine, FlowsModel } from '../../../hub/src/web/admin-flows.ts';
import { squarify } from '../../../hub/src/web/treemap.ts';
import { VIEW_AS_PATH } from '../../../hub/src/auth/view-as-paths.ts';
import { familyFor } from '../../../render/src/kit.ts';
import { send } from '../lib/api.ts';
import { useActs } from '../lib/acts.tsx';
import { initials } from '../lib/people.ts';
import { PersonFace, PersonName } from './marks.tsx';

/** A settings table's column tracks. */
export const cols = (tracks: string): CSSProperties => ({ '--cols': tracks }) as CSSProperties;

/** Sends one admin API call, after the reader says yes to `confirm` when it has one, then reads the page again; a refusal shows in the toast. */
export function AdminAct({ label, method, url, body, tone, confirm }: AdminCall) {
  const { say, refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const go = (): void => {
    if (confirm && !window.confirm(confirm)) return;
    setBusy(true);
    send(method, url, body)
      .then(refresh)
      .catch((e: unknown) => say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.'))
      .finally(() => setBusy(false));
  };
  return (
    <button className={`btn sm${tone ? ` ${tone}` : ''}`} type="button" disabled={busy} onClick={go}>
      {label}
    </button>
  );
}

export const Pill = ({ p }: { readonly p: PillModel }) => (
  <span className={`pill${p.tone ? ` ${p.tone}` : ''}`} {...(p.title ? { title: p.title } : {})}>
    {p.text}
  </span>
);

export const Pills = ({ list }: { readonly list: readonly PillModel[] }) => (
  <>
    {list.map((p, i) => (
      <Pill key={i} p={p} />
    ))}
  </>
);

/** A person named inline: the name they go by, which leads to them. */
export function Named({ who }: { readonly who: string }) {
  return <PersonName who={who} />;
}

/** Starts looking at the whole hub as this person sees it, read-only; the hub draws the page again. */
export const ViewAs = ({ id, name }: { readonly id: string; readonly name: string }) => (
  <form className="va-start" method="post" action={VIEW_AS_PATH} data-full>
    <input type="hidden" name="person" value={id} />
    <button className="btn sm" title={`See the whole hub as ${name} sees it, read-only, to check what their access shows them`}>
      View as
    </button>
  </form>
);

/** A section of an admin page: its heading with a count, a note under it, and its body. */
export function AdmSec({ id, title, count, about, note, extra, children }: { readonly id?: string; readonly title: string; readonly count?: number | string; /** What explains the section, behind an i on its heading. */ readonly about?: ReactNode; readonly note?: ReactNode; readonly extra?: ReactNode; readonly children: ReactNode }) {
  return (
    <section className="adm-sec" {...(id ? { 'aria-labelledby': id } : {})}>
      <h2 className="sec" {...(id ? { id } : {})}>
        {title} {count !== undefined ? <span className="tally">{count}</span> : null}
        {about ? <AboutPop>{about}</AboutPop> : null}
        {extra}
      </h2>
      {note ? <p className="sec-note">{note}</p> : null}
      {children}
    </section>
  );
}

/** A table of plain rows, or its empty line. */
export function GovTable({ head, rows, none }: { readonly head: readonly ReactNode[]; readonly rows: readonly (readonly ReactNode[])[]; readonly none: ReactNode }) {
  if (!rows.length) return <p className="none-line">{none}</p>;
  return (
    <div className="gov-scroll">
      <table className="gov-table">
        <thead>
          <tr>
            {head.map((h, i) => (
              <th key={i}>{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i}>
              {r.map((c, j) => (
                <td key={j}>{c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A bar of bytes by kind. */
export function DiskBar({ bar }: { readonly bar: DiskBarModel }) {
  return (
    <span className="disk" {...(bar.label ? { role: 'img', 'aria-label': bar.label } : { 'aria-hidden': true })}>
      {bar.parts.map((p) => (
        <i key={p.part} className={`dk-${p.part}`} style={{ width: `${p.pct}%` }} />
      ))}
    </span>
  );
}

export function DiskKey({ list }: { readonly list: DiskKeyModel }) {
  if (!list.length) return <p className="disk-key">Nothing on disk yet.</p>;
  return (
    <p className="disk-key">
      {list.map((k) => (
        <span key={k.part}>
          <i className={`dk-${k.part}`} />
          {k.label} <b>{k.bytes}</b>
        </span>
      ))}
    </p>
  );
}

export const DiskWhole = ({ d }: { readonly d: DiskWholeModel }) => (
  <div className="adm-disk">
    <DiskBar bar={d.bar} />
    <DiskKey list={d.key} />
  </div>
);

/** Hides a tile's lines from the bottom up while they do not fit, so a small tile shows only its color and says its name on hover. */
function fit(map: HTMLElement): void {
  for (const t of map.querySelectorAll<HTMLElement>('.a-tile')) {
    const kids = [...t.children] as HTMLElement[];
    for (const k of kids) k.hidden = false;
    const over = (): boolean => t.scrollHeight > t.clientHeight + 1 || t.scrollWidth > t.clientWidth + 1;
    for (let i = kids.length - 1; i >= 0 && over(); i--) kids[i]!.hidden = true;
    t.classList.toggle('a-bare', kids.every((k) => k.hidden));
  }
}

function MapFrame({ tiles, label, w, h, cls, least }: { readonly tiles: readonly MapTile[]; readonly label: string; readonly w: number; readonly h: number; readonly cls: string; readonly least: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    fit(el);
    let t: ReturnType<typeof setTimeout> | undefined;
    const again = (): void => {
      clearTimeout(t);
      t = setTimeout(() => fit(el), 80);
    };
    addEventListener('resize', again);
    return () => {
      clearTimeout(t);
      removeEventListener('resize', again);
    };
  }, [tiles]);
  const sum = tiles.reduce((s, t) => s + t.bytes, 0);
  const cells = squarify(
    tiles.filter((t) => t.bytes >= sum * least),
    (t) => t.bytes,
    w,
    h,
  );
  return (
    <div ref={ref} className={`a-map ${cls}`} role="img" aria-label={label} style={{ aspectRatio: `${w}/${h}` }}>
      {cells.map(({ item: t, x, y, w: tw, h: th }) => (
        <a key={t.href} className={`a-tile ${t.tone}`} href={t.href} title={t.title} style={{ left: `${x.toFixed(3)}%`, top: `${y.toFixed(3)}%`, width: `${tw.toFixed(3)}%`, height: `${th.toFixed(3)}%` }}>
          <b className="t-name">{t.name}</b>
          {t.lines.map(([num, text], i) => (
            <span key={i} className="t-line">
              {num ? <span className="a-num">{num}</span> : null}
              {text}
            </span>
          ))}
          {t.tags?.length ? (
            <span className="t-tags">
              <Pills list={t.tags} />
            </span>
          ) : null}
        </a>
      ))}
    </div>
  );
}

/**
 * A treemap of tiles sized by bytes. A phone gets its own layout in a
 * taller frame, so tiles keep their proportions, and leaves out what is
 * too small to name there. Every tile is also a row in a list beside the
 * map, so none is reached only here.
 */
export const Treemap = ({ tiles, label, h = 7 }: { readonly tiles: readonly MapTile[]; readonly label: string; readonly h?: number }) => (
  <>
    <MapFrame tiles={tiles} label={label} w={16} h={h} cls="map-wide" least={0} />
    <MapFrame tiles={tiles} label={label} w={4} h={5} cls="map-tall" least={0.05} />
  </>
);

/** Workspaces ranked by bytes, each a link to its admin page. */
export function WsList({ rows }: { readonly rows: readonly WsRow[] }) {
  if (!rows.length) return <p className="none-line">None.</p>;
  return (
    <div className="a-table">
      <div className="a-head ws-cols" aria-hidden="true">
        <span>Space</span>
        <span>Disk</span>
        <span>Diagrams</span>
        <span>Views</span>
        <span>People</span>
        <span>Changed</span>
      </div>
      <ul className="a-rows">
        {rows.map((w) => (
          <li key={w.slug}>
            <a className="a-row ws-cols" href={`/admin/w/${encodeURIComponent(w.slug)}`}>
              <span className="l-name">
                <b>
                  <i className={`a-dot tone-${w.tone}`} aria-hidden="true" />
                  {w.name}
                </b>
                <span className="l-sub">{w.sub}</span>
                <span className="l-marks">
                  <Pills list={w.marks} />
                </span>
              </span>
              <span className="l-disk">
                <DiskBar bar={w.disk} />
                <span className="a-num">{w.bytes}</span>
              </span>
              <span className="a-num" data-k="diagrams">
                {w.diagrams}
              </span>
              <span className="a-num" data-k="views">
                {w.views}
              </span>
              <span className="a-num" data-k="people">
                {w.people}
              </span>
              <span className="l-when" data-k="changed">
                {w.changed}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** People ranked by what they own on disk. */
export function PeopleList({ rows }: { readonly rows: readonly PersonRow[] }) {
  if (!rows.length) return <p className="none-line">Nobody has signed in yet.</p>;
  return (
    <div className="a-table">
      <div className="a-head p-cols" aria-hidden="true">
        <span>Person</span>
        <span>Owns on disk</span>
        <span>Owns</span>
        <span>Diagrams</span>
        <span>Made</span>
        <span>Also opens</span>
      </div>
      <ul className="a-rows">
        {rows.map((p) => (
          <li key={p.id}>
            <a className="a-row p-cols" href={adminPersonHref(p.id)}>
              <span className="l-name l-person">
                <PersonFace who={p.who} />
                <span>
                  <b>{p.name}</b>
                  <span className="l-sub">{p.email}</span>
                  <span className="l-marks">
                    <Pills list={p.pills} />
                  </span>
                </span>
              </span>
              <span className="l-disk">
                <DiskBar bar={p.disk} />
                <span className="a-num">{p.bytes}</span>
              </span>
              <span className="a-num" data-k="owns">
                {p.owns}
              </span>
              <span className="a-num" data-k="diagrams">
                {p.diagrams}
              </span>
              <span className="a-num" data-k="made">
                {p.made}
              </span>
              <span className="a-num" data-k="also opens">
                {p.alsoOpens}
              </span>
            </a>
          </li>
        ))}
      </ul>
    </div>
  );
}

export function Flow({ f }: { readonly f: FlowLine }) {
  return (
    <li className="flow">
      <span className={`src-badge fam-${familyFor(f.system)}`} aria-hidden="true">
        {initials(f.system).slice(0, 3)}
      </span>
      <div className="flow-what">
        <b>{f.name}</b>
        <span>
          <code>{f.what}</code>
          {f.where ? (
            <>
              {' '}
              {f.where.word}{' '}
              <a className="link" href={f.where.href}>
                {f.where.name}
              </a>
            </>
          ) : null}
        </span>
        {f.lines.map((l, i) => (
          <span key={i}>{l}</span>
        ))}
        <span>
          {f.last.failed ? <b className="bad-ink">{f.last.text}</b> : f.last.text}. {f.tail}
        </span>
        {f.settings.length ? (
          <details className="flow-set">
            <summary>Settings</summary>
            <dl>
              {f.settings.map(([k, v]) => (
                <div key={k}>
                  <dt>{k}</dt>
                  <dd>
                    <code>{v}</code>
                  </dd>
                </div>
              ))}
            </dl>
          </details>
        ) : null}
      </div>
      <div className="flow-side">
        <Pill p={f.pill} />
        <div className="flow-acts">{f.acts === 'off' ? <span className="pill bad">Space disabled</span> : f.acts.map((a) => <AdminAct key={a.label} {...a} />)}</div>
      </div>
    </li>
  );
}

function FlowSide({ id, title, side }: { readonly id: string; readonly title: string; readonly side: FlowsModel['in'] }) {
  return (
    <section aria-labelledby={id}>
      <h2 className="sec" id={id}>
        {title} <span className="tally">{side.lines.length}</span>
        {side.waiting ? (
          <>
            {' '}
            <span className="pill warn">{side.waiting} waiting</span>
          </>
        ) : null}
      </h2>
      <p className="sec-note">{side.note}</p>
      {side.lines.length ? (
        <ul className="flows">
          {side.lines.map((f) => (
            <Flow key={f.id} f={f} />
          ))}
        </ul>
      ) : (
        <p className="none-line">{side.none}</p>
      )}
    </section>
  );
}

/** Connectors in and publications out, side by side. */
export const Flows = ({ m }: { readonly m: FlowsModel }) => (
  <div className="flow-cols">
    <FlowSide id="f-in" title="Coming in" side={m.in} />
    <FlowSide id="f-out" title="Going out" side={m.out} />
  </div>
);
