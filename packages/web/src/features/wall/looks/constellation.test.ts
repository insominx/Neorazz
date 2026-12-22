import { constellationLook } from "@razzia/web/features/wall/looks/constellation"
import type { MountedLook } from "@razzia/web/features/wall/looks/kit"
import {
  card,
  cardNode,
  cardNodeOf,
  finishAnimations,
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
  const setUp = mountTestLook(constellationLook, options)

  mounted = setUp.look

  return setUp
}

const lines = () => document.querySelectorAll(".wall-stars-lines line")

const name = (label: string) =>
  [...document.querySelectorAll(".wall-stars-name")].find(
    (node) => node.textContent === label,
  )

interface Spot {
  x: number
  y: number
}

const spotOf = (id: string): Spot => {
  const star = cardNodeOf(id).querySelector<HTMLElement>(".wall-stars-star")

  return {
    x: parseFloat(star?.style.left ?? ""),
    y: parseFloat(star?.style.top ?? ""),
  }
}

const apart = (a: Spot, b: Spot) => Math.hypot(a.x - b.x, a.y - b.y)

// A line starts a little way out from its newer star, toward the older one.
const lineEnds = () =>
  [...lines()].map((line) => ({
    from: {
      x: Number(line.getAttribute("x1")),
      y: Number(line.getAttribute("y1")),
    },
    to: {
      x: Number(line.getAttribute("x2")),
      y: Number(line.getAttribute("y2")),
    },
  }))

const starTop = (id: string) =>
  parseFloat(
    cardNodeOf(id).querySelector<HTMLElement>(".wall-stars-star")?.style.top ??
      "",
  )

