/** A line of what a tool answered, its label before it, with the words a fact rests on marked. */
import type { SeenLine } from '../../../../hub/src/sprout/seen.ts';

export function MarkedLine({ line, from, to }: { readonly line: SeenLine; readonly from?: number; readonly to?: number }) {
  const label = line.label ? `${line.label}: ` : '';
  if (from === undefined || to === undefined) return <>{label}{line.text}</>;
  // Where the fact rests on the whole value, its label is part of what it says.
  const whole = from === 0 && to >= line.text.length;
  return (
    <>
      {whole ? null : label}
      {line.text.slice(0, from)}
      <mark data-source-spot="" className="rounded-2xs bg-warn-bg px-0.75 py-px text-inherit">
        {whole ? label : null}
        {line.text.slice(from, to)}
      </mark>
      {line.text.slice(to)}
    </>
  );
}
