/**
 * The Preferences nav beside every preferences page (VAN-5017, VAN-5075
 * point 5): Your Sprout first, where the hub runs one (VAN-5096), Your account and the spaces the reader owns, with the open
 * page's own sections under its line. An admin page carries Admin's nav in
 * its place (VAN-5075 point 6): every admin page in one flat list, with what
 * waits on each. Where there is no room beside the page, it is one list to
 * pick a page from.
 */
import { AboutPop } from './controls.tsx';
import { createPortal } from 'react-dom';
import { createContext, Fragment, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Refused, send } from '../lib/api.ts';
import { navigate, useHere } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { useActs } from '../lib/acts.tsx';
import { ACCOUNT_LINKS, adminMenu, type AdminLine, CONTROL_ROOM, countAt, pagesOf, sameOn, spaceSettingsHref, type SettingsNavModel, type SettingsOn, tabsAt, YOUR_SPROUT } from '../../../hub/src/web/settings-model.ts';
import { useFrame } from '../lib/frame.ts';
import { SproutFace } from '../frame/sprout-face.tsx';
import { Icon } from './icon.tsx';
import { useBar, usePhone } from '../frame/page-bar.ts';
import { SpaceTile } from './marks.tsx';
import { GuideMark, type GuideAt } from '../frame/guide-dock.tsx';

function Line({ href, lead, label, on, tail }: { readonly href: string; readonly lead: ReactNode; readonly label: string; readonly on: boolean; readonly tail?: ReactNode }) {
  return (
    <a className="st-nv" href={href} {...(on ? { 'aria-current': 'page' as const } : {})}>
      {lead}
      <span className="t">{label}</span>
      {tail}
    </a>
  );
}

function Sections({ nav }: { readonly nav: SettingsNavModel }) {
  return nav.sections.length ? (
    <div className="st-tree">
      {nav.sections.map((s) => (
        <a key={s.id} className="st-nv sub" href={s.href ?? `#${s.id}`} {...(s.on ? { 'aria-current': 'page' as const } : {})}>
          <span className="t">{s.label}</span>
        </a>
      ))}
    </div>
  ) : null;
}

/** What makes a page's name in a phone's top bar a picker: how many it holds, a chevron, and the list itself, which lies over the name. */
export const BarPick = ({ count, children }: { readonly count?: string; readonly children: ReactNode }) => (
  <span className="tb-pick">
    {count ? <span className="tally">{count}</span> : null}
    <Icon name="chevron" size={14} />
    {children}
  </span>
);

/** Every line of Admin's menu in one list, in place of it where there is no room beside the page. */
function AdminPick({ nav }: { readonly nav: SettingsNavModel }) {
  // A line of several pages lists each: Quality, then Quality: Failures.
  const option = (l: AdminLine): ReactNode =>
    pagesOf(l).map((t, i) => (
      <option key={t.href} value={t.href}>
        {t.label === l.label ? l.label : `${l.label}: ${t.label}`}
        {i === 0 && countAt(l, nav.counts) ? ` (${countAt(l, nav.counts)!.n})` : ''}
      </option>
    ));
  const open = tabsAt(useHere())?.find((t) => t.on)?.href ?? nav.at;
  const tail = useBar('tail');
  const phone = usePhone();
  const at = [CONTROL_ROOM, ...adminMenu(nav.leads).flatMap((g) => g.lines)].find((l) => l.href === nav.at);
  const count = at && countAt(at, nav.counts)?.n;
  const pick = (
    <select className="field" aria-label="Admin page" value={open ?? ''} onChange={(e) => navigate(e.target.value)}>
        {nav.at ? null : (
          <option value="" disabled hidden>
            Pick a page
          </option>
        )}
        {option(CONTROL_ROOM)}
        {adminMenu(nav.leads).map((g) => (
          <optgroup key={g.title} label={g.title}>
            {g.lines.map(option)}
          </optgroup>
        ))}
    </select>
  );
  // On a phone the page's name in the top bar is the picker.
  if (phone) return tail ? createPortal(<BarPick {...(count ? { count: String(count) } : {})}>{pick}</BarPick>, tail) : null;
  return <div className="st-pagepick">{pick}</div>;
}

/** How far the reader had scrolled Admin's menu, so it stands still as they go from page to page. */
let menuTop = 0;

