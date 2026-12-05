/**
 * The Settings nav beside every settings and admin page (VAN-5017): Back to
 * the Desk, Your account, the spaces the reader owns, and Admin for an
 * admin, with the open page's own sections under its line.
 */
import { Fragment, type ReactNode } from 'react';
import { ACCOUNT_LINKS, ADMIN_LINKS, sameOn, spaceSettingsHref, type SettingsNavModel, type SettingsOn } from '../../../hub/src/web/settings-model.ts';
import { Icon } from './icon.tsx';
import { SpaceTile } from './marks.tsx';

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
        <a key={s.id} className="st-nv sub" href={`#${s.id}`}>
          <span className="t">{s.label}</span>
        </a>
      ))}
    </div>
  ) : null;
}

export function SettingsNav({ nav }: { readonly nav: SettingsNavModel }) {
  const here = (x: SettingsOn): boolean => sameOn(x, nav.on);
  const open = 'space' in nav.on ? nav.on.space : undefined;
  return (
    <nav className="st-nav" aria-label="Settings">
      <a className="st-back" href="/">
        <Icon name="left" size={14} />
        Back to the Desk
      </a>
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
      {nav.admin ? (
        <>
          <div className="st-sg">Admin</div>
          {ADMIN_LINKS.map(([page, label, icon, href]) => (
            <Line key={page} href={href} lead={<Icon name={icon} size={14} />} label={label} on={here({ admin: page })} />
          ))}
        </>
      ) : null}
    </nav>
  );
}

/** A settings or admin page: the nav, then the page's body beside it. */
export function SettingsShell({ nav, children }: { readonly nav: SettingsNavModel; readonly children: ReactNode }) {
  const menu = 'account' in nav.on && nav.on.account === 'menu';
  return (
    <div className={`sett${menu ? ' st-menu-page' : ''}`}>
      <SettingsNav nav={nav} />
      <div className={`st-body${nav.wide ? ' wide' : ''}`}>{children}</div>
    </div>
  );
}

/** A section of a settings page: its anchor, its heading, and what it says first. */
export function Sec({ id, title, lead, children }: { readonly id: string; readonly title: string; readonly lead?: ReactNode; readonly children: ReactNode }) {
  return (
    <section className="st-sec" id={id} aria-labelledby={`h-${id}`}>
      <div className="st-h">
        <h2 id={`h-${id}`}>{title}</h2>
        {lead ? <p>{lead}</p> : null}
      </div>
      {children}
    </section>
  );
}

export const Note = ({ children, over }: { readonly children: ReactNode; readonly over?: boolean }) => <p className={`st-note st-pad${over ? ' st-over' : ''}`}>{children}</p>;
