import { feedLook } from "@razzia/web/features/wall/looks/feed"
import {
  type LookCard,
  type MountedLook,
  mountLook,
} from "@razzia/web/features/wall/looks/kit"
import { lookText } from "@razzia/web/test/look-harness"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The animation frames requested, run by hand.
let frames: FrameRequestCallback[] = []
let clock = 0

const runFrames = (ms: number) => {
  const end = clock + ms

  while (clock < end && frames.length) {
    clock += 16

    const due = frames

    frames = []

    for (const frame of due) {
      frame(clock)
    }
  }
}

const card = (id: string, extra: Partial<LookCard> = {}): LookCard => ({
  id,
  n: 1,
  text: "More labs",
  group: null,
  name: null,
  at: "2026-12-20T10:00:00.000Z",
  ...extra,
})

const setup = ({ reduced = false } = {}) => {
  const stage = document.createElement("div")
  const root = document.createElement("div")
  const requestRemove = vi.fn()
  const requestPin = vi.fn()

  stage.dataset.wallStage = ""
  stage.append(root)
  document.body.append(stage)

  const look = mountLook({
    module: feedLook,
    stage,
    root,
    top: 172,
    reduced,
    prompt: "One change to this course?",
    kicker: "Idea wall",
    limit: 60,
    groups: ["Now", "Later"],
    text: lookText,
    requestRemove,
    requestPin,
  })

  return { stage, root, look, requestRemove, requestPin }
}

const line = (id: string) =>
  document.querySelector<HTMLElement>(`[data-wall-card="${id}"]`)

const lineOf = (id: string) => {
  const found = line(id)

  if (!found) {
    throw new Error(`There is no line for ${id}.`)
  }

  return found
}

let mounted: MountedLook | null = null

