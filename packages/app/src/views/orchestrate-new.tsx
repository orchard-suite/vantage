/**
 * New plan (VAN-3180, VAN-3211): say what should get done and Sprout fills
 * a plan for its person to read, or start from a view, an epic, work picked
 * by hand, or nothing. Nothing here starts any work.
 */
import { useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { VIEWS } from '../../../hub/src/web/orchestrate-filter.ts';
import type { OrchestratePage } from '../../../hub/src/web/orchestrate-page-model.ts';
import { fetchPage } from '../lib/api.ts';
import { dock } from '../frame/dock-store.ts';
import { count, inView, namesOf } from './orchestrate-model.ts';
import { Drop, hrefOf, Line, useOz, usePlans } from './orchestrate-kit.tsx';
import { pickedOf } from './orchestrate-picks.ts';
import { picks } from './orchestrate-visit.ts';
import { wholePage } from './orchestrate-whole.ts';

/** The most a view puts in a plan at one press. A longer one is picked from on Work. */
const MOST = 60;

/** A page of Orchestrate with its work, read apart from the one in view. */
async function pageOf(href: string, signal?: AbortSignal): Promise<OrchestratePage> {
  const f = await fetchPage(href, signal);
  if (f.kind !== 'page' || f.model.view.kind !== 'map') throw new Error('The work could not be read. Try again.');
  return wholePage(f.model.view.page, signal);
}

export function NewPlan({ close }: { readonly close: () => void }) {
  const { p, run, go, today } = useOz();
  const plans = usePlans();
  const [text, setText] = useState('');
  const all = hrefOf(p, { tab: 'work', program: undefined, at: undefined, view: undefined, query: undefined, sort: undefined, group: undefined, cols: undefined });
  const read = useQuery({ queryKey: ['new-plan', all], queryFn: ({ signal }) => pageOf(all, signal), staleTime: 30_000, enabled: !p.work || p.work.rest !== undefined });
  const w = p.work && !p.work.rest ? p : read.data;
  const epics = useMemo(() => {
    if (!w?.work) return [];
    const n = namesOf(w);
    const open = new Map<string, number>();
    for (const r of w.work.rows) if (r.epic && !r.closed && !r.off && !r.request && !r.epicItself && r.state !== 'aside') open.set(r.epic, (open.get(r.epic) ?? 0) + 1);
    return [...open].map(([key, num]) => ({ key, title: n.epic.get(key) ?? key, num })).sort((a, b) => a.title.localeCompare(b.title));
  }, [w]);
  const saved = (w ?? p).saved;
  const views = [...saved.map((s) => ({ id: s.slug, name: s.name, n: s.count })), ...VIEWS.filter((v) => v.id !== 'open').map((v) => ({ id: v.id, name: v.name, n: undefined }))];

  const fromView = async (id: string, name: string): Promise<void> => {
    close();
    let keys: readonly string[] = [];
    await run(`Reading ${name}`, async () => {
      const page = await pageOf(hrefOf(p, { tab: 'work', program: undefined, at: undefined, view: id, query: undefined }));
      const { go: found } = pickedOf(page, namesOf(page), new Set(inView(page, today).rows.map((r) => r.key)));
      if (!found.length) return `Nothing in ${name} is free to plan: it is empty, or another plan holds its work.`;
      if (found.length <= MOST) return void (keys = found);
      go({ tab: 'work', at: undefined, view: id, query: undefined });
      return `${name} holds ${count(found.length, 'item')}. Tick the ones this plan is for, then press Plan these.`;
    });
    if (keys.length) await plans.make(name, `view:${id}`, keys);
  };
  const fromEpic = (key: string, title: string): void => {
    if (!w) return;
    close();
    void plans.make(title, `epic:${key}`, pickedOf(w, namesOf(w), new Set([key])).go);
  };
  return (
    <section className="np" role="dialog" aria-label="New plan">
      <b>New plan</b>
      <label htmlFor="oz-new">What do you want done?</label>
      <textarea id="oz-new" className="ta" autoFocus rows={3} value={text} placeholder="The open bugs, highest first, about 3 hours" onChange={(e) => setText(e.target.value)} />
      <div className="r">
        <span className="m">Sprout finds the work and fills the plan. You read it, then start it.</span>
        <button
          type="button"
          className="btn p"
          disabled={!text.trim()}
          onClick={() => {
            close();
            dock.handOver(`Make me a plan: ${text.trim()}\n\nFind the open work that fits, put it in a new plan in the order it should run, and start nothing. Then tell me what you left out, and why.`);
          }}
        >
          Draft it
        </button>
      </div>
      <hr />
      <span className="m">Or start from</span>
      <div className="r">
        <Drop label="A view" className="btn s">
          {() => (
            <div className="oz-list">
              {views.map((v) => (
                <Line key={v.id} text={v.name} n={v.n} onPick={() => void fromView(v.id, v.name)} />
              ))}
            </div>
          )}
        </Drop>
        <Drop label="An epic" className="btn s">
          {() => <Epics list={epics} reading={!w} pick={fromEpic} />}
        </Drop>
        <button
          type="button"
          className="btn s"
          onClick={() => {
            close();
            picks.clear();
            go({ tab: 'work', at: undefined, view: 'loose', query: undefined });
          }}
        >
          Work I pick
        </button>
        <button
          type="button"
          className="btn s"
          onClick={() => {
            close();
            void plans.make(text.trim().split('\n')[0]?.slice(0, 80) || 'New plan', undefined, []);
          }}
        >
          Empty
        </button>
      </div>
    </section>
  );
}

function Epics({ list, reading, pick }: { readonly list: readonly { readonly key: string; readonly title: string; readonly num: number }[]; readonly reading: boolean; readonly pick: (key: string, title: string) => void }) {
  const [find, setFind] = useState('');
  const words = find.trim().toLowerCase();
  const shown = list.filter((e) => !words || e.title.toLowerCase().includes(words) || e.key.toLowerCase().includes(words));
  if (reading) return <p className="none">Reading the epics…</p>;
  return (
    <>
      <input className="oz-find" type="text" value={find} placeholder="Find an epic" aria-label="Find an epic" onChange={(e) => setFind(e.target.value)} />
      <div className="oz-list">
        {shown.map((e) => (
          <Line key={e.key} text={e.title} n={e.num} onPick={() => pick(e.key, e.title)} />
        ))}
        {shown.length ? null : <p className="none">No open epic has that name.</p>}
      </div>
    </>
  );
}
