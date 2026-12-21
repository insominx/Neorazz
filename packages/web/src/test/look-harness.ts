import {
  type LookCard,
  type LookModule,
  type LookText,
  type MountedLook,
  mountLook,
} from "@razzia/web/features/wall/looks/kit"
import { type Mock, vi } from "vitest"

// A look's tests run in jsdom, which has no layout, no animation frames, no
// Web Animations and no line boxes. This stands them in: frames and the clock
// run by hand, `animate` records each animation, and a range has no rects.

export const lookText: LookText = {
  remove: "Remove this idea",
  closed: (count) => `The wall is closed · ${count} ideas`,
  time: (iso) => iso.slice(11, 16),
  ungrouped: "No group",
  board: {
    idea: "Idea",
    from: "From",
    group: "Group",
    time: "Time",
    count: (count) => (count === 1 ? "1 idea" : `${count} ideas`),
    closed: "Wall closed",
  },
}

export const card = (id: string, extra: Partial<LookCard> = {}): LookCard => ({
  id,
  n: 1,
  text: "More labs",
  group: null,
  name: null,
  at: "2026-12-20T10:42:00.000Z",
  ...extra,
})

/** One animation `animate` started, as a test sees it. */
export interface FakeAnimation {
  node: Element
  keyframes: Keyframe[]
  options: KeyframeAnimationOptions
  onfinish: (() => void) | null
  cancel: Mock
  finish: () => void
}

const state = {
  frames: [] as FrameRequestCallback[],
  clock: 0,
  animations: [] as FakeAnimation[],
}

/** The animations started since the stubs went in, oldest first. */
export const animations = (): readonly FakeAnimation[] => state.animations

/** How many frames are waiting to run. */
export const pendingFrames = (): number => state.frames.length

/** Runs frames, 16 ms apart, for `ms` (or until none is asked for). */
export const runFrames = (ms: number) => {
  const end = state.clock + ms

  while (state.clock < end && state.frames.length) {
    state.clock += 16
    vi.advanceTimersByTime(16)

    const due = state.frames

    state.frames = []

    for (const frame of due) {
      frame(state.clock)
    }
  }
}

/** Ends every animation still running, as the browser would. */
export const finishAnimations = () => {
  for (const animation of [...state.animations]) {
    animation.finish()
  }
}

function fakeAnimate(
  this: Element,
  keyframes: Keyframe[] | PropertyIndexedKeyframes | null,
  options?: number | KeyframeAnimationOptions,
) {
  const animation: FakeAnimation = {
    node: this,
    keyframes: Array.isArray(keyframes) ? keyframes : [],
    options: typeof options === "number" ? { duration: options } : {},
    onfinish: null,
    cancel: vi.fn(),
    finish: () => {
      const done = animation.onfinish

      animation.onfinish = null
      done?.()
    },
  }

  if (typeof options === "object") {
    animation.options = options
  }

  state.animations.push(animation)

  return animation as unknown as Animation
}

const noRects = () =>
  ({
    length: 0,
    item: () => null,
    *[Symbol.iterator]() {
      // A range in jsdom has no line boxes.
    },
  }) as unknown as DOMRectList

/** Puts the stand-ins in place; `removeLookStubs` takes them out. */
export const installLookStubs = () => {
  state.frames = []
  state.clock = 0
  state.animations = []
  vi.useFakeTimers({
    toFake: ["setTimeout", "clearTimeout", "performance"],
  })
  vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
    state.frames.push(frame)

    return state.frames.length
  })
  Object.defineProperty(Element.prototype, "animate", {
    configurable: true,
    writable: true,
    value: fakeAnimate,
  })
  Object.defineProperty(Range.prototype, "getClientRects", {
    configurable: true,
    writable: true,
    value: noRects,
  })
}

export const removeLookStubs = () => {
  // One last frame lets the shared loop see that nothing needs it.
  runFrames(16)
  Reflect.deleteProperty(Element.prototype, "animate")
  Reflect.deleteProperty(Range.prototype, "getClientRects")
  vi.unstubAllGlobals()
  vi.useRealTimers()
  document.body.replaceChildren()
}

export interface LookSetup {
  stage: HTMLElement
  root: HTMLElement
  look: MountedLook
  requestRemove: Mock
  requestPin: Mock
}

export interface LookOptions {
  groups?: readonly string[]
  reduced?: boolean
  top?: number
  prompt?: string
}

export const mountTestLook = (
  module: LookModule,
  {
    groups = ["Now", "Later"],
    reduced = false,
    top = 172,
    prompt = "One change to this course?",
  }: LookOptions = {},
): LookSetup => {
  const stage = document.createElement("div")
  const root = document.createElement("div")
  const requestRemove = vi.fn()
  const requestPin = vi.fn()

  stage.dataset.wallStage = ""
  stage.append(root)
  document.body.append(stage)

  const look = mountLook({
    module,
    stage,
    root,
    top,
    reduced,
    prompt,
    kicker: "Idea wall",
    limit: 60,
    groups,
    text: lookText,
    requestRemove,
    requestPin,
  })

  return { stage, root, look, requestRemove, requestPin }
}

/** The element a look draws for a card (`data-wall-card`), or null. */
export const cardNode = (id: string) =>
  document.querySelector<HTMLElement>(`[data-wall-card="${id}"]`)

export const cardNodeOf = (id: string) => {
  const found = cardNode(id)

  if (!found) {
    throw new Error(`There is nothing drawn for ${id}.`)
  }

  return found
}