describe("the Constellation look", () => {
  beforeEach(() => {
    installLookStubs()
  })

  afterEach(() => {
    mounted?.destroy()
    mounted = null
    removeLookStubs()
  })

  it("draws each idea as a star with its words, in its group's colour", () => {
    const { look } = setup()

    look.add(card("c1", { group: 1, name: "Ada" }), true)

    const star = cardNodeOf("c1")

    expect(star.style.getPropertyValue("--star")).toBe("var(--rz-answer-b)")
    expect(star.querySelector(".wall-stars-label")).toHaveTextContent(
      "More labs — Ada",
    )
    // Where the spotlight hands the words over.
    expect(star.querySelector("[data-wall-text]")).toHaveClass(
      "wall-stars-label",
    )
    expect(name("Later")).toHaveClass("on")
    expect(name("Now")).not.toHaveClass("on")
  })

  it("joins each star to the one before it in its group", () => {
    const { look } = setup()

    look.add(card("c1", { n: 1, group: 0 }), true)
    look.add(card("c2", { n: 2, group: 0 }), true)
    look.add(card("c3", { n: 3, group: 1 }), true)
    look.add(card("c4", { n: 4, group: 0 }), true)

    expect(lines()).toHaveLength(2)

    look.remove("c2")
    vi.advanceTimersByTime(750)

    // The line closes up: c4 now joins c1.
    expect(lines()).toHaveLength(1)
    expect(cardNode("c2")).toBeNull()
  })

  it("draws one constellation, with no names, when the wall has no groups", () => {
    const { look } = setup({ groups: [] })

    look.add(card("c1", { n: 1 }), true)
    look.add(card("c2", { n: 2 }), true)
    look.add(card("c3", { n: 3 }), true)

    expect(lines()).toHaveLength(2)
    expect(document.querySelector(".wall-stars-name")).toBeNull()
    expect(cardNodeOf("c1").style.getPropertyValue("--star")).toBe(
      "var(--stars-neutral)",
    )
  })

  it("joins each star of the one constellation to the nearest star before it", () => {
    const { look } = setup({ groups: [] })
    const ids = ["c1", "c2", "c3", "c4", "c5", "c6", "c7"]

    for (const [index, id] of ids.entries()) {
      look.add(card(id, { n: index + 1 }), true)
    }

    const ends = lineEnds()

    expect(ends).toHaveLength(ids.length - 1)

    for (const [index, id] of ids.slice(1).entries()) {
      const star = spotOf(id)
      const closest = ids
        .slice(0, index + 1)
        .map(spotOf)
        .reduce((best, other) =>
          apart(other, star) < apart(best, star) ? other : best,
        )

      expect(
        ends.some(
          ({ from, to }) => apart(from, star) < 12 && apart(to, closest) < 12,
        ),
      ).toBe(true)
    }
  })

  it("keeps ideas sent without a group out of the constellations", () => {
    const { look } = setup()

    look.add(card("c1", { n: 1 }), true)
    look.add(card("c2", { n: 2 }), true)

    expect(lines()).toHaveLength(0)
    expect(cardNodeOf("c2").style.getPropertyValue("--star")).toBe(
      "var(--stars-neutral)",
    )
  })

  it("asks to remove an idea from its control, and to enlarge it from its star or its words", () => {
    const { look, requestRemove, requestPin } = setup()

    look.add(card("c1"), true)

    const remove =
      cardNodeOf("c1").querySelector<HTMLButtonElement>("[data-wall-remove]")

    expect(remove).toHaveAccessibleName("Remove this idea")
    remove?.click()
    cardNodeOf("c1").querySelector<HTMLElement>(".wall-stars-label")?.click()
    cardNodeOf("c1").querySelector<HTMLElement>(".wall-stars-core")?.click()

    expect(requestRemove).toHaveBeenCalledWith("c1")
    expect(requestPin).toHaveBeenCalledTimes(2)
    expect(requestPin).toHaveBeenCalledWith("c1")
  })

  it("flies a new idea in as a point of light, then lights its words", () => {
    const { look } = setup()

    look.add(card("c1", { group: 0 }), false)

    const star = cardNodeOf("c1")

    expect(star.querySelector(".wall-stars-star")).toHaveClass(
      "wall-stars-wait",
    )
    expect(star.querySelector(".wall-stars-label")).toHaveClass(
      "wall-stars-wait",
    )
    expect(document.querySelector(".wall-stars-comet")).not.toBeNull()

    runFrames(1100)
    expect(document.querySelector(".wall-stars-comet")).toBeNull()
    expect(star.querySelector(".wall-stars-star")).not.toHaveClass(
      "wall-stars-wait",
    )

    runFrames(400)
    expect(star.querySelector(".wall-stars-label")).not.toHaveClass(
      "wall-stars-wait",
    )
  })

  it("zooms toward a pinned star and enlarges its words, then puts them back", () => {
    const { look, requestPin } = setup()

    look.add(card("c1", { group: 0, name: "Ada" }), true)
    look.pin("c1")

    const big = document.querySelector<HTMLElement>("[data-wall-pinned]")

    expect(big).toHaveAttribute("data-wall-pinned", "c1")
    expect(big).toHaveTextContent("More labs — Ada")
    expect(
      document.querySelector<HTMLElement>(".wall-stars-cam")?.style.transform,
    ).toContain("scale(1.6)")
    expect(document.querySelector(".wall-stars-dim")).toHaveClass("on")

    big?.click()
    expect(requestPin).toHaveBeenCalledWith(null)

    look.pin(null)
    expect(document.querySelector("[data-wall-pinned]")).toBeNull()
    expect(document.querySelector(".wall-stars-dim")).not.toHaveClass("on")

    finishAnimations()
    expect(
      document.querySelector(".wall-stars-big:not(.wall-stars-measure)"),
    ).toBeNull()
  })

  it("fades a removed star out, then takes it away", () => {
    const { look } = setup()

    look.add(card("c1"), true)
    look.remove("c1")

    expect(cardNodeOf("c1")).toHaveClass("wall-stars-gone")

    vi.advanceTimersByTime(750)
    expect(cardNode("c1")).toBeNull()
  })

  it("keeps the newest 28 ideas, the oldest of each group making room", () => {
    const { look } = setup()

    for (let n = 1; n <= 28; n += 1) {
      look.add(card(`c${n}`, { n, group: n <= 20 ? 0 : 1 }), true)
    }

    expect(document.querySelectorAll("[data-wall-card]")).toHaveLength(28)

    // The oldest of its own group makes room.
    look.add(card("c29", { n: 29, group: 1 }), true)
    expect(cardNode("c21")).toBeNull()
    expect(cardNode("c1")).not.toBeNull()
    expect(cardNode("c29")).not.toBeNull()

    // No idea without a group is up, so the oldest of all makes room.
    look.add(card("c30", { n: 30 }), true)
    expect(cardNode("c1")).toBeNull()
    expect(document.querySelectorAll("[data-wall-card]")).toHaveLength(28)
  })

  const fill = (look: MountedLook, count: number) => {
    for (let n = 1; n <= count; n += 1) {
      look.add(card(`c${n}`, { n, group: 0 }), true)
    }
  }

  const drawnIds = () =>
    [...document.querySelectorAll<HTMLElement>("[data-wall-card]")]
      .filter((node) => !node.classList.contains("wall-stars-gone"))
      .map((node) => node.dataset.wallCard)

  it("never takes the enlarged idea down to make room", () => {
    const { look } = setup()

    fill(look, 28)
    look.pin("c1")
    look.add(card("c29", { n: 29, group: 0 }), true)

    expect(cardNode("c1")).not.toBeNull()
    expect(cardNode("c2")).toBeNull()
    expect(document.querySelector("[data-wall-pinned]")).toHaveAttribute(
      "data-wall-pinned",
      "c1",
    )
  })

  it("brings ideas that made room back, the newest first, when places free up", async () => {
    const { look } = setup()

    fill(look, 31)
    expect(drawnIds()).not.toContain("c3")

    look.remove("c10")
    look.remove("c11")
    await Promise.resolve()

    expect(drawnIds()).toHaveLength(28)
    expect(drawnIds()).toEqual(expect.arrayContaining(["c2", "c3"]))
    expect(drawnIds()).not.toContain("c1")

    // One removed while it had no place does not come back.
    look.remove("c1")
    look.remove("c12")
    await Promise.resolve()
    expect(drawnIds()).toHaveLength(27)
  })

  it("gives a changed idea the place it left, not an older one", async () => {
    const { look } = setup()

    fill(look, 29)
    look.remove("c15")
    look.add(card("c30", { n: 30, group: 0 }), false)
    await Promise.resolve()

    expect(drawnIds()).toHaveLength(28)
    expect(drawnIds()).toContain("c30")
    expect(drawnIds()).toContain("c2")
    expect(drawnIds()).not.toContain("c1")
  })

  it("shows an idea enlarged in another look, though it had no place here", () => {
    const { look } = setup()

    fill(look, 30)
    look.pin("c1")

    expect(document.querySelector("[data-wall-pinned]")).toHaveAttribute(
      "data-wall-pinned",
      "c1",
    )
    expect(drawnIds()).toHaveLength(28)
  })

  it("moves the rows down under a taller heading", () => {
    const { look } = setup({ groups: [] })

    look.add(card("c1"), true)

    const under = starTop("c1")

    mounted?.destroy()
    document.body.replaceChildren()
    setup({ groups: [], top: 232 }).look.add(card("c1"), true)

    // The middle row, halfway between the first row's 60 px and the last
    // row's none.
    expect(starTop("c1") - under).toBe(30)
  })

  it("keeps still when the screen asks for reduced motion", () => {
    const { look, root } = setup({ reduced: true })

    look.add(card("c1", { group: 0 }), false)

    expect(root.querySelector(".wall-stars")).toHaveClass("wall-stars-still")
    expect(cardNodeOf("c1").querySelector(".wall-stars-label")).not.toHaveClass(
      "wall-stars-wait",
    )
    expect(document.querySelector(".wall-stars-comet")).toBeNull()
    expect(pendingFrames()).toBe(0)
  })
})
