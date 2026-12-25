/**
 * A sprint's zoom of Orchestrate (VAN-3211; plan-page.ts and
 * sprint-page.ts read it): its header, then the face its state draws in
 * place. A draft is its planning board, a running sprint its console in
 * the five groups, a closed one its review. Orchestrate mounts it under
 * its level lines; the page's own tray is the page's. A Stop, a Swap, or
 * a draft's Shelf asks first on Orchestrate's one move sheet: Orchestrate
 * draws it in its tray's place, and the sprint's own page under the header.
 */
import { useState, type ReactNode } from "react";
import type { ViewOf } from "../../../hub/src/web/views.ts";
import { useWrite } from "../lib/write.ts";
import { WriteError } from "../kit/controls.tsx";
import { dock } from "../frame/dock-store.ts";
import { GroupBar } from "./work-groups.tsx";
import { SprintBoard, addFieldId } from "./sprint-board.tsx";
import { SprintConsole } from "./sprint-console.tsx";
import { SheetAt } from "./orchestrate-sheet.tsx";
import type { SheetAsk } from "./orchestrate-acts.tsx";
import { SprintReview } from "./sprint-review.tsx";

type Plan = ViewOf<"plan">;

type SheetKind = SheetAsk["kind"];

/** The move sheet, opened for this sprint: its Stop, its Swap, or a draft's Shelf. */
export type AskSheet = (kind: SheetKind) => void;

