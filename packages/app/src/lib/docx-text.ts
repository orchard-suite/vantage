/**
 * The words of a Word file, read in the browser: a .docx is a zip whose
 * word/document.xml holds its paragraphs. Enough to bring in what somebody
 * wrote; its styles and pictures are left out.
 */
const U16 = 2;

/** One file inside a zip, unpacked; undefined when it holds none by that name. */
async function entry(zip: ArrayBuffer, name: string): Promise<string | undefined> {
  const v = new DataView(zip);
  // The end record sits last, after a comment of up to 64 KB.
  let end = v.byteLength - 22;
  while (end >= 0 && v.getUint32(end, true) !== 0x06054b50) end--;
  if (end < 0) return undefined;
  let at = v.getUint32(end + 16, true);
  for (let i = v.getUint16(end + 10, true); i > 0 && v.getUint32(at, true) === 0x02014b50; i--) {
    const [named, extra, comment] = [0, U16, 2 * U16].map((o) => v.getUint16(at + 28 + o, true)) as [number, number, number];
    if (new TextDecoder().decode(new Uint8Array(zip, at + 46, named)) === name) {
      const head = v.getUint32(at + 42, true);
      const start = head + 30 + v.getUint16(head + 26, true) + v.getUint16(head + 28, true);
      const body = new Blob([new Uint8Array(zip, start, v.getUint32(at + 20, true))]);
      return v.getUint16(at + 10, true) === 0 ? body.text() : new Response(body.stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    at += 46 + named + extra + comment;
  }
  return undefined;
}

export async function docxText(file: Blob): Promise<string> {
  const xml = await entry(await file.arrayBuffer(), 'word/document.xml');
  if (!xml) return '';
  const doc = new DOMParser().parseFromString(xml, 'application/xml');
  const NS = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  return [...doc.getElementsByTagNameNS(NS, 'p')]
    .map((p) => [...p.getElementsByTagNameNS(NS, '*')].map((n) => (n.localName === 't' ? n.textContent : n.localName === 'tab' && n.parentElement?.localName === 'r' ? '\t' : n.localName === 'br' ? '\n' : '')).join(''))
    .join('\n')
    .trim();
}
