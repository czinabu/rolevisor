import { describe, expect, it } from "vitest";
import { EMPTY_SEEN, VISIT_GAP_MS, recordSearch } from "./seenJobs";

const T0 = 1_800_000_000_000;
const DAY = 24 * 60 * 60 * 1000;

describe("recordSearch", () => {
  it("flags nothing on the first search but remembers the jobs", () => {
    const { next, newIds, first } = recordSearch(EMPTY_SEEN, ["a", "b"], T0);
    expect(first).toBe(true);
    expect(newIds.size).toBe(0);
    expect(Object.keys(next.seen)).toEqual(["a", "b"]);
  });

  it("flags jobs that appeared since the last visit", () => {
    const one = recordSearch(EMPTY_SEEN, ["a", "b"], T0).next;
    const two = recordSearch(one, ["a", "b", "c"], T0 + DAY);
    expect([...two.newIds]).toEqual(["c"]);
  });

  it("keeps new jobs flagged when the page is reopened soon after", () => {
    const one = recordSearch(EMPTY_SEEN, ["a"], T0).next;
    const two = recordSearch(one, ["a", "c"], T0 + DAY);
    const three = recordSearch(two.next, ["a", "c"], T0 + DAY + 60_000);
    expect([...three.newIds]).toEqual(["c"]);
  });

  it("stops flagging a job once a later visit has passed", () => {
    const one = recordSearch(EMPTY_SEEN, ["a"], T0).next;
    const two = recordSearch(one, ["a", "c"], T0 + DAY).next;
    const three = recordSearch(two, ["a", "c", "d"], T0 + DAY + VISIT_GAP_MS + 1);
    expect([...three.newIds]).toEqual(["d"]);
  });

  it("forgets jobs not seen for months", () => {
    const one = recordSearch(EMPTY_SEEN, ["old"], T0).next;
    const two = recordSearch(one, ["x"], T0 + 100 * DAY).next;
    expect(Object.keys(two.seen)).toEqual(["x"]);
  });
});