function Head({
  m,
  sheet,
}: {
  readonly m: Plan;
  readonly sheet: AskSheet;
}) {
  const w = useWrite();
  const [hid, setHid] = useState(false);
  const s = m.sprint;
  const h = s.head;
  const r = s.review;
  const warn = m.state === "draft" && !hid ? s.shippedAsDraft : undefined;
  const tag =
    m.state === "draft"
      ? "draft"
      : m.state === "closed"
        ? "closed"
        : h.stopped
          ? "stopped, paused"
          : undefined;
  const meta = [
    m.space,
    m.dates,
    m.state === "running" ? h.day : undefined,
    r ? `closed ${r.closed}${r.byHub ? " by the hub" : r.byYou ? " by you" : ""}` : undefined,
  ]
    .filter(Boolean)
    .join(" · ");
  const fc = r?.never
    ? "It never ran: nothing was promised, so nothing counts as shipped by it"
    : r
    ? [
        r.lastShipped
          ? `last item shipped ${r.lastShipped}`
          : "nothing shipped",
        `asked you ${r.asked} ${r.asked === 1 ? "question" : "questions"}`,
      ].join(" · ")
    : h.forecast.join(" · ");
  const run = (): void =>
    void w.run("POST", `/api/v1/items/${encodeURIComponent(m.key)}/move`, {
      to: "running",
    });
  const add = (): void => document.getElementById(addFieldId(m.key))?.focus();
  const acts: ReactNode[] = [];
  if (m.state === "draft") {
    if (m.moves.includes("run"))
      acts.push(
        <button
          key="run"
          type="button"
          className="btn primary"
          disabled={w.busy}
          onClick={run}
        >
          Start sprint
        </button>,
      );
    if (m.fills)
      acts.push(
        <button key="add" type="button" className="btn" onClick={add}>
          Add to it
        </button>,
      );
    if (m.fills)
      acts.push(
        <button
          key="sprout"
          type="button"
          className="btn"
          onClick={() =>
            dock.handOver(
              `Fill the draft sprint ${m.key} (${m.title}) from the backlog, first what serves its goal${m.goal ? `: ${m.goal}` : ""}. Put each item in its place, and tell me what you left out and why.`,
            )
          }
        >
          Draft it with Sprout
        </button>,
      );
    if (m.moves.includes("close"))
      acts.push(
        <button key="shelf" type="button" className="btn" onClick={() => sheet("shelf")}>
          Shelf
        </button>,
      );
  } else if (m.state === "running") {
    if (h.stopped)
      acts.push(
        <button
          key="again"
          type="button"
          className="btn primary"
          disabled={w.busy}
          onClick={() =>
            void w.run("PUT", "/api/v1/items", { item: m.key, start: true })
          }
        >
          Start again
        </button>,
      );
    else if (m.fills)
      acts.push(
        <button key="add" type="button" className="btn" onClick={add}>
          Add to it
        </button>,
      );
    if (m.moves.includes("stop") && s.swaps.length)
      acts.push(
        <button
          key="swap"
          type="button"
          className="btn"
          onClick={() => sheet("swap")}
        >
          Swap
        </button>,
      );
    if (!h.stopped && m.moves.includes("stop"))
      acts.push(
        <button
          key="stop"
          type="button"
          className="btn danger"
          onClick={() => sheet("stop")}
        >
          Stop
        </button>,
      );
  } else if (s.like) {
    const like = s.like;
    acts.push(
      <button
        key="like"
        type="button"
        className="btn"
        disabled={w.busy}
        onClick={() =>
          void w.run("PUT", "/api/v1/items", {
            kind: like.kind,
            title: like.title,
            labels: like.labels,
            owner: "me",
          })
        }
      >
        Start one like it
      </button>,
    );
  }
  return (
    <div className="sz-sh">
      <div className="t">
        <b>{m.title}</b>
        {tag ? <span className="wkg-tag">{tag}</span> : null}
        <span className="meta">{meta}</span>
      </div>
      {fc && !h.stopped ? <div className="fc">{fc}</div> : null}
      {r ? (
        <div className="sz-nums">
          {(r.never
            ? ([
                [0, "promised at the start"],
                [r.shipped, "shipped outside it, while a draft"],
                [r.work.length - r.shipped, "still in progress, outside any sprint"],
              ] as const)
            : ([
              [r.promised, "promised at the start"],
              [r.added, "added"],
              [r.removed, "removed"],
              [r.shipped, "shipped"],
              [
                r.moved,
                r.next ? `moved to ${r.next}` : "moved to the next sprint",
              ],
            ] as const)
          ).map(([n, t]) => (
            <div key={t}>
              <b>{n}</b>
              <span>{t}</span>
            </div>
          ))}
        </div>
      ) : (
        <GroupBar counts={h.counts} />
      )}
      {warn ? (
        <div className="sz-warn" role="status">
          <span>
            <b>
              {warn.shipped} of {warn.of} shipped
            </b>{" "}
            while a draft. {warn.left}
          </span>
          <span className="sp" />
          {m.moves.includes("close") ? (
            <button
              type="button"
              className="btn sm"
              disabled={w.busy}
              onClick={() =>
                void w.run("POST", `/api/v1/items/${encodeURIComponent(m.key)}/move`, { to: "closed" })
              }
            >
              Close it
            </button>
          ) : null}
          <button type="button" className="sz-x" aria-label="Hide this" onClick={() => setHid(true)}>
            ✕
          </button>
        </div>
      ) : null}
      {m.goal && m.state === "draft" ? (
        <div className="goal">Goal: {m.goal}</div>
      ) : null}
      {acts.length ? <div className="acts">{acts}</div> : null}
      <WriteError text={w.error} />
    </div>
  );
}

/** The sprint's zoom: what Orchestrate mounts for a plan, below its level lines, with its sheet in the tray's place. */
export function SprintZoom({
  plan: m,
  ask,
  sheet,
}: {
  readonly plan: Plan;
  readonly ask: AskSheet;
  /** The move sheet, when the page draws it under the header. */
  readonly sheet?: ReactNode;
}) {
  return (
    <div className="sz">
      <Head m={m} sheet={ask} />
      {sheet}
      {m.state === "draft" ? (
        <SprintBoard m={m} />
      ) : m.state === "running" ? (
        <SprintConsole m={m} />
      ) : (
        <SprintReview m={m} />
      )}
    </div>
  );
}

/** A plan's page outside Orchestrate draws the same zoom, and Orchestrate's one move sheet under its header. */
export function SprintPage({ view }: { readonly view: Plan }) {
  const [kind, setKind] = useState<SheetKind | null>(null);
  return (
    <SprintZoom
      plan={view}
      ask={setKind}
      sheet={kind ? <SheetAt key={kind} board={view.board} ask={{ kind, on: "sprint", key: view.key }} close={() => setKind(null)} /> : null}
    />
  );
}
