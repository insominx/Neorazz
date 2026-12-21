import type { WallRecordWall } from "@razzia/common/types/wall"
import { wallsText, wallText } from "@razzia/web/features/wall/utils/wall-text"
import { describe, expect, it } from "vitest"

const wall = (extra: Partial<WallRecordWall> = {}): WallRecordWall => ({
  id: "ideas",
  prompt: "One change to this course?",
  groups: ["Now", "Later"],
  startedAt: "2026-12-20T10:00:00.000Z",
  closedAt: "2026-12-20T10:12:00.000Z",
  cards: [
    {
      id: "c1",
      text: "More labs",
      name: "Ana",
      group: 1,
      at: "2026-12-20T10:01:00.000Z",
    },
    { id: "c2", text: "Fewer quizzes", at: "2026-12-20T10:02:00.000Z" },
    {
      id: "c3",
      text: "Office hours",
      group: 0,
      at: "2026-12-20T10:03:00.000Z",
    },
    {
      id: "c4",
      text: "Slides first",
      name: "Ben",
      at: "2026-12-20T10:04:00.000Z",
    },
  ],
  ...extra,
})

describe("a kept wall as text", () => {
  it("is the prompt, then each idea in the order it came, with its name and group", () => {
    expect(wallText(wall())).toBe(
      [
        "One change to this course?",
        "",
        "- More labs (Ana, Later)",
        "- Fewer quizzes",
        "- Office hours (Now)",
        "- Slides first (Ben)",
      ].join("\n"),
    )
  })

  it("is the prompt alone when nobody sent an idea", () => {
    expect(wallText(wall({ cards: [] }))).toBe("One change to this course?")
  })

  it("puts a room's walls one after another under the room's line", () => {
    const second = wall({
      id: "next",
      prompt: "What next?",
      groups: [],
      cards: [],
    })

    expect(wallsText("CST 426 · Dec 20", [wall({ cards: [] }), second])).toBe(
      "CST 426 · Dec 20\n\nOne change to this course?\n\nWhat next?",
    )
  })
})
