/**
 * The logo a tool wears (VAN-5103), wherever one is named: its app's own, a
 * plain glyph where it has none or none loads, and a red badge on the
 * corner where it fails.
 */
import { useState } from 'react';
import { homeIcon } from '../../../hub/src/files/icons.ts';
import { siteIconPath } from '../../../hub/src/sites/paths.ts';
import { siteOfApp, type SourceApp } from '../../../hub/src/sprout/apps.ts';
import { Icon, type IconName } from './icon.tsx';

const MARKS: Readonly<Record<string, string>> = { vantage: '/assets/brand/vantage-mark-color.svg', orrery: '/assets/brand/orrery-mark.svg' };
/** The glyph of an app that has no logo to show, by what it is for. */
const PLAIN: Readonly<Record<string, IconName>> = { web: 'globe', defender: 'guard', directory: 'users', infra: 'hammer', mail: 'mail', files: 'page', forge: 'code' };
const isHome = (app: string): app is Parameters<typeof homeIcon>[0] => app === 'outlook' || app === 'teams' || app === 'sharepoint' || app === 'onedrive';

/** Where an app's or a site's logo is, and the glyph that stands in for it. */
export function logoOf(of: Pick<SourceApp, 'app' | 'site'>): { readonly src: string | undefined; readonly plain: IconName } {
  const site = of.site ?? siteOfApp(of.app);
  return { src: isHome(of.app) ? homeIcon(of.app) : site ? siteIconPath(site) : MARKS[of.app], plain: PLAIN[of.app] ?? (of.site ? 'globe' : 'wrench') };
}

export function ToolLogo({ app, size = 16, bad = false }: { readonly app: string; readonly size?: 16 | 20 | 24; readonly bad?: boolean }) {
  const [missing, setMissing] = useState<string>();
  const { src, plain } = logoOf({ app });
  return (
    <span className={bad ? 'tlogo bad' : 'tlogo'} style={{ width: size, height: size }} aria-hidden="true">
      {src && src !== missing ? <img src={src} alt="" width={size} height={size} decoding="async" onError={() => setMissing(src)} /> : <Icon name={plain} size={size} />}
      {bad ? (
        <svg className="tbad" viewBox="0 0 10 10">
          <circle cx="5" cy="5" r="5" />
          <path d="M3.3 3.3l3.4 3.4M6.7 3.3 3.3 6.7" />
        </svg>
      ) : null}
    </span>
  );
}
