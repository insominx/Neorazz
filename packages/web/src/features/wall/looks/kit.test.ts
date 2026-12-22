import {
  fit,
  hash,
  type LookModule,
  lookCardOf,
  lookGroupsOf,
  mountLook,
  onFrame,
  rng,
} from "@razzia/web/features/wall/looks/kit"
import { lookText } from "@razzia/web/test/look-harness"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The animation frames requested, run by hand.
let frames: FrameRequestCallback[] = []

const runFrame = (now: number) => {
  const due = frames

  frames = []

  for (const frame of due) {
    frame(now)
  }
}

const text = lookText

const mountWith = (module: LookModule, extra: object = {}) => {
  const stage = document.createElement("div")
  const root = document.createElement("div")

  stage.append(root)
  document.body.append(stage)

  return {
    root,
    look: mountLook({
      module,
      stage,
      root,
      top: 172,
      reduced: false,
      prompt: "One change to this course?",
      kicker: "Idea wall",
      limit: 60,
      groups: ["Now", "Later"],
      text,
      requestRemove: vi.fn(),
      requestPin: vi.fn(),
      ...extra,
    }),
  }
}

describe("the looks' kit", () => {
  beforeEach(() => {
    frames = []
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
      frames.push(frame)

      return frames.length
    })
  })

  afterEach(() => {
    // One last frame lets the shared loop see that nothing needs it.
    runFrame(0)
    vi.unstubAllGlobals()
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  it("gives the same layout for the same seed", () => {
    const first = rng(7)
    const again = rng(7)
    const values = [first(), first(), first()]

    expect([again(), again(), again()]).toEqual(values)
    expect(values.every((value) => value >= 0 && value < 1)).toBe(true)
    expect(rng(8)()).not.toBe(values[0])
  })

  it("hashes text as the lab did (FNV-1a)", () => {
    expect(hash("")).toBe(2_166_136_261)
    expect(hash("a")).toBe(0xe4_0c_29_2c)
  })

  it("finds the largest whole size at which the content fits its box", () => {
    const box = document.createElement("div")

    // Content twice as tall as its font; the box is 100 px tall.
    Object.defineProperty(box, "scrollHeight", {
      get: () => Number.parseInt(box.style.fontSize, 10) * 2,
    })
    Object.defineProperty(box, "clientHeight", { value: 100 })

    expect(fit(box, { min: 28, max: 96 })).toBe(50)
    expect(box.style.fontSize).toBe("50px")
    expect(fit(box, { min: 60, max: 96 })).toBe(60)
  })

  it("runs the frame loop only while a look needs it", () => {
    const seen: number[] = []
    const stop = onFrame((now) => {
      seen.push(now)
    })

    expect(frames).toHaveLength(1)
    runFrame(16)
    runFrame(32)
    expect(seen).toEqual([16, 32])

    stop()
    runFrame(48)
    expect(frames).toHaveLength(0)
    expect(seen).toEqual([16, 32])
  })

  it("prints each group in its answer colour, in order", () => {
    expect(lookGroupsOf(["Now", "Later", "Never", "Maybe"])).toEqual([
      { index: 0, label: "Now", color: "var(--rz-answer-a)" },
      { index: 1, label: "Later", color: "var(--rz-answer-b)" },
      { index: 2, label: "Never", color: "var(--rz-answer-c)" },
      { index: 3, label: "Maybe", color: "var(--rz-answer-d)" },
    ])
  })

  it("hands a look a card with no group and no name as nulls", () => {
    expect(
      lookCardOf({ id: "c1", n: 1, text: "More labs", at: "2026-12-20T10:00" }),
    ).toEqual({
      id: "c1",
      n: 1,
      text: "More labs",
      group: null,
      name: null,
      at: "2026-12-20T10:00",
    })
  })

  it("tells a look what the stage is showing", () => {
    const seen: unknown[] = []
    const { look } = mountWith({
      look: "feed",
      heading: "compact",
      ownClose: false,
      mount: (ctx) => ({
        setPresenter: () => {
          seen.push(["presenter", ctx.presenter])
        },
        setClosed: (_on, count) => {
          seen.push(["closed", ctx.closed, count])
        },
        add: (card) => {
          seen.push(["group", ctx.group(card.group)?.label ?? null])
        },
      }),
    })

    look.setPresenter(true)
    look.setClosed(true, 3)
    look.add({ id: "c1", n: 1, text: "x", group: 1, name: null, at: "" }, false)
    look.add(
      { id: "c2", n: 2, text: "y", group: null, name: null, at: "" },
      false,
    )

    expect(seen).toEqual([
      ["presenter", true],
      ["closed", true, 3],
      ["group", "Later"],
      ["group", null],
    ])
  })

  it("says where a card's node is on the slide, in the slide's pixels", () => {
    // A box on the screen: left, top, width, height.
    const rect = ([left, top, width, height]: readonly number[]) =>
      ({ left, top, width, height }) as DOMRect
    const { root, look } = mountWith({
      look: "feed",
      heading: "compact",
      ownClose: false,
      mount: (ctx) => ({
        add: (card) => {
          const node = ctx.el("div")

          node.dataset.wallCard = card.id
          ctx.root.append(node)
        },
      }),
    })
    const stage = root.parentElement

    if (!stage) {
      throw new Error("The layer has no stage.")
    }

    look.add(
      { id: "c1", n: 1, text: "x", group: null, name: null, at: "" },
      true,
    )
    look.add(
      { id: "c2", n: 2, text: "y", group: null, name: null, at: "" },
      true,
    )

    const [first] = root.querySelectorAll<HTMLElement>("[data-wall-card]")

    // The slide is shown at half size, 100 px in and 50 px down.
    stage.getBoundingClientRect = () => rect([100, 50, 960, 540])
    first.getBoundingClientRect = () => rect([300, 150, 480, 60])

    expect(look.place("c1")).toEqual({
      left: 400,
      top: 200,
      width: 960,
      height: 120,
    })
    // Drawn, but not laid out: no place to go to.
    expect(look.place("c2")).toBeNull()
    expect(look.place("c3")).toBeNull()
  })

  it("reads an idea's words, and their size, where the look marks them", () => {
    const rect = ([left, top, width, height]: readonly number[]) =>
      ({ left, top, width, height }) as DOMRect
    const { root, look } = mountWith({
      look: "constellation",
      heading: "none",
      ownClose: false,
      mount: (ctx) => ({
        add: (card) => {
          const node = ctx.el("div")
          const words = ctx.el("p", null, card.text)

          node.dataset.wallCard = card.id
          words.dataset.wallText = ""
          words.style.fontSize = "28px"
          node.append(words)
          ctx.root.append(node)
        },
      }),
    })
    const stage = root.parentElement
    const words = () => root.querySelector<HTMLElement>("[data-wall-text]")

    if (!stage) {
      throw new Error("The layer has no stage.")
    }

    look.add(
      { id: "c1", n: 1, text: "x", group: null, name: null, at: "" },
      true,
    )
    stage.getBoundingClientRect = () => rect([0, 0, 1920, 1080])

    const marked = words()

    if (!marked) {
      throw new Error("The look marked no words.")
    }

    // The node itself is an anchor with no size; its words have one.
    marked.getBoundingClientRect = () => rect([600, 300, 384, 64])

    expect(look.place("c1")).toEqual({
      left: 600,
      top: 300,
      width: 384,
      height: 64,
      font: 28,
    })
  })

  it("asks a look that moves its cards where one comes to rest", () => {
    const rest = { left: 1, top: 2, width: 3, height: 4 }
    const { look } = mountWith({
      look: "columns",
      heading: "compact",
      ownClose: false,
      mount: () => ({
        place: (id) => (id === "c1" ? rest : null),
      }),
    })

    expect(look.place("c1")).toEqual(rest)
    expect(look.place("c2")).toBeNull()
  })

  it("keeps the stage up when a look fails, and says which", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined)
    const { look } = mountWith({
      look: "feed",
      heading: "compact",
      ownClose: false,
      mount: () => ({
        add: () => {
          throw new Error("broken")
        },
      }),
    })

    expect(() => {
      look.add(
        { id: "c1", n: 1, text: "x", group: null, name: null, at: "" },
        false,
      )
    }).not.toThrow()
    expect(error).toHaveBeenCalledWith(
      "The feed look failed to add a card.",
      expect.any(Error),
    )
    error.mockRestore()
  })

  it("ends a look's timers, frames and requests with it, and clears its layer", () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })

    const requestRemove = vi.fn()
    const later = vi.fn()
    const frame = vi.fn()
    const hooks: { remove: (() => void) | null } = { remove: null }
    const { root, look } = mountWith(
      {
        look: "feed",
        heading: "compact",
        ownClose: false,
        mount: (ctx) => {
          ctx.root.append(ctx.el("div", "drawn", "a card"))
          ctx.timeout(later, 100)
          ctx.onFrame(frame)
          hooks.remove = () => {
            ctx.requestRemove("c1")
          }

          return {}
        },
      },
      { requestRemove },
    )

    expect(root).toHaveTextContent("a card")
    expect(vi.getTimerCount()).toBe(1)

    look.destroy()
    // Cleared, not only ignored: a long wait holds nothing of a look gone.
    expect(vi.getTimerCount()).toBe(0)
    vi.advanceTimersByTime(200)
    runFrame(16)
    hooks.remove?.()

    expect(later).not.toHaveBeenCalled()
    expect(frame).not.toHaveBeenCalled()
    expect(requestRemove).not.toHaveBeenCalled()
    expect(root).toBeEmptyDOMElement()
  })
})
