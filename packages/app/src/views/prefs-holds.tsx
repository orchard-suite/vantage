/**
 * The person's default Sprout model (ORC-0080 point 6), and what they hold
 * as the estate's Toolshed says, by pack (point 3). An admin may set a
 * person's model and lock it: then the row says so and offers no pick.
 * The packs are read only: Toolshed's shed decides them, and the hub keeps
 * no copy.
 */
import { useEffect, useState } from 'react';
import type { ViewOf } from '../../../hub/src/web/views.ts';
import type { SproutModel } from '../../../hub/src/sprout/contract.ts';
import type { HeldPack } from '../../../hub/src/toolshed/packs.ts';
import { Note, Row, Sec } from '../kit/settings.tsx';
import { readModels } from '../chat/model/use-models.ts';

type Prefs = ViewOf<'prefs'>;

/** The model a new conversation of the person's starts on. */
export function ModelRow({ mine, admin, locked, onPick }: { readonly mine: string; readonly admin?: string | undefined; readonly locked: boolean; readonly onPick: (model: string) => void }) {
  const [models, setModels] = useState<readonly SproutModel[]>([]);
  useEffect(() => {
    let live = true;
    readModels().then(
      (m) => live && setModels(m.models),
      () => undefined,
    );
    return () => {
      live = false;
    };
  }, []);
  const name = (value: string): string => models.find((m) => m.value === value)?.name ?? value;
  if (locked && admin) return <Row label="Default model" small={`An admin holds your conversations to ${name(admin)}.`} />;
  const offered = models.some((m) => m.value === mine) || !mine ? models : [...models, { value: mine, name: mine, description: '', efforts: [] }];
  return (
    <Row label="Default model" small="The model a new conversation of yours starts on, until you pick another in it.">
      <select className="field" aria-label="Default model" value={mine} onChange={(e) => onPick(e.target.value)}>
        <option value="">{admin ? `Set for you (${name(admin)})` : "The organization's"}</option>
        {offered.map((m) => (
          <option key={m.value} value={m.value}>
            {m.name}
          </option>
        ))}
      </select>
    </Row>
  );
}

const WHERE: Readonly<Record<string, string>> = { laptop: 'On your laptops', session: 'In Sprout and hosted agents' };

function PackLine({ p }: { readonly p: HeldPack }) {
  const tools = [...p.tools.map((t) => (t.version ? `${t.name} ${t.version}` : t.name)), ...p.shelf.map((s) => `${s.tool} (${s.level})`)];
  return <Row label={p.person ? `${p.pack}, your own` : p.pack} small={`${p.person ? 'It is yours alone.' : `It comes to you through its ${p.ring} ring.`} ${tools.length ? tools.join(', ') : 'It holds no tools here.'}`} />;
}

/** What the reader holds, by pack, on each kind of machine. */
export function Tools({ packs }: { readonly packs: NonNullable<Prefs['packs']> }) {
  return (
    <Sec id="tools" title="Your tools" lead="What the estate gives you, by pack. Your admins decide it in Toolshed; this page only shows it.">
      {'error' in packs ? (
        <Note>Toolshed did not answer: {packs.error}</Note>
      ) : (
        packs.on.map((o) => (
          <div key={o.target}>
            <h3 className="st-sub">{WHERE[o.target] ?? o.target}</h3>
            {o.packs.length ? o.packs.map((p) => <PackLine key={p.pack} p={p} />) : <Note>No pack here.</Note>}
          </div>
        ))
      )}
    </Sec>
  );
}
