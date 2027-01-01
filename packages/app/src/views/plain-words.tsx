/** An explanation as a card draws it: a line for each part, its label in bold. One from before explanations had parts is drawn as it was written. */
import { PlaceWords } from './ask-words.tsx';
import { PLAIN_LABELS, readPlain } from '../../../hub/src/tracking/explain-words.ts';

export function PlainWords({ text }: { readonly text: string }) {
  const plain = readPlain(text);
  if (!plain) return <span className="iq-as-written">{text}</span>;
  return (
    <>
      {(['what', 'do', 'left'] as const).map((k) => (
        <p key={k}>
          <b>{PLAIN_LABELS[k]}:</b> <PlaceWords text={plain[k]} />
        </p>
      ))}
    </>
  );
}
