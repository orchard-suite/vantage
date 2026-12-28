import type { ViewedFile } from '../kit/file-viewer.tsx';

/** The picture a tick names, drawn beside the line it proves (VAN-3135): a link to the full file, which the page's viewer opens. */
export function CritPicture({ src, name }: { readonly src: string | undefined; readonly name: string }) {
  if (!src) return null;
  return (
    <a className="crit-pic" href={src} target="_blank" rel="noreferrer">
      <img src={src} alt={name} loading="lazy" />
    </a>
  );
}

/** Pictures as the viewer takes them, each once: one picture may prove several lines. */
export function picturesOf(pictures: readonly { readonly src: string; readonly name: string }[]): ViewedFile[] {
  return [...new Map(pictures.map((p) => [p.src, { name: p.name, href: p.src, preview: 'image' as const }])).values()];
}
