/**
 * The top bar over every page (VAN-5017): the breadcrumb from the scope
 * path (the Spaces panel opens from the rail, VAN-5075), up to three page acts, the search field
 * that opens the palette, and "+ New" that opens create. On a narrow screen
 * the breadcrumb keeps only the page's name, with a way back to its parent,
 * and the search field is its icon (VAN-5044 point 6). The hub's pulse stands before the guide's button (VAN-5067 point 4). The frame's notices sit above it: while an admin views as
 * someone, the banner says so (VAN-2019), and a newer release says it is out. The notices and the bar stay at
 * the top of the window together while the page scrolls, and keep `--topbar` at their height, so a part of the
 * page that sticks as it scrolls, or a link to a heading, lands below them.
 */
import { Alert } from '../kit/alert.tsx';
import { Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import type { Crumb, PageAction, PageModel } from '../../../hub/src/web/app-page.ts';
import type { Viewing } from '../../../hub/src/web/view-as-banner.ts';
import { VIEW_AS_EXIT_PATH, VIEW_AS_PATH } from '../../../hub/src/auth/view-as-paths.ts';
import { Icon, isIcon } from '../kit/icon.tsx';
import { CopyButton } from '../kit/controls.tsx';
import type { FrameModel } from '../lib/frame.ts';
import { setActs, setLead, setTail, useBarStep, useBar } from './page-bar.ts';
import { setTopSlot } from './top-slot.ts';

const KEY = /^[A-Z][A-Z0-9]*-[0-9A-Za-z]+$/;
const KIND = /^([A-Z][A-Z0-9]{1,11}) (.+)$/;

/** A step's words: a key draws as a key chip, and a kind's name leads with its prefix as one. */
function StepWords({ label }: { readonly label: string }) {
  const kind = KIND.exec(label);
  if (KEY.test(label)) return <span className="key">{label}</span>;
  if (kind)
    return (
      <>
        <span className="key">{kind[1]}</span> {kind[2]}
      </>
    );
  return <>{label}</>;
}

function Step({ c, last }: { readonly c: Crumb; readonly last: boolean }) {
  if (last)
    return (
      <b aria-current="page">
        <StepWords label={c.label} />
      </b>
    );
  return c.href ? (
    <a href={c.href}>
      <StepWords label={c.label} />
    </a>
  ) : (
    <span>
      <StepWords label={c.label} />
    </span>
  );
}

/** The scope path above the open space: the program or team it sits under, then the space. */
export function scopePath(frame: FrameModel, open: string | undefined): Crumb[] {
  if (!open) return [];
  const w = frame.workspaces.find((x) => x.slug === open);
  if (!w) return [];
  const nav = frame.shell;
  const s = nav.spaces[open];
  const up = nav.scopes.find((x) => x.id === (s?.program ?? s?.scope));
  const parent = up && up.name.toLowerCase() === w.name.toLowerCase() ? nav.scopes.find((x) => x.id === up.parent) : up;
  return [...(parent ? [{ label: parent.name }] : []), { label: w.name, href: `/w/${encodeURIComponent(w.slug)}` }];
}

/** The breadcrumb: the scope path, then the page's own steps without a repeat of the space. */
export function crumbsOf(frame: FrameModel, page: Pick<PageModel, 'title' | 'crumbs'>, open: string | undefined): Crumb[] {
  const own = page.crumbs?.length ? [...page.crumbs] : [{ label: page.title }];
  const path = scopePath(frame, open);
  const space = path[path.length - 1];
  const rest = space && own[0]?.label === space.label ? own.slice(1) : own;
  return rest.length ? [...path, ...rest] : path.length ? path : own;
}

/**
 * The breadcrumb of a page over the app, and where its Close goes: the page
 * the reader came from leads, or the page's own `over` when they came from
 * none. A page in the app itself keeps its breadcrumb and has no Close.
 */
export function overOf(list: readonly Crumb[], over: Crumb | undefined, beneath: Crumb | undefined): { readonly list: readonly Crumb[]; readonly close?: Crumb } {
  if (!over) return { list };
  const back = beneath ?? over;
  return { list: [back, ...list], close: back };
}

function Act({ a, onAct }: { readonly a: PageAction; readonly onAct: (act: string) => void }) {
  const icon = isIcon(a.icon) ? a.icon : 'more';
  if (a.primary) {
    if (a.href)
      return (
        <a className="btn primary sm" href={a.href}>
          <Icon name={icon} size={14} />
          {a.label}
        </a>
      );
    if (a.copy)
      return (
        <CopyButton text={a.copy} label={a.label} className="btn primary sm">
          <Icon name={icon} size={14} />
          {a.label}
        </CopyButton>
      );
    return (
      <button type="button" className="btn primary sm" onClick={() => a.act && onAct(a.act)}>
        <Icon name={icon} size={14} />
        {a.label}
      </button>
    );
  }
  if (a.href)
    return (
      <a className="ib" href={a.href} aria-label={a.label} title={a.label}>
        <Icon name={icon} size={16} />
      </a>
    );
  if (a.copy) return <CopyButton text={a.copy} label={a.label} />;
  return (
    <button type="button" className="ib" aria-label={a.label} title={a.label} {...(a.pressed !== undefined ? { 'aria-pressed': a.pressed } : {})} onClick={() => a.act && onAct(a.act)}>
      <Icon name={icon} size={16} />
    </button>
  );
}

/** Keeps `--topbar` on the page at the pinned block's height while it is drawn. */
function useTopbarHeight() {
  const bar = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = bar.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const root = document.documentElement.style;
    const mark = () => root.setProperty('--topbar', `${el.offsetHeight}px`);
    mark();
    const seen = new ResizeObserver(mark);
    seen.observe(el);
    return () => {
      seen.disconnect();
      root.removeProperty('--topbar');
    };
  }, []);
  return bar;
}

