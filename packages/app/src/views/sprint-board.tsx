/**
 * A draft sprint's face: its planning board, drawn in place (VAN-3211).
 * Its work stands in the groups it will start in, in the order its person
 * gave: what is ready starts at once when the sprint starts, and what
 * waits says on what. A row is dragged to a new place; a key, a title, or
 * a query is typed into Add work. Each row shows its size, never hours:
 * the measured hours go into the likely day once. `SprintAdds` is what
 * the page's Plan tray holds while a draft is in view: the backlog to add
 * from, and the other drafts.
 */
import { Fragment, useState, type DragEvent, type FormEvent } from "react";
import type { ViewOf } from "../../../hub/src/web/views.ts";
import type { SprintRow } from "../../../hub/src/web/sprint-page.ts";
import { useWrite } from "../lib/write.ts";
import { useActs } from "../lib/acts.tsx";
import { WriteError } from "../kit/controls.tsx";
import { Waits } from "./plan-waits.tsx";
import { Group, GROUP_ORDER, ItemLine } from "./work-groups.tsx";

type Plan = ViewOf<"plan">;
const KEY = /^[A-Za-z][A-Za-z0-9]*-\d+$/;
/** Where a drop lands: before or after a row. */
type Spot = { readonly side: "before" | "after"; readonly key: string };

/** The id of a sprint's Add work field, which its header's Add to it focuses. */
export const addFieldId = (key: string): string => `sz-add-${key}`;

/** Add work: a key joins, a query's items join, and a title makes new work in the space's list. */
export function AddWork({ m }: { readonly m: Plan }) {
  const w = useWrite();
  const { create } = useActs();
  const [text, setText] = useState("");
  const add = (e: FormEvent<HTMLFormElement>): void => {
    e.preventDefault();
    const t = text.trim();
    if (!t) return;
    const done = (ok: boolean): void => void (ok && setText(""));
    if (KEY.test(t))
      void w
        .run("PUT", "/api/v1/items", { item: t.toUpperCase(), plan: m.key })
        .then(done);
    else if (/\w:\s*\S/.test(t))
      void w
        .run("POST", "/api/v1/items/command", {
          command: `${t} | plan: ${m.key}`,
        })
        .then(done);
    else if (m.adds)
      create({
        form: "item",
        space: m.adds.slice(0, m.adds.indexOf("/")),
        kind: m.adds,
        title: t,
        made: async (key) =>
          done(
            await w.run("PUT", "/api/v1/items", { item: key, plan: m.key }),
          ),
      });
    else
      w.fail(
        "Type a key or a query: this space has no list to make new work in.",
      );
  };
  return (
    <form className="wkg-loose" onSubmit={add}>
      <span className="chip" aria-hidden="true">
        +
      </span>
      <input
        id={addFieldId(m.key)}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Add work: a title, a key, or a search"
        aria-label="Add work"
      />
      <WriteError text={w.error} />
    </form>
  );
}

