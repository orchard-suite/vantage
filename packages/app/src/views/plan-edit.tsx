/** What a person writes on a plan (VAN-3211): its name, what it is for and its dates, and the work they add by hand. */
import { useEffect, useRef, useState, type FormEvent } from 'react';
import type { PlanPageModel } from '../../../hub/src/web/plan-page.ts';
import { useActs } from '../lib/acts.tsx';
import { put, type Oz } from './orchestrate-kit.tsx';

const KEY = /^[A-Za-z][A-Za-z0-9]*-\d+$/;

interface PlanEdit {
  readonly m: PlanPageModel;
  readonly run: Oz['run'];
}

export function Rename({ m, run, close }: PlanEdit & { readonly close: () => void }) {
  const [title, setTitle] = useState(m.title);
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => box.current?.select(), []);
  const save = (e: FormEvent): void => {
    e.preventDefault();
    close();
    const to = title.trim();
    if (to && to !== m.title) void run('Renaming it', async () => void (await put({ item: m.key, title: to })));
  };
  return (
    <form className="oz-title" onSubmit={save}>
      <input ref={box} value={title} aria-label="The plan's name" onChange={(e) => setTitle(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && close()} />
      <button type="submit" className="btn s">
        Save
      </button>
    </form>
  );
}

const CADENCE = [['', 'Once'], ['weekly', 'Every week'], ['every two weeks', 'Every two weeks'], ['monthly', 'Every month']] as const;

/** A plan's goal, and its dates where it has them. */
export function About({ m, run, close }: PlanEdit & { readonly close: () => void }) {
  const [v, set] = useState({ goal: m.goal ?? '', start: m.start ?? '', end: m.end ?? '', cadence: m.cadence ?? '' });
  const field = (k: keyof typeof v) => ({ value: v[k], onChange: (e: { readonly target: { readonly value: string } }) => set({ ...v, [k]: e.target.value }) });
  const save = (e: FormEvent): void => {
    e.preventDefault();
    close();
    void run('Saving it', async () => void (await put({ item: m.key, labels: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, x.trim() || null])) })));
  };
  return (
    <form className="oz-about" onSubmit={save}>
      <label className="wide">
        What it is for
        <input type="text" autoFocus {...field('goal')} />
      </label>
      <label>
        Starts
        <input type="date" {...field('start')} />
      </label>
      <label>
        Ends
        <input type="date" {...field('end')} />
      </label>
      <label>
        Comes round
        <select {...field('cadence')}>
          {CADENCE.map(([id, text]) => (
            <option key={id} value={id}>
              {text}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn s p">
        Save
      </button>
      <button type="button" className="btn s g" onClick={close}>
        Cancel
      </button>
    </form>
  );
}

/** Add work: a key joins the plan, and a title makes new work in it. */
export function AddWork({ m, run, close }: PlanEdit & { readonly close: () => void }) {
  const { create } = useActs();
  const [text, setText] = useState('');
  const add = (e: FormEvent): void => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    const join = (key: string): Promise<boolean> => run('Adding it', async () => void (await put({ item: key, plan: m.key })));
    if (KEY.test(t)) void join(t.toUpperCase()).then((ok) => ok && setText(''));
    else if (m.adds) create({ form: 'item', space: m.adds.slice(0, m.adds.indexOf('/')), kind: m.adds, title: t, made: async (key) => void ((await join(key)) && setText('')) });
    else void run('Adding it', async () => Promise.reject(new Error('Type the key of an item: this space has no list to make new work in.')));
  };
  return (
    <form className="oz-add" onSubmit={add}>
      <input autoFocus type="text" value={text} placeholder="A title for new work, or the key of an item" aria-label="Add work" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && close()} />
      <button type="submit" className="btn" disabled={!text.trim()}>
        Add
      </button>
      <a className="btn g" href="/orchestrate?tab=work">
        Pick from the list
      </a>
    </form>
  );
}
