// upstream: t3code apps/web/src/components/backgroundThreadAnnouncement.test.ts@6242f8283bcbffb3e0535547093687cd05c75127
import { describe, expect, it } from "bun:test";

import {
  type BackgroundThreadMemory,
  type BackgroundThreadSnapshot,
  backgroundSnapshot,
  nextBackgroundThreadAnnouncement,
} from "./background-announcement.ts";

const firstRun = "run-1";
const secondRun = "run-2";

function thread(
  key: string,
  title: string,
  state: Partial<Omit<BackgroundThreadSnapshot, "key" | "title">> = {},
): BackgroundThreadSnapshot {
  return {
    key,
    title,
    request: null,
    requestId: null,
    runId: firstRun,
    runStatus: "running",
    activeRunId: null,
    snoozed: false,
    ...state,
  };
}
const login = (state?: Partial<BackgroundThreadSnapshot>) =>
  thread("env:login", "Fix login redirect", state);
const docs = (state?: Partial<BackgroundThreadSnapshot>) =>
  thread("env:docs", "Update docs", state);

function speak(
  frames: ReadonlyArray<{
    readonly threads: ReadonlyArray<BackgroundThreadSnapshot>;
    readonly open?: string;
  }>,
) {
  let memory: BackgroundThreadMemory = new Map();
  const spoken: string[] = [];
  for (const frame of frames) {
    const result = nextBackgroundThreadAnnouncement(memory, frame.threads, frame.open ?? null);
    memory = result.memory;
    if (result.announcement !== null) spoken.push(result.announcement);
  }
  return spoken;
}

describe("nextBackgroundThreadAnnouncement", () => {
  it("names the thread with the same words the open thread uses", () => {
    expect(
      speak([
        { threads: [login()] },
        { threads: [login({ request: "approval" })] },
        { threads: [login()] },
        { threads: [login({ request: "input" })] },
        { threads: [login({ runStatus: "completed" })] },
        { threads: [login({ runId: secondRun, runStatus: "failed" })] },
        { threads: [login({ runId: "run-3", runStatus: "interrupted" })] },
      ]),
    ).toEqual([
      "Needs approval: Fix login redirect",
      "Needs your input: Fix login redirect",
      "Done: Fix login redirect",
      "Failed: Fix login redirect",
      "Stopped: Fix login redirect",
    ]);
  });

  it("announces each run's ending once", () => {
    expect(
      speak([
        { threads: [login()] },
        { threads: [login({ runStatus: "completed" })] },
        // Marking the thread unread or renaming it changes nothing about the run.
        { threads: [login({ runStatus: "completed", title: "Fix the login redirect" })] },
        // The next run can finish between two updates, so it never looks busy here.
        { threads: [login({ runId: secondRun, runStatus: "completed" })] },
        { threads: [login({ runId: "run-3", runStatus: "rolled_back" })] },
      ]),
    ).toEqual(["Done: Fix login redirect", "Done: Fix login redirect"]);
  });

  it("stays quiet for threads it sees for the first time, like on launch or reconnect", () => {
    expect(
      speak([
        { threads: [login({ runStatus: "completed" }), docs({ request: "approval" })] },
        { threads: [login({ runStatus: "completed" }), docs({ request: "approval" })] },
        // The environment drops out while it resyncs, then comes back changed.
        { threads: [] },
        {
          threads: [
            login({ runId: secondRun, runStatus: "failed" }),
            docs({ runStatus: "completed" }),
          ],
        },
      ]),
    ).toEqual([]);
  });
});

describe("backgroundSnapshot", () => {
  const now = "2026-01-01T12:00:00.000Z";
  const shop = { id: "shop", title: "Draw the shop", model: "harbor-large", mode: "default", createdAt: now, updatedAt: now, seq: 1 } as const;

  it("reads a wait as a request named by when it began, and an ended turn as a run named by when it ended", () => {
    expect(
      speak([
        { threads: [backgroundSnapshot({ ...shop, state: "working", sentAt: "a" }, now)] },
        { threads: [backgroundSnapshot({ ...shop, state: "waiting", stateAt: "b" }, now)] },
        { threads: [backgroundSnapshot({ ...shop, state: "done", stateAt: "c" }, now)] },
        { threads: [backgroundSnapshot({ ...shop, state: "done", stateAt: "c", title: "The shop" }, now)] },
        { threads: [backgroundSnapshot({ ...shop, state: "failed", stateAt: "d" }, now)] },
      ]),
    ).toEqual(["Needs your input: Draw the shop", "Done: Draw the shop", "Failed: Draw the shop"]);
  });
});
