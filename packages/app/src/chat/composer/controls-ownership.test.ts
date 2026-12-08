// upstream: t3code apps/web/src/components/chat/composerControlsOwnership.test.ts@5860bfcc94085d5f1496f85ad251960f8606aa6e
import { describe, expect, test } from "bun:test";

import { resolveComposerControlsOwnership } from "./controls-ownership.ts";

const base = {
  matchesDefault: true,
  collapsed: false,
  measuredHiddenBlockCount: 0,
};

describe("resolveComposerControlsOwnership", () => {
  test("shows a labelled chip that owns composer.mode when the mode differs", () => {
    const result = resolveComposerControlsOwnership({ ...base, matchesDefault: false });
    expect(result).toMatchObject({
      accessDisplay: "label",
      showModeBlock: true,
      pickerOwnsModeShortcut: false,
    });
  });
});
