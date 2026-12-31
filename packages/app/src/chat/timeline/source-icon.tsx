/**
 * The icon an app wears (VAN-5103), in the sources under an answer and on
 * the steps on the way to it. A Microsoft 365 app's comes from Microsoft's
 * own icon network, beside its name, as its license asks; any other app's,
 * and a web page's site's, is the maker's own, which the hub read from
 * their site and keeps, so no reader's browser ever asks the site; Vantage
 * and Orrery wear their marks. One that has none, or does not load, wears a
 * plain one of this app's.
 */
import { useState, type ComponentType, type ReactNode } from 'react';
import { homeIcon } from '../../../../hub/src/files/icons.ts';
import { siteIconPath } from '../../../../hub/src/sites/paths.ts';
import { siteOfApp, type SourceApp } from '../../../../hub/src/sprout/apps.ts';
import { FileMark } from '../../kit/file-marks.tsx';
import { CodeIcon, FileIcon, GlobeIcon, HammerIcon, MailIcon, PeopleIcon, ShieldIcon, WrenchIcon, type GlyphProps } from '../ui/icons.tsx';
import { cn } from '../ui/cn.ts';
import type { ShownSource } from './sources.ts';

const MARKS: Readonly<Record<string, string>> = { vantage: '/assets/brand/vantage-mark-color.svg', orrery: '/assets/brand/orrery-mark.svg' };
/** The glyph of an app that has no logo to show, by what it is for. */
const PLAIN: Readonly<Record<string, ComponentType<GlyphProps>>> = { web: GlobeIcon, defender: ShieldIcon, directory: PeopleIcon, infra: HammerIcon, mail: MailIcon, files: FileIcon, forge: CodeIcon };
const isHome = (app: string): app is Parameters<typeof homeIcon>[0] => app === 'outlook' || app === 'teams' || app === 'sharepoint' || app === 'onedrive';

/** The app or the site a source or a step is in. */
export function AppIcon({ of, size = 16 }: { readonly of: Pick<SourceApp, 'app' | 'site'>; readonly size?: 16 | 20 }) {
  const [missing, setMissing] = useState<string>();
  const box = size === 16 ? 'size-4' : 'size-5';
  const site = of.site ?? siteOfApp(of.app);
  const src = isHome(of.app) ? homeIcon(of.app) : site ? siteIconPath(site) : MARKS[of.app];
  const Plain = PLAIN[of.app] ?? (of.site ? GlobeIcon : WrenchIcon);
  return (
    <span className={cn('grid shrink-0 place-items-center text-muted', box)} aria-hidden="true">
      {src && src !== missing ? <img src={src} alt="" width={size} height={size} decoding="async" className={cn('block object-contain', box)} onError={() => setMissing(src)} /> : <Plain className={box} />}
    </span>
  );
}

/** The mark of a call that failed: it keeps its color, and an error badge stands on the corner the mark leaves free for it, whatever lies behind them. */
export const FailedMark = ({ children }: { readonly children: ReactNode }) => (
  <span className="relative flex size-4 shrink-0" role="img" aria-label="Failed">
    <span className="flex size-4 mask-[radial-gradient(circle_6px_at_15.5px_14.5px,transparent_97%,black)]">{children}</span>
    <svg viewBox="0 0 10 10" className="absolute -right-1 -bottom-0.75 size-2.25" aria-hidden="true">
      <circle cx="5" cy="5" r="5" className="fill-(--bad-badge)" />
      <path d="M3.3 3.3l3.4 3.4M6.7 3.3 3.3 6.7" fill="none" strokeWidth="1.4" strokeLinecap="round" className="stroke-raise" />
    </svg>
  </span>
);

/** An app by its icon and its name, as a closed line names it. */
export const AppName = ({ of, name, failed = false }: { readonly of: Pick<SourceApp, 'app' | 'site'>; readonly name: string; readonly failed?: boolean }) => (
  <span className="me-1 inline-flex min-w-0 items-center gap-1.25 text-ink">
    {failed ? <FailedMark><AppIcon of={of} /></FailedMark> : <AppIcon of={of} />}
    <span className="truncate">{name}</span>
  </span>
);

/** How many apps a closed line names before it counts the rest. */
export const APPS_NAMED = { wide: 3, phone: 2 } as const;

/** A source's own icon in the list: a file's type, else its app. */
export function SourceIcon({ source }: { readonly source: ShownSource }) {
  if (source.file) return <FileMark name={source.file} size={20} />;
  return <AppIcon of={source} size={20} />;
}
