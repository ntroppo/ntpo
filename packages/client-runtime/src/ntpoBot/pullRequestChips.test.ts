import { describe, expect, it } from "vite-plus/test";

import { ntpoBotRowPullRequests } from "./pullRequestChips.ts";

const pullRequests = [
  { repository: "ntroppo/ntpo", number: 42, state: "open", watching: true },
  { repository: "ntroppo/ntpo", number: 40, watching: false },
  { repository: "ntroppo/ntpo", number: 39, state: "merged", watching: false },
] as const;

describe("ntpoBotRowPullRequests", () => {
  it("names each pull request's state in words, shows the repository only across repositories, and counts what it hides", () => {
    expect(ntpoBotRowPullRequests({}, 2)).toEqual({ chips: [], more: 0, moreLabel: null });

    const oneRepository = ntpoBotRowPullRequests({ pullRequests, pullRequestsOmitted: 2 }, 1);
    expect(oneRepository.chips).toEqual([
      {
        key: "ntroppo/ntpo#42",
        number: 42,
        state: "open",
        text: "#42",
        stateLabel: "Open",
        accessibleName: "Pull request ntroppo/ntpo#42, open",
      },
    ]);
    expect(oneRepository.more).toBe(4);
    expect(oneRepository.moreLabel).toBe("+4 more");

    const all = ntpoBotRowPullRequests({ pullRequests }, 3);
    expect(all.chips.map((chip) => [chip.text, chip.stateLabel, chip.accessibleName])).toEqual([
      ["#42", "Open", "Pull request ntroppo/ntpo#42, open"],
      ["#40", "State unknown", "Pull request ntroppo/ntpo#40, state unknown"],
      ["#39", "Merged", "Pull request ntroppo/ntpo#39, merged"],
    ]);
    expect(all.moreLabel).toBeNull();

    const spanning = ntpoBotRowPullRequests(
      {
        pullRequests: [
          ...pullRequests.slice(0, 1),
          { repository: "ntroppo/docs", number: 7, state: "closed", watching: false },
        ],
      },
      2,
    );
    expect(spanning.chips.map((chip) => [chip.text, chip.state, chip.accessibleName])).toEqual([
      ["ntpo#42", "open", "Pull request ntroppo/ntpo#42, open"],
      ["docs#7", "closed", "Pull request ntroppo/docs#7, closed"],
    ]);
    expect(spanning.more).toBe(0);
  });

  it("names the full repository when two of a row's repositories share a short name", () => {
    const row = {
      pullRequests: [
        { repository: "alpha/app", number: 42, state: "open", watching: false },
        { repository: "beta/app", number: 42, state: "merged", watching: false },
        { repository: "ntroppo/ntpo", number: 7, watching: false },
      ],
      pullRequestsOmitted: 1,
    } as const;
    expect(ntpoBotRowPullRequests(row, 3).chips.map((chip) => chip.text)).toEqual([
      "alpha/app#42",
      "beta/app#42",
      "ntpo#7",
    ]);
    expect(ntpoBotRowPullRequests(row, 0)).toEqual({ chips: [], more: 4, moreLabel: "+4 more" });
    expect(ntpoBotRowPullRequests(row, 10).chips).toHaveLength(3);
    expect(ntpoBotRowPullRequests(row, 10).more).toBe(1);
    expect(ntpoBotRowPullRequests({ pullRequests: [] }, 2)).toEqual({
      chips: [],
      more: 0,
      moreLabel: null,
    });
  });
});
