/**
 * A stored entry names each picture by its content address, never its
 * bytes (VAN-3039). Each becomes the file route beside the bundle, read
 * with the same `file` the bundle was, so the reader's access decides and
 * the browser keeps the picture across saves.
 */
export function withFiles(text: string, bundleUrl: string, here: string = location.href): string {
  if (!text.includes('vantage-file:')) return text;
  const at = new URL(bundleUrl, here);
  const file = at.searchParams.get('file');
  const base = `${at.pathname.replace(/\/api\/bundle$/, '/api/bundle/file')}/`;
  const query = file ? `?file=${encodeURIComponent(file)}` : '';
  return text.replace(/vantage-file:([0-9a-f]{64})/g, (_all, hash: string) => `${base}${hash}${query}`);
}
