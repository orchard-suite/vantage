/**
 * How a file that lives outside Vantage is told from a thing of ours
 * (VAN-5028 point 12): its type by Microsoft's own icon, and the store it
 * lives in by that store's icon beside the place's name. Where an icon
 * does not load, a plain one of this app's shows in its place.
 */
import { useState, type ReactNode } from 'react';
import { HOME_WORDS, placeLine, type FileHome, type FileRow } from '../../../hub/src/files/file-model.ts';
import { fileIcon, homeIcon } from '../../../hub/src/files/icons.ts';
import { Icon } from './icon.tsx';

/** A file's type, by its name. */
export function FileMark({ name, size = 32 }: { readonly name: string; readonly size?: 16 | 20 | 24 | 32 }) {
  const src = fileIcon(name);
  const [missing, setMissing] = useState<string>();
  return (
    <span className="ff-mark" style={{ width: size, height: size }} aria-hidden="true">
      {src && src !== missing ? <img src={src} alt="" width={size} height={size} decoding="async" onError={() => setMissing(src)} /> : <Icon name={src ? 'page' : 'clip'} size={size === 32 ? 20 : 16} />}
    </span>
  );
}

/** The store a file lives in; it says its name to a reader who sees no picture. */
export function HomeMark({ home }: { readonly home: FileHome }) {
  const [missing, setMissing] = useState(false);
  return missing ? null : <img className="ff-home" src={homeIcon(home)} alt={HOME_WORDS[home]} title={HOME_WORDS[home]} width={16} height={16} decoding="async" onError={() => setMissing(true)} />;
}

/** Where a file lives, its store's icon first; or, in that place, what the row says instead. */
export function FilePlace({ f, children }: { readonly f: Pick<FileRow, 'home' | 'place' | 'folder'>; readonly children?: ReactNode }) {
  return (
    <span className="ff-place">
      <HomeMark home={f.home} />
      <span>{children ?? placeLine(f)}</span>
    </span>
  );
}