export function SprintBoard({ m }: { readonly m: Plan }) {
  const w = useWrite();
  const [spot, setSpot] = useState<Spot | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const rows = m.sprint.rows;
  const place = new Map(m.rows.map((r, i) => [r.key, i + 1]));
  const over = (e: DragEvent<HTMLElement>, key: string): void => {
    if (!m.fills) return;
    e.preventDefault();
    const box = e.currentTarget.getBoundingClientRect();
    setSpot({
      side: e.clientY < box.top + box.height / 2 ? "before" : "after",
      key,
    });
  };
  const drop = (e: DragEvent<HTMLElement>): void => {
    e.preventDefault();
    const key = e.dataTransfer.getData("text/x-item");
    const at = spot;
    setSpot(null);
    if (key && at && at.key !== key)
      void w.run("PUT", "/api/v1/items", {
        item: key,
        plan: m.key,
        place: { [at.side]: at.key },
      });
  };
  const line = (r: SprintRow) => {
    const waits = r.group === "waiting";
    const note = [r.epic, r.carried, r.note].filter((n): n is string => Boolean(n));
    return (
      <Fragment key={r.key}>
        <ItemLine
          num={place.get(r.key)}
          itemKey={r.key}
          title={r.title}
          url={r.url}
          size={r.tee}
          className={`${m.fills ? "drag" : ""}${spot?.key === r.key ? ` wkg-${spot.side}` : ""}`}
          draggable={m.fills}
          onDragStart={(e) => {
            e.dataTransfer.setData("text/x-item", r.key);
            e.dataTransfer.effectAllowed = "move";
          }}
          onDragOver={(e) => over(e, r.key)}
          note={
            !note.length ? undefined : (
              <>
                {note.map((n, i) => (
                  <Fragment key={i}>
                    {i ? " · " : ""}
                    <span
                      className={
                        n !== r.note
                          ? undefined
                          : waits
                            ? "wait"
                            : r.group === "you"
                              ? "you"
                              : undefined
                      }
                    >
                      {n}
                    </span>
                  </Fragment>
                ))}
                {waits && m.fills ? (
                  <>
                    {" · "}
                    <button
                      type="button"
                      className="link"
                      aria-expanded={open === r.key}
                      onClick={() => setOpen(open === r.key ? null : r.key)}
                    >
                      {open === r.key ? "Close its waits" : "Change its waits"}
                    </button>
                  </>
                ) : null}
              </>
            )
          }
        />
        {open === r.key ? (
          <Waits
            r={r}
            plan={m.key}
            state={m.state}
            fills={m.fills}
            rows={m.rows}
          />
        ) : null}
      </Fragment>
    );
  };
  return (
    <div
      onDragLeave={(e) =>
        !e.currentTarget.contains(e.relatedTarget as Node | null) &&
        setSpot(null)
      }
      onDrop={drop}
    >
      {GROUP_ORDER.map((g) => {
        const of = rows.filter((r) => r.group === g);
        if (!of.length && g !== "ready") return null;
        return (
          <Group
            key={g}
            g={g}
            count={of.length}
            right={
              g === "ready"
                ? "start at once when you start the sprint"
                : undefined
            }
            empty="Nothing in it can start yet. Add work below."
          >
            {of.map(line)}
          </Group>
        );
      })}
      {m.fills ? <AddWork m={m} /> : null}
      <WriteError text={w.error} />
    </div>
  );
}

/** What the page's Plan tray holds while a draft is in view: the backlog to add from, first in its order, and the other drafts. */
export function SprintAdds({ plan: m }: { readonly plan: Plan }) {
  const w = useWrite();
  const shown = m.backlog.rows.slice(0, 8);
  return (
    <div className="sz-adds">
      <p>
        What is in no sprint, in its order. Press Add, or drag it onto the
        board.
      </p>
      {shown.map((r) => (
        <div
          key={r.key}
          className="a"
          draggable={m.fills}
          onDragStart={(e) => {
            e.dataTransfer.setData("text/x-item", r.key);
            e.dataTransfer.effectAllowed = "copyMove";
          }}
        >
          <a href={r.url}>
            <b>{r.title}</b>
          </a>
          <span className="k2">{r.key}</span>
          {m.fills ? (
            <button
              type="button"
              className="btn sm"
              disabled={w.busy}
              onClick={() =>
                void w.run("PUT", "/api/v1/items", { item: r.key, plan: m.key })
              }
            >
              Add
            </button>
          ) : null}
        </div>
      ))}
      <div className="a">
        <span className="wkg-none">
          {m.backlog.total} {m.backlog.total === 1 ? "item" : "items"} in no
          sprint
        </span>
      </div>
      {m.sprint.swaps.map((d) => (
        <div key={d.key} className="a">
          <span className="wkg-none">The other draft: {d.title}</span>
          <button
            type="button"
            className="btn sm"
            disabled={w.busy}
            onClick={() =>
              void w.run(
                "POST",
                `/api/v1/items/${encodeURIComponent(d.key)}/move`,
                { to: "running" },
              )
            }
          >
            Start sprint
          </button>
        </div>
      ))}
      <WriteError text={w.error} />
    </div>
  );
}
