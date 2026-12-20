import type { LectureState } from "@razzia/common/types/game"
import { STATUS } from "@razzia/common/types/game/status"
import type { WallHostView } from "@razzia/common/types/wall"
import {
  buildBridgeState,
  planRoundCommand,
  type StateInputs,
} from "@razzia/web/features/deck/plan"
import type { RoundCommand } from "@razzia/web/features/deck/protocol"
import { describe, expect, it } from "vitest"

const lecture = (overrides: Partial<LectureState> = {}): LectureState => ({
  inviteCode: "123456",
  total: 6,
  played: [0],
  current: 0,
  finished: false,
  ...overrides,
})

const inputs = (overrides: Partial<StateInputs> = {}): StateInputs => ({
  connected: true,
  loggedIn: true,
  pending: null,
  reattaching: false,
  attached: true,
  gameId: "g1",
  lecture: lecture(),
  status: { name: STATUS.SHOW_ROOM, data: { inviteCode: "123456" } },
  players: 3,
  visible: true,
  review: null,
  reviewable: [],
  ...overrides,
})

const hostView = (extra: Partial<WallHostView> = {}): WallHostView => ({
  id: "one-change",
  prompt: "A prompt only the room reads",
  groups: ["Label Alpha", "Label Beta"],
  phase: "open",
  look: "board",
  spotlight: true,
  pinned: "c2",
  cards: [
    {
      id: "c1",
      n: 1,
      text: "Answer number one",
      group: 0,
      name: "Alice",
      at: "2026-12-20T10:00:00.000Z",
    },
    {
      id: "c2",
      n: 2,
      text: "Answer number two",
      name: "Bobby",
      at: "2026-12-20T10:01:00.000Z",
    },
  ],
  ...extra,
})

describe("buildBridgeState and the idea wall", () => {
  it("reports no wall, no walls done and the looks it draws, by default", () => {
    expect(buildBridgeState(inputs())).toMatchObject({
      wall: null,
      wallsDone: [],
      reviewingWall: null,
      wallLooks: ["feed", "constellation", "columns", "board"],
    })
  })

  it("reports the wall on the stage as a count of answers", () => {
    expect(buildBridgeState(inputs({ wall: hostView() })).wall).toEqual({
      id: "one-change",
      phase: "open",
      look: "board",
      spotlight: true,
      cards: 2,
    })
  })

  it("never carries an answer, a name, a group's label or the prompt", () => {
    const state = JSON.stringify(
      buildBridgeState(
        inputs({
          wall: hostView({ phase: "closed" }),
          lecture: lecture({ wallsDone: [{ id: "one-change", cards: 2 }] }),
          wallReview: "one-change",
        }),
      ),
    )

    for (const secret of [
      "Answer number",
      "Alice",
      "Bobby",
      "Label Alpha",
      "A prompt only",
      "pinned",
    ]) {
      expect(state).not.toContain(secret)
    }
  })

  it("lists the walls that ran, field by field", () => {
    const extra = { id: "two", cards: 0, prompt: "leak?" }

    expect(
      buildBridgeState(
        inputs({
          lecture: lecture({
            wallsDone: [{ id: "one", cards: 4 }, extra],
          }),
        }),
      ).wallsDone,
    ).toEqual([
      { id: "one", cards: 4 },
      { id: "two", cards: 0 },
    ])
  })

  it("keeps the wall and the walls that ran to the room this page is attached to", () => {
    const state = buildBridgeState(
      inputs({
        attached: false,
        wall: hostView(),
        lecture: lecture({ wallsDone: [{ id: "one", cards: 4 }] }),
        wallReview: "one",
      }),
    )

    expect(state).toMatchObject({
      wall: null,
      wallsDone: [],
      reviewingWall: null,
      // What this host can draw does not depend on a room.
      wallLooks: ["feed", "constellation", "columns", "board"],
    })
  })

  it("reports the wall shown again", () => {
    expect(buildBridgeState(inputs({ wallReview: "one" })).reviewingWall).toBe(
      "one",
    )
  })
})

describe("planRoundCommand under an idea wall", () => {
  const between = { name: STATUS.SHOW_RESPONSES, data: {} }

  it.each<RoundCommand["type"]>(["play", "leaderboard", "finish"])(
    "refuses %s while a wall holds the room, open or closed",
    (type) => {
      const command = (
        type === "play" ? { type, question: 1 } : { type }
      ) as RoundCommand

      expect(
        planRoundCommand(command, {
          attached: true,
          lecture: lecture(),
          screen: between.name,
          wallShowing: true,
        }),
      ).toEqual({ kind: "ignore", reason: "busy" })
    },
  )

  it("runs them again once the wall is gone", () => {
    expect(
      planRoundCommand(
        { source: "neorazz-embed", v: 1, type: "play", question: 1 },
        {
          attached: true,
          lecture: lecture(),
          screen: between.name,
          wallShowing: false,
        },
      ),
    ).toEqual({ kind: "emit" })
  })
})