describe("the Live feed look", () => {
  beforeEach(() => {
    frames = []
    clock = 0
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
      frames.push(frame)

      return frames.length
    })
  })

  afterEach(() => {
    mounted?.destroy()
    mounted = null
    // One last frame lets the shared loop see that nothing needs it.
    runFrames(16)
    vi.unstubAllGlobals()
    vi.useRealTimers()
    document.body.replaceChildren()
  })

  it("draws each idea on its own line, with its group in its colour and its name", async () => {
    const { look } = setup()

    mounted = look
    look.add(card("c1", { group: 1, name: "Ada" }), true)
    look.add(card("c2", { text: "Fewer quizzes" }), true)
    await Promise.resolve()

    const first = lineOf("c1")
    const group = first.querySelector<HTMLElement>(".wall-feed-group")

    expect(first.querySelector(".wall-feed-text")).toHaveTextContent(
      "More labs",
    )
    // Where the spotlight hands the words over.
    expect(first.querySelector("[data-wall-text]")).toHaveClass(
      "wall-feed-text",
    )
    expect(group).toHaveTextContent("Later")
    expect(group?.style.getPropertyValue("--group")).toBe("var(--rz-answer-b)")
    expect(first.querySelector(".wall-feed-name")).toHaveTextContent("Ada")
    expect(lineOf("c2").querySelector(".wall-feed-group")).toBeNull()
    expect(lineOf("c2").querySelector(".wall-feed-name")).toBeNull()
  })

  it("puts an idea already up in place at once, typed", () => {
    const { look } = setup()

    mounted = look
    look.add(card("c1"), true)

    expect(lineOf("c1").querySelector(".wall-feed-char")).toBeNull()
    expect(lineOf("c1").querySelector(".wall-feed-cursor")).toBeNull()
  })

  it("types a new idea in, letter by letter, then shows its name", () => {
    const { look } = setup()

    mounted = look
    look.add(card("c1", { name: "Ada" }), false)

    const typed = () =>
      lineOf("c1").querySelectorAll(".wall-feed-char.on").length

    expect(lineOf("c1").querySelectorAll(".wall-feed-char")).toHaveLength(9)
    expect(typed()).toBe(0)
    expect(lineOf("c1").querySelector(".wall-feed-name")).toHaveClass("wait")

    runFrames(500)
    expect(typed()).toBeGreaterThan(0)
    expect(typed()).toBeLessThan(9)

    runFrames(3000)
    expect(lineOf("c1").querySelector(".wall-feed-char")).toBeNull()
    expect(lineOf("c1").querySelector(".wall-feed-text")).toHaveTextContent(
      "More labs",
    )
    expect(lineOf("c1").querySelector(".wall-feed-name")).not.toHaveClass(
      "wait",
    )
  })

  it("types an emoji with its skin tone as one letter", () => {
    const { look } = setup()

    mounted = look
    look.add(card("c1", { text: "Go 👍🏽" }), false)

    const letters = [...lineOf("c1").querySelectorAll(".wall-feed-char")].map(
      (char) => char.textContent,
    )

    expect(letters).toEqual(["G", "o", " ", "👍🏽"])
  })

  it("asks to remove an idea from its control, and to enlarge it from its text", () => {
    const { look, requestRemove, requestPin } = setup()

    mounted = look
    look.add(card("c1"), true)

    const remove =
      lineOf("c1").querySelector<HTMLButtonElement>("[data-wall-remove]")

    expect(remove).toHaveAccessibleName("Remove this idea")
    remove?.click()
    lineOf("c1").querySelector<HTMLElement>(".wall-feed-body")?.click()

    expect(requestRemove).toHaveBeenCalledWith("c1")
    expect(requestPin).toHaveBeenCalledWith("c1")
  })

  it("fades a removed idea out, then takes its line away", () => {
    const { look } = setup()

    mounted = look
    look.add(card("c1"), true)
    look.remove("c1")

    expect(lineOf("c1")).toHaveClass("wall-feed-gone")

    vi.advanceTimersByTime(420)
    expect(line("c1")).toBeNull()
  })

  it("enlarges a pinned idea over the feed, and puts it back", () => {
    const { look, requestPin } = setup()

    mounted = look
    look.add(card("c1", { group: 0, name: "Ada" }), true)
    look.pin("c1")

    const focus = document.querySelector<HTMLElement>("[data-wall-pinned]")

    expect(focus).toHaveAttribute("data-wall-pinned", "c1")
    expect(focus).toHaveTextContent("Ada · Now")

    runFrames(2000)
    expect(focus).toHaveTextContent("More labs")

    focus?.click()
    expect(requestPin).toHaveBeenCalledWith(null)

    look.pin(null)
    vi.advanceTimersByTime(420)
    expect(document.querySelector("[data-wall-pinned]")).toBeNull()
  })

  it("rolls every idea past from the first once the wall closes", () => {
    const { look } = setup()

    mounted = look
    look.add(card("c1", { text: "First idea" }), true)
    look.add(card("c2", { text: "Second idea" }), true)
    look.setClosed(true, 2)

    const credits = document.querySelector("[data-wall-credits]")
    const roll = credits?.querySelector(".wall-feed-copy")
    const lines = [
      ...(roll?.querySelectorAll(".wall-feed-credit-text") ?? []),
    ].map((credit) => credit.textContent)

    expect(lines).toEqual(["First idea", "Second idea"])
    expect(document.querySelector(".wall-feed-lines")).toHaveClass("away")

    look.setClosed(false, 2)
    vi.advanceTimersByTime(820)
    expect(document.querySelector("[data-wall-credits]")).toBeNull()
  })

  it("finishes the typing at once when the wall closes", () => {
    const { look } = setup()

    mounted = look
    look.add(card("c1"), false)
    look.setClosed(true, 1)

    expect(lineOf("c1").querySelector(".wall-feed-char")).toBeNull()
    expect(lineOf("c1")).toHaveTextContent("More labs")
  })

  it("keeps still when the screen asks for reduced motion", () => {
    const { look, root } = setup({ reduced: true })

    mounted = look
    look.add(card("c1"), false)

    expect(root.querySelector(".wall-feed")).toHaveClass("wall-feed-reduced")
    expect(lineOf("c1").querySelector(".wall-feed-char")).toBeNull()
    expect(frames).toHaveLength(0)
  })
})
