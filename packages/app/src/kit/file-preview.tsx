/** A file as its store shows it, or as the hub's PDF copy where the store gives no preview (VAN-5028 point 9). */
import type { FileView } from '../../../hub/src/files/store.ts';
import { HOME_WORDS } from '../../../hub/src/files/file-model.ts';

/** Whether there is anything to draw of a file: its store's preview, or a PDF copy of a kind that has one. */
export const shows = (v: FileView): boolean => v.preview !== undefined || v.file.kind !== undefined || /\.pdf$/i.test(v.file.name);

export function FilePreview({ shown }: { readonly shown: FileView }) {
  const { file, preview, pdf } = shown;
  if (preview) return <iframe className="ff-frame" title={`${file.name}, as ${HOME_WORDS[file.home]} shows it`} src={preview} sandbox="allow-scripts allow-same-origin allow-popups allow-forms" referrerPolicy="no-referrer" />;
  return <iframe className="ff-frame" title={`${file.name}, as a PDF copy`} src={pdf} />;
}
