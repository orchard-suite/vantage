/**
 * The icon a source wears (VANW-7618). A Microsoft app's comes from
 * Microsoft's own icon network, beside its name, as its license asks; a web
 * page's is the site's own, which the hub fetched and keeps, so no reader's
 * browser ever asks the site; Vantage and Orrery wear their marks. One that
 * has none, or does not load, wears a plain one of this app's.
 */
import { useState, type ReactNode } from 'react';
import { homeIcon } from '../../../../hub/src/files/icons.ts';
import { siteIconPath } from '../../../../hub/src/sprout/paths.ts';
import { FileMark } from '../../kit/file-marks.tsx';
import { GlobeIcon, ShieldIcon, WrenchIcon } from '../ui/icons.tsx';
import { cn } from '../ui/cn.ts';
import type { ShownSource } from './sources.ts';
import { useSourceActs } from './source-context.ts';

const MARKS: Readonly<Record<string, string>> = { vantage: '/assets/brand/vantage-mark-color.svg', orrery: '/assets/brand/orrery-mark.svg' };
const isHome = (app: string): app is Parameters<typeof homeIcon>[0] => app === 'outlook' || app === 'teams' || app === 'sharepoint' || app === 'onedrive';

/** The app or the site a source is in. */
export function AppIcon({ of, size = 16 }: { readonly of: Pick<ShownSource, 'app' | 'site' | 'how'>; readonly size?: 16 | 20 }) {
  const { conversationId } = useSourceActs();
  const [missing, setMissing] = useState<string>();
  const box = size === 16 ? 'size-4' : 'size-5';
  // Only a site a page of was read has an icon kept.
  const src = isHome(of.app) ? homeIcon(of.app) : of.site ? (of.how === 'read' && conversationId ? siteIconPath(conversationId, of.site) : undefined) : MARKS[of.app];
  const plain: ReactNode = of.site || of.app === 'web' ? <GlobeIcon className={box} /> : of.app === 'defender' ? <ShieldIcon className={box} /> : <WrenchIcon className={box} />;
  return (
    <span className={cn('grid shrink-0 place-items-center text-muted', box)} aria-hidden="true">
      {src && src !== missing ? <img src={src} alt="" width={size} height={size} decoding="async" className={cn('block object-contain', box)} onError={() => setMissing(src)} /> : plain}
    </span>
  );
}

/** A source's own icon in the list: a file's type, else its app. */
export function SourceIcon({ source }: { readonly source: ShownSource }) {
  if (source.file) return <FileMark name={source.file} size={20} />;
  return <AppIcon of={source} size={20} />;
}