/** Admin's menu, beside every admin page: the Control room, then every other page, none folded (VAN-5075 point 6). */
function AdminNav({ nav }: { readonly nav: SettingsNavModel }) {
  const box = useRef<HTMLElement>(null);
  // On a short screen the open page's line is brought into view, and nothing else moves.
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    el.scrollTop = menuTop;
    const on = el.querySelector('[aria-current=page]')?.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (on && on.bottom > r.bottom) el.scrollTop += on.bottom - r.bottom + 8;
    else if (on && on.top < r.top) el.scrollTop -= r.top - on.top + 8;
  }, [nav.at]);
  const line = (l: AdminLine): ReactNode => {
    const count = countAt(l, nav.counts);
    return (
      <Line
        key={l.href}
        href={l.href}
        lead={<Icon name={l.icon} size={14} />}
        label={l.label}
        on={nav.at === l.href}
        {...(count
          ? {
              tail: (
                <b className="st-ct" title={count.says}>
                  {count.n}
                </b>
              ),
            }
          : {})}
      />
    );
  };
  return (
    <nav ref={box} className="st-nav" aria-label="Admin" onScroll={(e) => (menuTop = e.currentTarget.scrollTop)}>
      {line(CONTROL_ROOM)}
      {adminMenu(nav.leads).map((g) => (
        <Fragment key={g.title}>
          <div className="st-sg">{g.title}</div>
          {g.lines.map(line)}
        </Fragment>
      ))}
    </nav>
  );
}

export function SettingsNav({ nav }: { readonly nav: SettingsNavModel }) {
  const here = (x: SettingsOn): boolean => sameOn(x, nav.on);
  const open = 'space' in nav.on ? nav.on.space : undefined;
  const sprout = useFrame().sprout.configured;
  if ('admin' in nav.on)
    return (
      <>
        <AdminPick nav={nav} />
        <AdminNav nav={nav} />
      </>
    );
  return (
    <nav className="st-nav" aria-label="Preferences">
      <div className="st-title">
        <Icon name="sliders" size={16} />
        Preferences
      </div>
      {sprout ? (
        <>
          <Line
            href={YOUR_SPROUT.href}
            lead={
              <span className="ys-leaf">
                <SproutFace state="resting" size={16} />
              </span>
            }
            label={YOUR_SPROUT.label}
            on={here({ account: 'sprout' })}
          />
          {here({ account: 'sprout' }) ? <Sections nav={nav} /> : null}
        </>
      ) : null}
      <div className="st-sg">Your account</div>
      {ACCOUNT_LINKS.map(([page, label, icon, href]) => (
        <Fragment key={page}>
          <Line href={href} lead={<Icon name={icon} size={14} />} label={label} on={here({ account: page })} />
          {here({ account: page }) ? <Sections nav={nav} /> : null}
        </Fragment>
      ))}
      {nav.spaces.length ? (
        <>
          <div className="st-sg">Spaces you own</div>
          {nav.spaces.map((w) => (
            <Fragment key={w.slug}>
              <Line href={spaceSettingsHref(w.slug)} lead={<SpaceTile slug={w.slug} name={w.name} />} label={w.name} on={open === w.slug} />
              {open === w.slug ? <Sections nav={nav} /> : null}
            </Fragment>
          ))}
          {nav.more > 0 ? <Line href="/settings#spaces" lead={<Icon name="more" size={14} />} label={`${nav.more} more ${nav.more === 1 ? 'space' : 'spaces'}`} on={false} /> : null}
        </>
      ) : null}
    </nav>
  );
}

/** Whether the reader only reads the page they are on. */
export const ReadsOnly = createContext(false);

/**
 * A settings or admin page: the nav, then the page's body beside it. For a
 * reader who changes nothing here, every button and field is off; a page
 * that `asks` reads `ReadsOnly` itself, since some of its fields only find.
 */
export function SettingsShell({ nav, asks = false, children }: { readonly nav: SettingsNavModel; readonly asks?: boolean; readonly children: ReactNode }) {
  const menu = 'account' in nav.on && nav.on.account === 'menu';
  const admin = 'admin' in nav.on;
  // The Control room is the one page of Admin's own work, so it takes all the width beside the menu (VAN-5048).
  const whole = sameOn({ admin: 'control' }, nav.on);
  return (
    <div className={`sett${menu ? ' st-menu-page' : ''}${admin ? ' adm-menu' : ''}${whole ? ' adm-wide' : ''}`}>
      <SettingsNav nav={nav} />
      <div className={`st-body${nav.wide ? ' wide' : ''}`}>
        {nav.reads ? (
          <>
            <Note>{nav.reads}</Note>
            {/* A disabled fieldset turns off every button and field inside it; links still open. */}
            {asks ? (
              <ReadsOnly.Provider value>{children}</ReadsOnly.Provider>
            ) : (
              <fieldset className="st-reads" disabled>
                {children}
              </fieldset>
            )}
          </>
        ) : (
          children
        )}
      </div>
    </div>
  );
}

/** A section of a settings page: its anchor, its heading, and what it says first. */
export function Sec({ id, title, guide, about, lead, count, act, className, children }: { readonly id: string; readonly title: string; readonly guide?: GuideAt; /** What explains the section, behind an i on its heading. */ readonly about?: ReactNode; readonly lead?: ReactNode; readonly count?: number | string; readonly act?: ReactNode; readonly className?: string; readonly children: ReactNode }) {
  return (
    <section className={`st-sec${className ? ` ${className}` : ''}`} id={id} aria-labelledby={`h-${id}`}>
      <div className="st-h">
        <h2 id={`h-${id}`}>{title}</h2>
        {guide ? <GuideMark at={guide} /> : null}
        {about ? <AboutPop>{about}</AboutPop> : null}
        {count !== undefined && count !== '' ? <span className="n">{count}</span> : null}
        {act ? (
          <>
            <span className="sp" />
            {act}
          </>
        ) : null}
        {lead ? <p>{lead}</p> : null}
      </div>
      {children}
    </section>
  );
}

