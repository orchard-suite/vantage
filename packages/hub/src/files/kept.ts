/** A file as the hub keeps its facts, and the row that holds them (VAN-5028). */
import { fileAddress } from './address.ts';
import { officeKind, type FileHome, type FileRow } from './file-model.ts';

/** A kept file's row, as every read of one selects it. */
export const KEPT = 'f.file_id, f.name, f.home, f.place, f.folder, f.open_url, f.size::float8 as size, f.version, f.modified_at';
export interface KeptRow {
  readonly file_id: string;
  readonly name: string;
  readonly home: FileHome;
  readonly place: string;
  readonly folder: string;
  readonly open_url: string | null;
  readonly size: number | null;
  readonly version: string | null;
  readonly modified_at: Date | null;
}

export function keptFile(r: KeptRow): FileRow {
  const kind = officeKind(r.name);
  return {
    id: r.file_id,
    address: fileAddress(r.file_id),
    name: r.name,
    ...(kind ? { kind } : {}),
    home: r.home,
    place: r.place,
    ...(r.folder ? { folder: r.folder } : {}),
    version: r.version ?? '',
    ...(r.modified_at ? { modified: new Date(r.modified_at).toISOString() } : {}),
    ...(r.size !== null ? { size: r.size } : {}),
    ...(r.open_url ? { open: r.open_url } : {}),
  };
}
