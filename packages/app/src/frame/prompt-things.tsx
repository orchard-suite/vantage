/**
 * The field for a blank that asks for a thing in Orrery (VAN-5099): it
 * offers the things of the blank's kind the reader may see, and what is
 * picked carries its exact name and its link into the prompt. A blank within
 * another offers only what is linked to the thing picked there. The reader's
 * own words always go too, and the field says when Orrery has nothing by that
 * name. Where Orrery does not answer, or holds nothing of the kind, it is a
 * plain field.
 */
import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import type { OrreryThing, OrreryThings } from '../../../hub/src/widgets/orrery-things.ts';
import { get } from '../lib/api.ts';
import { answerWords, type FieldProps } from './prompt-answer.ts';
import { OfferField, type Offer } from './prompt-offers.tsx';

const OWN = 'own';

/** The things whose names have every word of `q`; `q` empty lists the first of them all. */
function useThings(kind: string, within: string, q: string) {
  return useQuery({
    queryKey: ['orrery-things', kind, within, q],
    queryFn: ({ signal }) => get<OrreryThings>(`/api/v1/orrery/things?${new URLSearchParams({ kind, ...(q ? { q } : {}), ...(within ? { in: within } : {}) })}`, signal),
    // The last list stands until the next is in, and never one for another thing.
    placeholderData: (held, was) => (was?.queryKey[2] === within ? held : undefined),
    staleTime: 60_000,
    retry: false,
  });
}

/** What the list says under what it found, when there is more. */
const moreOf = (shown: number, total: number, typed: boolean): string | undefined => (total > shown ? `${shown} of ${total} from Orrery. Type ${typed ? 'more ' : ''}to narrow.` : undefined);

export function ThingField({ id, blank, value, missed, within, onChange, onNext }: FieldProps & { readonly within: OrreryThing | undefined }) {
  const words = value.thing ? '' : answerWords(value);
  const all = useThings(blank.kind ?? '', within?.id ?? '', '');
  const found = useThings(blank.kind ?? '', within?.id ?? '', words);
  const got = found.isPlaceholderData ? undefined : found.data;
  // Named exactly as one thing is, the words are that thing.
  const same = got?.exact === 1 ? got.things[0] : undefined;
  const [here, setHere] = useState(false);
  useEffect(() => {
    if (same && !here) onChange({ words: same.title, thing: same });
  }, [same, here]);
  const type = (typed: string): void => onChange({ words: typed });
  const plain = all.isError || found.isError || (!within && all.data?.total === 0);
  if (plain) return <OfferField id={id} value={value.words} hint={undefined} missed={missed} onType={type} onNext={onNext} />;

  const typed = words.toLowerCase().split(' ');
  // Until the next list is in, only what still matches stands.
  const things = value.thing ? [] : (got?.things ?? found.data?.things.filter((t) => typed.every((w) => t.title.toLowerCase().includes(w))) ?? []);
  const offers: readonly Offer[] = [
    ...things.map((t) => ({ id: t.id, words: t.title, ...(things.some((o) => o !== t && o.title === t.title) ? { aside: t.id.slice(t.id.indexOf(':') + 1) } : {}) })),
    ...(words && got && !same ? [{ id: OWN, words: `Use "${words}" as typed`, own: true }] : []),
  ];
  const name = blank.name.toLowerCase();
  return (
    <OfferField
      id={id}
      value={value.words}
      hint="Pick one, or type your own"
      missed={missed}
      offers={offers}
      named={`${blank.name}, from Orrery`}
      more={got && things.length ? moreOf(things.length, got.total, words !== '') : undefined}
      note={words && got?.exact === 0 ? `Orrery shows you no ${name} with this name${within ? ` in ${within.title}` : ''}. It goes as you typed it.` : undefined}
      browse={!value.thing}
      onType={type}
      onTake={(o) => {
        const thing = things.find((t) => t.id === o.id);
        onChange(thing ? { words: thing.title, thing } : { words });
      }}
      onNext={onNext}
      onHere={setHere}
    />
  );
}