/** One row of a settings section: its label, with a mark and a line under it, and its control. */
export function Row({ label, small, mark, children }: { readonly label: ReactNode; readonly small?: ReactNode; readonly mark?: ReactNode; readonly children?: ReactNode }) {
  return (
    <div className="st-row">
      <div className="st-lab">
        <b>
          {label}
          {mark}
        </b>
        {small ? <small>{small}</small> : null}
      </div>
      <div className="st-ctl">{children}</div>
    </div>
  );
}

/**
 * Takes something away through the API: the first click asks (the button
 * turns red and says "it"), the second deletes, and the page reads again.
 */
export function Revoke({ label, url }: { readonly label: string; readonly url: string }) {
  const [sure, setSure] = useState(false);
  const w = useWrite();
  const { say } = useActs();
  return (
    <button
      type="button"
      className={`btn sm${sure ? ' danger' : ''}`}
      disabled={w.busy}
      onClick={() => {
        if (!sure) return setSure(true);
        void w.run('DELETE', url, undefined).then((ok) => say(ok ? 'Done.' : 'That did not work.'));
      }}
    >
      {sure ? `${label} it` : label}
    </button>
  );
}

export const Note = ({ children }: { readonly children: ReactNode }) => <p className="st-note st-pad">{children}</p>;

/** What a settings call does once the hub takes it: read the page again (the default), say a word, or open another page. */
export type Then = { readonly say: string } | { readonly go: string };

/**
 * One settings call through the hub's API, after the reader says yes to
 * `confirm` when it has one. A refusal shows in the toast in the hub's
 * own words; `busy` holds while it runs.
 */
/**
 * A refusal the reader may override: the hub's words to confirm, and the
 * body that sends the call again with their yes.
 */
export type Again = (refused: Refused, body: unknown) => { readonly body: unknown } | undefined;

interface CallOptions {
  readonly confirm?: string;
  readonly then?: Then;
  readonly again?: Again;
}

export function useCall(): { readonly busy: boolean; readonly call: (method: string, url: string, body?: unknown, o?: CallOptions) => Promise<boolean> } {
  const { say, refresh } = useActs();
  const [busy, setBusy] = useState(false);
  const call = async (method: string, url: string, body?: unknown, o: CallOptions = {}): Promise<boolean> => {
    if (o.confirm && !window.confirm(o.confirm)) return false;
    setBusy(true);
    try {
      try {
        await send(method, url, body);
      } catch (e) {
        const retry = e instanceof Refused && o.again ? o.again(e, body) : undefined;
        if (!retry) throw e;
        if (!window.confirm((e as Refused).message)) return false;
        await send(method, url, retry.body);
      }
      const t = o.then;
      if (t && 'say' in t) say(t.say);
      else if (t) navigate(t.go);
      else await refresh();
      return true;
    } catch (e) {
      say(e instanceof Error && e.message ? e.message : 'The hub did not answer. Try again.');
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, call };
}

/** A button that makes one settings call. */
export function CallButton({ label, method, url, body, confirm, then, primary, disabled, pressed }: { readonly label: string; readonly method: string; readonly url: string; readonly body?: unknown; readonly confirm?: string; readonly then?: Then; readonly primary?: boolean; readonly disabled?: boolean; readonly pressed?: boolean }) {
  const { busy, call } = useCall();
  return (
    <button className={`btn sm${primary ? ' primary' : ''}`} type="button" disabled={busy || disabled === true} {...(pressed !== undefined ? { 'aria-pressed': pressed } : {})} onClick={() => void call(method, url, body, { ...(confirm ? { confirm } : {}), ...(then ? { then } : {}) })}>
      {label}
    </button>
  );
}

/**
 * A settings form: its fields as the reader left them, turned into the
 * call's body by `body`, sent when it submits. Its fields start from the
 * page's values, so a fresh read after the call shows what the hub kept.
 */
export function CallForm({ method, url, body, confirm, again, button, className, children }: { readonly method: string; readonly url: string; readonly body: (f: FormData) => unknown; readonly confirm?: string; readonly again?: Again; readonly button: string; readonly className?: string; readonly children: ReactNode }) {
  const { busy, call } = useCall();
  return (
    <form
      className={className ?? 'st-ctl'}
      onSubmit={(e) => {
        e.preventDefault();
        void call(method, url, body(new FormData(e.currentTarget)), { ...(confirm ? { confirm } : {}), ...(again ? { again } : {}) });
      }}
    >
      {children}
      <button className="btn" type="submit" disabled={busy}>
        {button}
      </button>
    </form>
  );
}
