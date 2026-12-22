import {
  boardLook,
  cellsOf,
  wrapCells,
} from "@razzia/web/features/wall/looks/board"
import type { MountedLook } from "@razzia/web/features/wall/looks/kit"
import {
  card,
  cardNode,
  cardNodeOf,
  installLookStubs,
  type LookOptions,
  mountTestLook,
  pendingFrames,
  removeLookStubs,
  runFrames,
} from "@razzia/web/test/look-harness"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

let mounted: MountedLook | null = null

const setup = (options: LookOptions = {}) => {
  const setUp = mountTestLook(boardLook, options)

  mounted = setUp.look

  return setUp
}

// What a run of flaps shows, a blank flap as a space.
const flaps = (box: Element | null | undefined) =>
  [...(box?.querySelectorAll(":scope > .wall-board-f .wall-board-ch") ?? [])]
    .map((letter) => letter.textContent.padEnd(1, " "))
    .join("")

const rows = () => [
  ...document.querySelectorAll<HTMLElement>(".wall-board-row"),
]

const shownIds = () =>
  rows()
    .map((row) => row.dataset.wallCard)
    .filter(Boolean)

const fieldText = (field: Element | undefined) =>
  [...(field?.querySelectorAll(".wall-board-ch") ?? [])]
    .map((letter) => letter.textContent.padEnd(1, " "))
    .join("")
    .trim()

// An idea too long for one row: a row holds any 60 letters, but a wide letter
// (Japanese, an emoji) takes two flaps. With its spaces this needs 69.
const LONG =
  "日本語のアイデア 毎週のラボを短くして 最初にデモを見せて 最後にクイズ"

// The title's flaps, the count and the closed sign are the layer's own
// fields; the count is the last of them and the sign the one before.
const topFields = () => [
  ...document.querySelectorAll(".wall-board > .wall-board-f"),
]

