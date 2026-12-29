/** A box for an amount of US dollars: it reads as `$2,000`, takes one typed any way, and is empty for none. */
import { useState } from 'react';

const NUMBER = /^\d+(\.\d{1,2})?$/;
const bare = (s: string): string => s.replace(/[$,\s]/g, '');

/** The amount a person typed: null for an empty box, undefined for what is no amount. */
export function usdOf(s: string): number | null | undefined {
  const n = bare(s);
  if (n === '') return null;
  return NUMBER.test(n) && Number(n) > 0 ? Number(n) : undefined;
}

export const usdText = (n: number | null | undefined): string => (n == null ? '' : `$${n.toLocaleString('en-US')}`);

export function Usd({ value, set, none, id, label }: { readonly value: string; readonly set: (v: string) => void; readonly none: string; readonly id?: string; readonly label?: string }) {
  const [wrong, setWrong] = useState(false);
  return (
    <input
      className="field usd"
      type="text"
      inputMode="decimal"
      autoComplete="off"
      value={value}
      placeholder={none}
      {...(id ? { id } : {})}
      {...(label ? { 'aria-label': label } : {})}
      {...(wrong ? { 'aria-invalid': true } : {})}
      onChange={(e) => {
        setWrong(false);
        set(e.target.value);
      }}
      onBlur={() => {
        const n = usdOf(value);
        setWrong(n === undefined);
        if (n !== undefined) set(usdText(n));
      }}
    />
  );
}
