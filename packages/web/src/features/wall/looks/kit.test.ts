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

const text = {
  remove: "Remove this idea",
  closed: (count: number) => `closed ${count}`,
  time: (iso: string) => iso.slice(11, 16),
}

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

    look.destroy()
    vi.advanceTimersByTime(200)
    runFrame(16)
    hooks.remove?.()

    expect(later).not.toHaveBeenCalled()
    expect(frame).not.toHaveBeenCalled()
    expect(requestRemove).not.toHaveBeenCalled()
    expect(root).toBeEmptyDOMElement()
  })
})
