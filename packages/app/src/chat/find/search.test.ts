// upstream: t3code packages/shared/src/threadSearch.test.ts@6242f8283bcbffb3e0535547093687cd05c75127
import { expect, it } from "bun:test";
import { findThreadSearchOccurrences } from "./search.ts";

it("finds non-overlapping occurrences without invalidating Unicode offsets", () => {
  expect(findThreadSearchOccurrences("Deploy the Deployment", "deploy")).toEqual([0, 11]);
  expect(findThreadSearchOccurrences("aaaa", "aa")).toEqual([0, 2]);
  expect(findThreadSearchOccurrences("İİİ needle", "needle")).toEqual([4]);
  expect(findThreadSearchOccurrences('Add "use client" at the top', "“use client”")).toEqual([4]);
  expect(findThreadSearchOccurrences("Add “use client” at the top", '"use client"')).toEqual([4]);
});
