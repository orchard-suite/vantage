/**
 * The preview hub's whiteboard (VANW-78): what Beacon's team put up when
 * price labels went wrong, with notes filed as items, a box of another
 * document and an item drawn live, a picture, and a comment on a note.
 */
type Call = (method: string, path: string, body?: unknown) => Promise<Record<string, unknown>>;

const BOARD = `title: Why labels go wrong
views:
  - id: board
    title: Why do price labels go wrong?
    question: What do we see in stores, and what do we try first?
    kind: board
    marks:
      - { id: seen-title, text: What we see, heading: true, at: [0, 0] }
      - { id: old-price, note: "Labels still show last week's price on Monday", at: [0, 56] }
      - { id: second-print, note: "Clerks print the same shelf twice to be sure", at: [200, 56] }
      - { id: wrong-size, note: "Two sizes of label paper in one box", at: [0, 188], color: pink }
      - { id: photo, picture: assets/shelf.svg, title: The shelf on Monday, at: [200, 188], size: [180, 112] }
      - { id: flow-title, text: How a price gets there, heading: true, at: [480, 0] }
      - { id: book, shape: document, text: Price book, at: [480, 64], size: [140, 88], color: violet }
      - { id: hub, shape: rounded, text: Store hub, at: [700, 64], size: [140, 88] }
      - { id: printer, shape: box, text: Label printer, at: [920, 64], size: [140, 88], color: slate }
      - { id: try-title, text: What we try, heading: true, at: [480, 220] }
      - { id: sunday, note: "Send Monday's prices on Sunday night", at: [480, 276], color: emerald }
      - { id: check, note: "Hold one label against the shelf before opening", at: [680, 276], color: emerald }
      - { id: asks, embed: "platform/platform-map#main", title: Who asks the hub, at: [1140, 0], size: [440, 240] }
      - { id: item, embed: BCN-10, at: [1140, 264], size: [440, 130] }
    arrows:
      - { from: book, to: hub, label: at midnight }
      - { from: hub, to: printer, label: prints }
      - { from: hub, to: sunday, label: so we, color: emerald }
`;

/** A shelf with three labels, one of them crossed out. */
const LABELS = [20, 130, 240].map((x, i) => `<rect x="${x}" y="150" width="90" height="34" rx="4" fill="#fff" stroke="#8a8478"/><rect x="${x + 12}" y="40" width="66" height="96" rx="6" fill="${['#c9d9ee', '#e8d3b0', '#cfe3d3'][i]}"/><text x="${x + 45}" y="173" font-family="sans-serif" font-size="18" text-anchor="middle" fill="#2a2824">${['2.40', '3.10', '1.85'][i]}</text>`).join('');
const SHELF = `<svg xmlns="http://www.w3.org/2000/svg" width="360" height="224" viewBox="0 0 360 224"><rect width="360" height="224" rx="8" fill="#f3eee4"/><rect y="136" width="360" height="8" fill="#b9ab90"/>${LABELS}<path d="M126 146L224 188M224 146L126 188" stroke="#c0392b" stroke-width="4"/></svg>`;

export async function seedBoard(call: Call, space: string): Promise<void> {
  const shelf = `data:image/svg+xml;base64,${Buffer.from(SHELF).toString('base64')}`;
  const { document } = (await call('POST', `/workspaces/${space}/documents`, { name: 'Why labels go wrong', yaml: BOARD, assets: { 'assets/shelf.svg': shelf } })) as { document: { id: string } };
  const { kinds } = (await call('GET', '/kinds')) as { kinds: { address: string }[] };
  const kind = kinds.find((k) => k.address.startsWith(`${space}/`));
  if (kind) await call('POST', `/documents/${document.id}/board/items`, { notes: ['sunday', 'check'], kind: kind.address });
}
