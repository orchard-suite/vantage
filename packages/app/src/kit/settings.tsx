/**
 * The Preferences nav beside every preferences page (VAN-5017, VAN-5075
 * point 5): Your Sprout first, where the hub runs one (VAN-5096), Your account and the spaces the reader owns, with the open
 * page's own sections under its line. An admin page carries Admin's nav in
 * its place (VAN-5075 point 6): the Control room, Sprout with its own pages
 * under it (VAN-5048), then every other room in its group. Where there is no
 * room beside the page, Admin's nav is one list to pick a page from.
 */
import { createContext, Fragment, useState, type ReactNode } from 'react';
import { Refused, send } from '../lib/api.ts';
import { navigate } from '../lib/router.ts';
import { useWrite } from '../lib/write.ts';
import { useActs } from '../lib/acts.tsx';
import { ACCOUNT_LINKS, ADMIN_GROUPS, ADMIN_LINKS, CONTROL_ROOM, sameOn, spaceSettingsHref, type SettingsNavModel, type SettingsOn, YOUR_SPROUT } from '../../../hub/src/web/settings-model.ts';
import { SPROUT_NAV, SPROUT_ROOM, sproutHref, type SproutPage } from '../../../hub/src/web/sprout-paths.ts';
import { SPROUT_NAME } from '../../../hub/src/sprout/contract.ts';
import { useFrame } from '../lib/frame.ts';
import { SproutFace } from '../frame/sprout-face.tsx';
import { Icon } from './icon.tsx';
import { SpaceTile } from './marks.tsx';
import { GuideMark, type GuideAt } from '../frame/guide-dock.tsx';

function Line({ href, lead, label, on }: { readonly href: string; readonly lead: ReactNode; readonly label: string; readonly on: boolean }) {
  return (
    <a className="st-nv" href={href} {...(on ? { 'aria-current': 'page' as const } : {})}>
      {lead}
      <span className="t">{label}</span>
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

const ROOM = new Map(ADMIN_LINKS.map(([page, label, icon, href]) => [page, { label, icon, href }]));

/** Sprout's own lines in Admin's nav, open on every admin page: its first page, then the rest in their groups. */
function SproutLines({ on, failures }: { readonly on: SproutPage | 'home' | undefined; readonly failures: number }) {
  return (
    <>
      <Line
        href={SPROUT_ROOM}
        lead={
          <span className="ys-leaf">
            <SproutFace state="resting" size={16} />
          </span>
        }
        label={SPROUT_NAME}
        on={on === 'home'}
      />
      {SPROUT_NAV.map(([group, pages]) => (
        <div key={group} className="st-sprout" role="group" aria-label={`${SPROUT_NAME}: ${group}`}>
          <div className="st-ssg" aria-hidden="true">
            {group}
          </div>
          {pages.map(([page, label]) => (
            <a key={page} className="st-nv sub" href={sproutHref(page)} {...(on === page ? { 'aria-current': 'page' as const } : {})}>
              <span className="t">{label}</span>
              {page === 'failures' && failures ? (
                <span className="st-cnt" title={`${failures} open ${failures === 1 ? 'problem' : 'problems'}`}>
                  {failures}
                </span>
              ) : null}
            </a>
          ))}
        </div>
      ))}
    </>
  );
}

/** Every admin page in one list, in place of the nav where there is no room beside the page. */
function AdminPick({ nav }: { readonly nav: SettingsNavModel }) {
  const on = nav.sprout?.on;
  const at = on ? sproutHref(on === 'home' ? undefined : on) : 'admin' in nav.on && nav.on.admin !== 'control' ? (ROOM.get(nav.on.admin)?.href ?? CONTROL_ROOM.href) : CONTROL_ROOM.href;
  return (
    <div className="st-pagepick">
      <select className="field" aria-label="Admin page" value={at} onChange={(e) => navigate(e.target.value)}>
        <option value={CONTROL_ROOM.href}>{CONTROL_ROOM.label}</option>
        <option value={SPROUT_ROOM}>{SPROUT_NAME}</option>
        {SPROUT_NAV.map(([group, pages]) => (
          <optgroup key={group} label={`${SPROUT_NAME}: ${group}`}>
            {pages.map(([page, label]) => (
              <option key={page} value={sproutHref(page)}>
                {label}
              </option>
            ))}
          </optgroup>
        ))}
        {ADMIN_GROUPS.map(([group, pages]) => (
          <optgroup key={group} label={group}>
            {pages.map((page) => (
              <option key={page} value={ROOM.get(page)!.href}>
                {ROOM.get(page)!.label}
              </option>
            ))}
          </optgroup>
        ))}
      </select>
    </div>
  );
}

/** Admin's nav, beside every admin page: the Control room, Sprout and its pages, then every other room in its group. */
function AdminNav({ nav }: { readonly nav: SettingsNavModel }) {
  return (
    <nav className="st-nav" aria-label="Admin">
      <div className="st-title">
        <Icon name="shield" size={16} />
        Admin
      </div>
      <Line href={CONTROL_ROOM.href} lead={<Icon name={CONTROL_ROOM.icon} size={14} />} label={CONTROL_ROOM.label} on={sameOn({ admin: 'control' }, nav.on)} />
      <SproutLines on={nav.sprout?.on} failures={nav.sprout?.failures ?? 0} />
      {ADMIN_GROUPS.map(([group, pages]) => (
        <Fragment key={group}>
          <div className="st-sg">{group}</div>
          {pages.map((page) => {
            const room = ROOM.get(page)!;
            const on = sameOn({ admin: page }, nav.on);
            return (
              <Fragment key={page}>
                <Line href={room.href} lead={<Icon name={room.icon} size={14} />} label={room.label} on={on} />
                {on ? <Sections nav={nav} /> : null}
              </Fragment>
            );
          })}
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
  // The Control room is the one page of Admin's own work, so it takes the whole width (VAN-5048).
  const alone = sameOn({ admin: 'control' }, nav.on);
  return (
    <div className={`sett${menu ? ' st-menu-page' : ''}${alone ? ' alone' : ''}`}>
      {alone ? null : <SettingsNav nav={nav} />}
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
export function Sec({ id, title, guide, lead, count, act, className, children }: { readonly id: string; readonly title: string; readonly guide?: GuideAt; readonly lead?: ReactNode; readonly count?: number | string; readonly act?: ReactNode; readonly className?: string; readonly children: ReactNode }) {
  return (
    <section className={`st-sec${className ? ` ${className}` : ''}`} id={id} aria-labelledby={`h-${id}`}>
      <div className="st-h">
        <h2 id={`h-${id}`}>{title}</h2>
        {guide ? <GuideMark at={guide} /> : null}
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
