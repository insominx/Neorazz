import { columnsLook } from "@razzia/web/features/wall/looks/columns"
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

const GROUPS = ["Pace", "Projects", "Feedback"]

const setup = (options: LookOptions = {}) => {
  const setUp = mountTestLook(columnsLook, { groups: GROUPS, ...options })

  mounted = setUp.look

  return setUp
}

const column = (key: string) =>
  document.querySelector<HTMLElement>(`[data-wall-column="${key}"]`)

const countOf = (key: string) =>
  column(key)?.querySelector(".wall-cols-count > :last-child")?.textContent

const shown = (key: string) =>
  [
    ...(column(key)?.querySelectorAll<HTMLElement>(
      "[data-wall-card]:not(.wall-cols-off)",
    ) ?? []),
  ].map((node) => node.dataset.wallCard)

describe("the columns look", () => {
  beforeEach(() => {
    installLookStubs()
  })

  afterEach(() => {
    mounted?.destroy()
    mounted = null
    vi.restoreAllMocks()
    removeLookStubs()
  })

  it("puts each idea in its group's column, and counts them", () => {
    const { look } = setup()

    look.add(card("c1", { n: 1, group: 0 }), true)
    look.add(card("c2", { n: 2, group: 1, name: "Ada" }), true)
    look.add(card("c3", { n: 3, group: 1 }), true)

    expect(column("1")).toHaveTextContent("Projects")
    expect(column("1")?.style.getPropertyValue("--c")).toBe(
      "var(--rz-answer-b)",
    )
    expect(shown("1")).toEqual(["c2", "c3"])
    expect(countOf("1")).toBe("2")
    expect(countOf("0")).toBe("1")
    expect(countOf("2")).toBe("0")
    expect(cardNodeOf("c2")).toHaveTextContent("More labs — Ada")
  })

  it("opens a lane for ideas without a group only while there are some", () => {
    const { look } = setup({ reduced: true })

    expect(column("none")).toBeNull()

    look.add(card("c1"), true)
    expect(column("none")).toHaveTextContent("No group")
    expect(shown("none")).toEqual(["c1"])

    look.remove("c1")
    expect(column("none")).toBeNull()
  })

  it("drops a new idea in from the top, and counts it when it lands", () => {
    const { look } = setup()

    look.add(card("c1", { group: 0 }), false)

    expect(cardNodeOf("c1").style.transform).toBe("translateY(-4.00px)")
    expect(countOf("0")).toBe("0")

    runFrames(2000)
    expect(cardNodeOf("c1").style.transform).toBe("translateY(760.00px)")
    expect(countOf("0")).toBe("1")
    expect(pendingFrames()).toBe(0)
  })

  it("says where a new idea will rest while it is still falling", () => {
    const { look } = setup()

    look.add(card("c1", { group: 1 }), false)

    const falling = look.place("c1")
    const stackY = document
      .querySelector<HTMLElement>(".wall-cols")
      ?.style.getPropertyValue("--stack-y")

    expect(cardNodeOf("c1").style.transform).toBe("translateY(-4.00px)")
    expect(falling).toEqual({
      left: Number.parseFloat(column("1")?.style.left ?? ""),
      top: Number.parseFloat(stackY ?? "") + 760,
      width: Number.parseFloat(column("1")?.style.width ?? ""),
      height: 0,
      font: 28,
    })

    runFrames(2000)

    expect(look.place("c1")).toEqual(falling)
    expect(look.place("c2")).toBeNull()
  })

  it("keeps every idea whole, turning a full column's pages", () => {
    // Each card 100 px tall: seven fit between the mouth and the floor.
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100)

    const { look } = setup({ reduced: true })

    for (let n = 1; n <= 10; n += 1) {
      look.add(card(`c${n}`, { n, group: 0 }), true)
    }

    expect(shown("0")).toEqual(["c4", "c5", "c6", "c7", "c8", "c9", "c10"])
    expect(column("0")?.querySelector(".wall-cols-pager")).toHaveTextContent(
      "1 / 2",
    )
    expect(countOf("0")).toBe("10")

    vi.advanceTimersByTime(12_000)
    expect(shown("0")).toEqual(["c1", "c2", "c3"])
    expect(column("0")?.querySelector(".wall-cols-pager")).toHaveTextContent(
      "2 / 2",
    )

    // A new idea brings the column back to its newest page.
    look.add(card("c11", { n: 11, group: 0 }), true)
    expect(shown("0")).toEqual(["c5", "c6", "c7", "c8", "c9", "c10", "c11"])
  })

  it("sinks the oldest idea of a full column through the floor as a new one drops in", () => {
    vi.spyOn(HTMLElement.prototype, "offsetHeight", "get").mockReturnValue(100)

    const { look } = setup()

    for (let n = 1; n <= 7; n += 1) {
      look.add(card(`c${n}`, { n, group: 0 }), true)
    }

    look.add(card("c8", { n: 8, group: 0 }), false)
    expect(shown("0")).toContain("c1")

    runFrames(2000)
    expect(shown("0")).toEqual(["c2", "c3", "c4", "c5", "c6", "c7", "c8"])
    expect(countOf("0")).toBe("8")
  })

  it("asks to remove an idea from its control, and to lift it out from the card", () => {
    const { look, requestRemove, requestPin } = setup()

    look.add(card("c1", { group: 0 }), true)

    const remove =
      cardNodeOf("c1").querySelector<HTMLButtonElement>("[data-wall-remove]")

    expect(remove).toHaveAccessibleName("Remove this idea")
    remove?.click()
    cardNodeOf("c1").click()

    expect(requestRemove).toHaveBeenCalledWith("c1")
    expect(requestPin).toHaveBeenCalledTimes(1)
    expect(requestPin).toHaveBeenCalledWith("c1")
  })

  it("slides a removed idea out, then takes it away", () => {
    const { look } = setup()

    look.add(card("c1", { group: 0 }), true)
    look.remove("c1")

    expect(countOf("0")).toBe("0")

    vi.advanceTimersByTime(420)
    expect(cardNode("c1")).toBeNull()
  })

  it("lifts a pinned idea out in front of the wall, and puts it back", () => {
    const { look, requestPin } = setup()

    look.add(card("c1", { group: 1 }), true)
    look.pin("c1")

    const big = document.querySelector<HTMLElement>("[data-wall-pinned]")

    expect(big).toHaveAttribute("data-wall-pinned", "c1")
    expect(big).toHaveTextContent("More labs")
    expect(big?.querySelector(".wall-cols-big-label")).toHaveTextContent(
      "Projects",
    )
    expect(cardNodeOf("c1").style.visibility).toBe("hidden")

    big?.click()
    expect(requestPin).toHaveBeenCalledWith(null)

    look.pin(null)
    expect(document.querySelector("[data-wall-pinned]")).toBeNull()

    vi.advanceTimersByTime(680)
    expect(document.querySelector(".wall-cols-big")).toBeNull()
    expect(cardNodeOf("c1").style.visibility).toBe("")
  })

  it("lights the column most ideas went to once the wall closes", () => {
    const { look } = setup()

    look.add(card("c1", { n: 1, group: 0 }), true)
    look.add(card("c2", { n: 2, group: 1 }), true)
    look.add(card("c3", { n: 3, group: 1 }), true)

    expect(column("1")).not.toHaveClass("wall-cols-lead")

    look.setClosed(true, 3)
    expect(column("1")).toHaveClass("wall-cols-lead")
    expect(column("0")).not.toHaveClass("wall-cols-lead")
  })

  it("keeps still when the screen asks for reduced motion", () => {
    const { look, root } = setup({ reduced: true })

    look.add(card("c1", { group: 0 }), false)

    expect(root.querySelector(".wall-cols")).toHaveClass("wall-cols-reduced")
    expect(countOf("0")).toBe("1")
    expect(pendingFrames()).toBe(0)
  })
})
