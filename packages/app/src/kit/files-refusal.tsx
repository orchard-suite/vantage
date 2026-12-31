/** What keeps a person from their file store, in the hub's words, with the sign-in it names as a button (VAN-5028). */
import { Alert } from './alert.tsx';

export function FilesRefusal({ words }: { readonly words: string }) {
  const link = /:?\s*(https?:\/\/\S+)\s*$/.exec(words);
  const line = link ? words.slice(0, link.index) : words;
  return (
    <Alert
      tone="warn"
      closable={false}
      {...(link
        ? {
            act: (
              <a className="btn sm" href={link[1]} target="_blank" rel="noopener noreferrer">
                Sign in
              </a>
            ),
          }
        : {})}
    >
      {`${line.charAt(0).toUpperCase()}${line.slice(1).replace(/\.$/, '')}.`}
    </Alert>
  );
}