describe("the Departure board look", () => {
  beforeEach(() => {
    installLookStubs()
  })

  afterEach(() => {
    mounted?.destroy()
    mounted = null
    removeLookStubs()
  })

  it("prints the prompt in big flaps", () => {
    setup()

    expect(
      fieldText(document.querySelector(".wall-board-title") ?? undefined),
    ).toBe("One change to this course?")
  })

  it("shows each idea on a row: the idea, who sent it, its group and its time", () => {
    const { look } = setup()

    look.add(card("c1", { group: 1, name: "Ada" }), true)

    const row = cardNodeOf("c1")
    const shown = flaps(row)

    expect(shown.startsWith("More labs ")).toBe(true)
    expect(shown).toContain("Ada")
    expect(shown).toContain("LATER")
    expect(shown.trimEnd().endsWith("10:42")).toBe(true)
    expect(row.querySelector(".wall-board-reader")).toHaveTextContent(
      "More labs",
    )
  })

  it("has no group column when the wall has no groups, and gives its ideas the room", () => {
    const grouped = setup()
    const labels = () =>
      [...document.querySelectorAll(".wall-board-label")].map(
        (label) => label.textContent,
      )
    const ideaWidth = () =>
      rows()[0].querySelectorAll(":scope > .wall-board-f")[0].children.length

    expect(labels()).toContain("Group")

    const withGroups = ideaWidth()

    grouped.look.destroy()
    setup({ groups: [] })

    expect(labels()).not.toContain("Group")
    expect(ideaWidth()).toBeGreaterThan(withGroups)
  })

  it("widens the group column for its labels while every idea keeps its row", () => {
    const { look } = setup({ groups: ["Time", "Not enough"] })

    look.add(card("c1", { group: 1, text: "x".repeat(60) }), true)

    expect(flaps(cardNodeOf("c1"))).toContain("NOT ENOUGH")
    expect(flaps(rows()[1]).trim()).toBe("")
    expect(document.querySelector(".wall-board-key")).toBeNull()
  })

  it("numbers labels too long for the column, and prints them whole in a key", () => {
    const { look } = setup({ groups: ["Not enough time", "Not enough money"] })

    look.add(card("c1", { n: 1, group: 0, text: "x".repeat(60) }), true)
    look.add(card("c2", { n: 2, group: 1 }), true)

    expect(flaps(cardNodeOf("c1"))).toContain("1 NOT ENO")
    expect(flaps(cardNodeOf("c2"))).toContain("2 NOT ENO")
    // The first idea still fits its row.
    expect(rows()[1]).toHaveAttribute("data-wall-card", "c2")

    const key = [...document.querySelectorAll(".wall-board-key span")]

    expect(key.map(({ textContent }) => textContent)).toEqual([
      "1 Not enough time",
      "2 Not enough money",
    ])

    look.pin("c2")
    runFrames(4000)
    expect(
      fieldText(
        document.querySelector(
          "[data-wall-pinned] > .wall-board-f:not(.wall-board-big-line)",
        ) ?? undefined,
      ),
    ).toBe("NOT ENOUGH MONEY")
  })

  it("carries an idea too long for its row on in the row below", () => {
    const { look } = setup()

    look.add(card("c1", { text: LONG }), true)

    const [first, second] = rows()

    expect(first).toHaveAttribute("data-wall-card", "c1")
    expect(second).not.toHaveAttribute("data-wall-card")
    // The idea's column on each row, without the blank second flap of each
    // wide letter.
    const idea = (row: Element | undefined) =>
      fieldText(row?.querySelector(".wall-board-f") ?? undefined).replace(
        /\s/gu,
        "",
      )

    expect(idea(second)).toBe("最後にクイズ")
    expect(`${idea(first)}${idea(second)}`).toBe(LONG.replace(/\s/gu, ""))
  })

  it("flips a new row's letters into place", () => {
    const { look } = setup()

    look.add(card("c1"), false)
    expect(flaps(cardNodeOf("c1")).trim()).toBe("")

    runFrames(4000)
    expect(flaps(cardNodeOf("c1")).startsWith("More labs ")).toBe(true)
    expect(pendingFrames()).toBe(0)
  })

  it("counts the ideas, and turns its closed sign when the wall closes", () => {
    const { look } = setup({ reduced: true })

    look.add(card("c1", { n: 1 }), true)
    look.add(card("c2", { n: 2 }), true)

    expect(fieldText(topFields().at(-1))).toBe("2 IDEAS")
    expect(fieldText(topFields().at(-2))).toBe("")

    look.setClosed(true, 2)
    expect(fieldText(topFields().at(-2))).toBe("WALL CLOSED")
  })

  it("turns to the next page every 12 seconds past one board of ideas", () => {
    const { look } = setup({ reduced: true })
    const perPage = rows().length

    for (let n = 1; n <= perPage + 3; n += 1) {
      look.add(card(`c${n}`, { n }), true)
    }

    expect(shownIds()).toHaveLength(perPage)
    expect(shownIds().at(0)).toBe("c1")
    expect(document.querySelector(".wall-board-pager")).toHaveTextContent(
      "1 / 2",
    )

    vi.advanceTimersByTime(12_000)
    expect(shownIds()).toEqual([
      `c${perPage + 1}`,
      `c${perPage + 2}`,
      `c${perPage + 3}`,
    ])

    vi.advanceTimersByTime(12_000)
    expect(shownIds().at(0)).toBe("c1")
  })

  it("says where a new idea's words rest: the idea field of its rows", () => {
    const { look } = setup()

    look.add(card("c1"), true)
    look.add(card("c2", { n: 2, text: LONG }), false)

    const first = cardNodeOf("c2")
    const idea = document.querySelector<HTMLElement>(".wall-board-label")

    // The Japanese idea needs 69 flaps: two rows, from its first one down.
    expect(look.place("c2")).toEqual({
      left: Number.parseFloat(idea?.style.left ?? ""),
      top: Number.parseFloat(first.style.top),
      width: expect.any(Number) as number,
      height: 2 * 34 + 2,
      font: 28,
    })
    expect(look.place("c3")).toBeNull()
  })

  it("turns to a new idea that lands on another page", () => {
    const { look } = setup({ reduced: true })
    const perPage = rows().length

    for (let n = 1; n <= perPage; n += 1) {
      look.add(card(`c${n}`, { n }), true)
    }

    look.add(card("next", { n: perPage + 1 }), false)
    expect(shownIds()).toEqual(["next"])
  })

  it("moves every row below a removed idea up", () => {
    const { look } = setup({ reduced: true })

    look.add(card("c1", { n: 1 }), true)
    look.add(card("c2", { n: 2 }), true)
    look.add(card("c3", { n: 3 }), true)
    look.remove("c1")

    expect(shownIds()).toEqual(["c2", "c3"])
    expect(cardNode("c1")).toBeNull()
    expect(fieldText(topFields().at(-1))).toBe("2 IDEAS")
  })

  it("asks to remove an idea from its row's control, and to enlarge it from any of its rows", () => {
    const { look, requestRemove, requestPin } = setup()

    look.add(card("c1", { text: LONG }), true)

    const remove =
      cardNodeOf("c1").querySelector<HTMLButtonElement>("[data-wall-remove]")

    expect(remove).toHaveAccessibleName("Remove this idea")
    remove?.click()
    rows().at(1)?.click()

    expect(requestRemove).toHaveBeenCalledWith("c1")
    expect(requestPin).toHaveBeenCalledTimes(1)
    expect(requestPin).toHaveBeenCalledWith("c1")
  })

  it("enlarges a pinned idea on a big flap display, and puts it back", () => {
    const { look, requestPin } = setup({ reduced: true })

    look.add(card("c1", { group: 0, name: "Ada" }), true)
    look.pin("c1")

    const big = document.querySelector<HTMLElement>("[data-wall-pinned]")
    const lines = [...(big?.querySelectorAll(".wall-board-big-line") ?? [])]

    expect(big).toHaveAttribute("data-wall-pinned", "c1")
    expect(lines.map(fieldText)).toEqual(["More labs"])
    expect(
      fieldText(
        big?.querySelector(
          ":scope > .wall-board-f:not(.wall-board-big-line)",
        ) ?? undefined,
      ),
    ).toBe("NOW")

    big?.click()
    expect(requestPin).toHaveBeenCalledWith(null)

    look.pin(null)
    expect(document.querySelector("[data-wall-pinned]")).toBeNull()
    expect(document.querySelector(".wall-board-big")).toBeNull()
  })

  it("spans a wide letter across two flaps", () => {
    const { look } = setup({ reduced: true })

    look.add(card("c1", { text: "日本語 OK" }), true)

    const wide = cardNodeOf("c1").querySelectorAll(".wall-board-wide")

    expect(wide).toHaveLength(3)
    expect(flaps(cardNodeOf("c1")).startsWith("日 本 語  OK")).toBe(true)
  })

  it("keeps still when the screen asks for reduced motion", () => {
    const { look, root } = setup({ reduced: true })

    look.add(card("c1"), false)

    expect(root.querySelector(".wall-board")).toHaveClass("wall-board-reduced")
    expect(flaps(cardNodeOf("c1")).startsWith("More labs ")).toBe(true)
    expect(pendingFrames()).toBe(0)
  })
})

describe("the board's flaps", () => {
  it("gives a wide letter two flaps, and a skin-toned emoji one letter", () => {
    expect(cellsOf("Go 👍🏽 日")).toEqual([
      "G",
      "o",
      " ",
      "👍🏽",
      "\u0000",
      " ",
      "日",
      "\u0000",
    ])
  })

  it("wraps at spaces, line by line", () => {
    const lines = wrapCells(cellsOf("one two three four"), [9, 5]).map((line) =>
      line.join(""),
    )

    expect(lines).toEqual(["one two", "three", "four"])
  })

  it("cuts a word longer than a line, never inside a wide letter", () => {
    expect(
      wrapCells(cellsOf("abcdefgh"), [3]).map((line) => line.join("")),
    ).toEqual(["abc", "def", "gh"])
    expect(
      wrapCells(cellsOf("日本語"), [3]).map((line) => line.length),
    ).toEqual([2, 2, 2])
  })
})
