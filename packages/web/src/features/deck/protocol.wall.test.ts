import {
  BRIDGE_ERROR_CODES,
  COMMAND_TYPES,
  isPollCommand,
  isPollStart,
  isRoundCommand,
  isWallCommand,
  isWallStart,
  parseDeckCommand,
} from "@razzia/web/features/deck/protocol"
import { describe, expect, it } from "vitest"

const envelope = { source: "neorazz-embed", v: 1 }

const wall = {
  id: "one-change",
  prompt: "One thing you would change?",
}

describe("the idea wall's commands", () => {
  it("reads a start with its definition, with or without a look and groups", () => {
    expect(parseDeckCommand({ ...envelope, type: "startWall", wall })).toEqual({
      ...envelope,
      type: "startWall",
      wall,
    })
    expect(
      parseDeckCommand({
        ...envelope,
        type: "startWall",
        wall: { ...wall, look: "board", groups: ["Time", "Money"] },
      }),
    ).toMatchObject({ wall: { look: "board", groups: ["Time", "Money"] } })
  })

  // The server decides what a look it does not draw means (the default), so
  // a deck written for a later host still opens a wall here.
  it("reads a look this build does not know, for the server to settle", () => {
    expect(
      parseDeckCommand({
        ...envelope,
        type: "startWall",
        wall: { ...wall, look: "word-cloud" },
      }),
    ).toMatchObject({ wall: { look: "word-cloud" } })
    expect(
      parseDeckCommand({ ...envelope, type: "wallView", look: "word-cloud" }),
    ).toMatchObject({ look: "word-cloud" })
  })

  it("reads a close and a dismiss, named or not", () => {
    expect(parseDeckCommand({ ...envelope, type: "closeWall" })).toEqual({
      ...envelope,
      type: "closeWall",
    })
    expect(
      parseDeckCommand({
        ...envelope,
        type: "dismissWall",
        wallId: "one-change",
        gameId: "g-1",
      }),
    ).toEqual({
      ...envelope,
      type: "dismissWall",
      wallId: "one-change",
      gameId: "g-1",
    })
  })

  it("reads the live switch with either field alone, or both", () => {
    expect(
      parseDeckCommand({ ...envelope, type: "wallView", look: "feed" }),
    ).toEqual({ ...envelope, type: "wallView", look: "feed" })
    expect(
      parseDeckCommand({ ...envelope, type: "wallView", spotlight: true }),
    ).toEqual({ ...envelope, type: "wallView", spotlight: true })
    expect(
      parseDeckCommand({
        ...envelope,
        type: "wallView",
        look: "board",
        spotlight: false,
      }),
    ).toMatchObject({ look: "board", spotlight: false })
  })

  it("reads a wall shown again, and its end", () => {
    expect(
      parseDeckCommand({ ...envelope, type: "reviewWall", id: "one-change" }),
    ).toEqual({ ...envelope, type: "reviewWall", id: "one-change" })
    expect(
      parseDeckCommand({ ...envelope, type: "reviewWall", id: null }),
    ).toEqual({ ...envelope, type: "reviewWall", id: null })
  })

  it.each([
    ["no definition", { type: "startWall" }],
    ["a definition that is a string", { type: "startWall", wall: "x" }],
    ["an id that is a number", { type: "startWall", wall: { ...wall, id: 1 } }],
    [
      "a prompt that is not text",
      { type: "startWall", wall: { ...wall, prompt: null } },
    ],
    [
      "a look that is not text",
      { type: "startWall", wall: { ...wall, look: 2 } },
    ],
    [
      "groups that are not a list",
      { type: "startWall", wall: { ...wall, groups: "ab" } },
    ],
    [
      "groups that are not text",
      { type: "startWall", wall: { ...wall, groups: [1, 2] } },
    ],
    [
      "a very long list of groups",
      {
        type: "startWall",
        wall: { ...wall, groups: Array.from({ length: 21 }, () => "g") },
      },
    ],
    ["a spotlight that is not a switch", { type: "wallView", spotlight: 1 }],
    ["a look that is far too long", { type: "wallView", look: "x".repeat(65) }],
    ["a review with no id", { type: "reviewWall" }],
    ["a close naming a number", { type: "closeWall", wallId: 3 }],
  ])("drops %s", (_name, body) => {
    expect(parseDeckCommand({ ...envelope, ...body })).toBeNull()
  })

  it("tells a malformed start from other messages, so only it is answered", () => {
    expect(isWallStart({ ...envelope, type: "startWall", wall: "x" })).toBe(
      true,
    )
    expect(
      isWallStart({ source: "cst426-deck", v: 1, type: "startWall" }),
    ).toBe(true)
    expect(isWallStart({ ...envelope, type: "startPoll" })).toBe(false)
    expect(isPollStart({ ...envelope, type: "startWall" })).toBe(false)
    expect(isWallStart({ source: "someone", v: 1, type: "startWall" })).toBe(
      false,
    )
    expect(isWallStart({ ...envelope, v: 2, type: "startWall" })).toBe(false)
    expect(isWallStart(null)).toBe(false)
    expect(isWallStart("startWall")).toBe(false)
  })

  it("sorts the wall's commands from the poll's and the quiz's", () => {
    const of = (body: Record<string, unknown>) => {
      const command = parseDeckCommand({ ...envelope, ...body })

      if (!command) {
        throw new Error("not read")
      }

      return command
    }

    for (const command of [
      of({ type: "startWall", wall }),
      of({ type: "closeWall" }),
      of({ type: "dismissWall" }),
      of({ type: "wallView", look: "feed" }),
    ]) {
      expect(isWallCommand(command)).toBe(true)
      expect(isPollCommand(command)).toBe(false)
      expect(isRoundCommand(command)).toBe(false)
    }

    // Shown again on this page only, as `reviewPoll`: not sent to the room.
    expect(isWallCommand(of({ type: "reviewWall", id: null }))).toBe(false)
    expect(isWallCommand(of({ type: "closePoll" }))).toBe(false)
  })

  it("lists the commands and the error code", () => {
    expect(COMMAND_TYPES).toEqual(
      expect.arrayContaining([
        "startWall",
        "closeWall",
        "dismissWall",
        "wallView",
        "reviewWall",
      ]),
    )
    expect(BRIDGE_ERROR_CODES).toContain("wallInvalid")
  })
})
