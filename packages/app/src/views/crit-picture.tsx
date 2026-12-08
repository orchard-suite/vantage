/** The picture a tick names, drawn beside the line it proves (VAN-3135): a link to the full file. */
export function CritPicture({ src, name }: { readonly src: string | undefined; readonly name: string }) {
  if (!src) return null;
  return (
    <a className="crit-pic" href={src} target="_blank" rel="noreferrer">
      <img src={src} alt={name} loading="lazy" />
    </a>
  );
}
