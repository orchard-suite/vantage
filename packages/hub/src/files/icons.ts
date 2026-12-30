/**
 * Microsoft's own icons for the files that live with it (VAN-5028 point
 * 12). They load from Microsoft's network, whose license lets an app that
 * works with its service show them and not hand them on, so this public
 * repository holds none; the pages' policy lets that one site through.
 * Where one does not load, a plain file icon shows. Pure.
 */
import { officeKind, OFFICE_TYPES, type FileHome } from './file-model.ts';

export const FILE_ICONS = 'https://res.cdn.office.net';
const ASSETS = `${FILE_ICONS}/files/fabric-cdn-prod_20240129.001/assets`;

/** The icon of a file's type; none where Microsoft draws none this hub shows. */
export function fileIcon(name: string): string | undefined {
  const kind = officeKind(name);
  const type = kind ? OFFICE_TYPES[kind].ext : /\.pdf$/i.test(name) ? 'pdf' : undefined;
  return type && `${ASSETS}/item-types/32/${type}.svg`;
}

/** The icon of the place a file lives, or of the Microsoft app a message is in. */
export const homeIcon = (home: FileHome | 'outlook' | 'teams'): string => `${ASSETS}/brand-icons/product/svg/${home}_32x1.svg`;