/** The page's name where the bar has no room for the whole path, with a way back to the page it sits under. A name the bar cuts opens whole on a press. */
function PageName({ parent, last }: { readonly parent: Crumb | undefined; readonly last: Crumb | undefined }) {
  const name = useBar('name');
  const [whole, setWhole] = useState(false);
  useBarStep(last?.label);
  useLayoutEffect(() => setWhole(false), [last?.label, name]);
  return (
    <div className={`crumb-ph${whole ? ' whole' : ''}`}>
      {parent?.href ? (
        <a href={parent.href} aria-label={`Back to ${parent.label}`} title={`Back to ${parent.label}`}>
          <Icon name="left" size={16} />
        </a>
      ) : null}
      <span className="tb-lead" ref={setLead} />
      <span
        className="tb-name"
        onClick={(e) => {
          const b = e.currentTarget.querySelector('b');
          setWhole(!whole && b !== null && b.scrollWidth > b.clientWidth);
        }}
      >
        {name ? <b aria-current="page">{name}</b> : last ? <Step c={last} last /> : null}
      </span>
      <span className="tb-tail" ref={setTail} />
    </div>
  );
}

export function TopBar({ notices, list, close, actions, comments, pulse, guide, creates, settings, onPalette, onCreate, onAct }: { readonly notices?: ReactNode; readonly list: readonly Crumb[]; readonly close?: Crumb | undefined; readonly actions: readonly PageAction[]; readonly comments?: ReactNode; readonly pulse?: ReactNode; readonly guide?: ReactNode; readonly creates: boolean; readonly settings: boolean; readonly onPalette: () => void; readonly onCreate: () => void; readonly onAct: (act: string) => void }) {
  // A page's own primary act takes New's place: what this page makes.
  const own = actions.find((a) => a.primary);
  const rest = actions.filter((a) => a !== own);
  const parent = list.length > 1 ? list[list.length - 2] : undefined;
  const last = list[list.length - 1];
  const bar = useTopbarHeight();
  return (
    <div className="top-pin" ref={bar}>
      {notices}
      <header className="topbar">
        <nav className="crumb" aria-label="Breadcrumb">
          {list.map((c, i) => (
            <Fragment key={i}>
              {i ? <Icon name="right" size={12} /> : null}
              <Step c={c} last={i === list.length - 1} />
            </Fragment>
          ))}
        </nav>
        <PageName parent={parent} last={last} />
        <div className="tb-page" ref={setTopSlot} />
        <span className="sp" />
        {comments}
        {rest.length ? (
          <div className="acts">
            {rest.slice(0, 3).map((a, i) => (
              <Act key={i} a={a} onAct={onAct} />
            ))}
          </div>
        ) : null}
        <span className="tb-acts" ref={setActs} />
        {pulse}
        {guide}
        <button type="button" className="kbtn" aria-haspopup="dialog" aria-label="Search, filter, or ask" onClick={onPalette}>
          <Icon name="search" size={14} />
          <span className="sp">Search, filter, or ask</span>
          <kbd>⌘K</kbd>
        </button>
        {own ? (
          <Act a={own} onAct={onAct} />
        ) : creates && !settings ? (
          <button type="button" className="btn newbtn" aria-label="New, C" onClick={onCreate}>
            <Icon name="plus" size={14} />
            <span>New</span>
            <kbd>C</kbd>
          </button>
        ) : null}
        {close?.href ? (
          <a className="ib close" href={close.href} aria-label={`Close ${last?.label ?? 'this page'}, back to ${close.label}`} title={`Back to ${close.label}`}>
            <Icon name="close" size={16} />
          </a>
        ) : null}
      </header>
    </div>
  );
}

/** The banner while an admin views the hub as someone else: who, that it only reads, a switcher, and Exit. Both forms post as the admin, and the hub draws the page again. */
export function ViewingBanner({ v }: { readonly v: Viewing }) {
  return (
    <Alert
      tone="warn"
      icon="user"
      closable={false}
      label="Viewing as someone else"
      className="view-as"
      more={
        <form className="va-switch" method="post" action={VIEW_AS_PATH} data-full>
          <label htmlFor="va-person">Someone else to view as</label>
          <select className="field" id="va-person" name="person" defaultValue={v.id}>
            {v.people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
                {p.email && p.email !== p.name ? ` (${p.email})` : ''}
              </option>
            ))}
          </select>
          <button className="btn sm">Switch</button>
        </form>
      }
      act={
        <form method="post" action={VIEW_AS_EXIT_PATH} data-full>
          <button className="btn sm primary">Exit</button>
        </form>
      }
    >
      {`Viewing as ${v.name}${v.email ? ` (${v.email})` : ''}. Read-only: nothing changes while you look.`}
    </Alert>
  );
}
