import type { WallCard, WallLook } from "@razzia/common/types/wall"

// A look is an imperative module that draws the wall's cards on one 1920 by
// 1080 slide, scaled to fit the screen (ADR 0010). It keeps the contract of
// the lab where the presenter judged the looks (task 0018's `lab/README.md`):
// `mount(ctx)` returns a handle the stage calls as cards come and go. React
// owns the wall's state; a look only draws.

export const STAGE_W = 1920

export const STAGE_H = 1080

/** A card as a look draws it. */
export interface LookCard {
  id: string
  // Counts arrivals on this wall, from 1.
  n: number
  text: string
  // The index of one of the wall's groups, or null for none.
  group: number | null
  // The author's name, or null when they sent it without.
  name: string | null
  // The minute it arrived in (ISO).
  at: string
}

export const lookCardOf = ({
  id,
  n,
  text,
  group,
  name,
  at,
}: WallCard): LookCard => ({
  id,
  n,
  text,
  group: group ?? null,
  name: name ?? null,
  at,
})

/** One of the wall's groups, as a look prints it: its label, in its colour. */
export interface LookGroup {
  index: number
  label: string
  color: string
}

// Group n takes answer colour n: amber, blue, pink, ice. Never green or red,
// which mean right and wrong (STYLE.md).
const GROUP_COLORS = [
  "var(--rz-answer-a)",
  "var(--rz-answer-b)",
  "var(--rz-answer-c)",
  "var(--rz-answer-d)",
] as const

export const lookGroupsOf = (labels: readonly string[]): LookGroup[] =>
  labels.map((label, index) => ({
    index,
    label,
    color: GROUP_COLORS[index % GROUP_COLORS.length],
  }))

/** The board's own words: its column heads, its count and its closed sign. */
export interface BoardText {
  idea: string
  from: string
  group: string
  time: string
  count: (_count: number) => string
  closed: string
}

/** The words a look shows, in the host's language. */
export interface LookText {
  // The label of a card's remove control.
  remove: string
  // A look that draws its own close says how many ideas the wall kept.
  closed: (_count: number) => string
  // The time a card came in, as the room's clock shows it.
  time: (_iso: string) => string
  // The place for ideas sent without a group, in a wall that has groups.
  ungrouped: string
  board: BoardText
}

export type FrameFn = (_now: number) => void

export interface FitRange {
  min?: number
  max?: number
}

/** What a look is given when it mounts. */
export interface LookContext {
  W: number
  H: number
  // The stage: `data-presenter` while the host's own controls show,
  // `data-closed` once the wall closes.
  stage: HTMLElement
  // The look's own layer, 1920 by 1080, over the stage's heading.
  root: HTMLElement
  // Where the room's heading ends: the look keeps its cards below it.
  top: number
  // No motion (the screen asks for reduced motion): add at rest, keep still.
  reduced: boolean
  prompt: string
  kicker: string
  // The most characters a card holds.
  limit: number
  groups: readonly LookGroup[]
  group: (_index: number | null) => LookGroup | null
  readonly presenter: boolean
  readonly closed: boolean
  requestRemove: (_id: string) => void
  requestPin: (_id: string | null) => void
  onFrame: (_fn: FrameFn) => () => void
  timeout: (_fn: () => void, _ms: number) => void
  fit: (_box: HTMLElement, _range?: FitRange) => number
  rng: (_seed: number) => () => number
  hash: (_text: string) => number
  el: typeof el
  text: LookText
}

/** What a look gives back: every member is optional. */
/** A box on the slide, in its own pixels (1920 by 1080). */
export interface LookBox {
  left: number
  top: number
  width: number
  height: number
  // The size an idea's words are set in there, when the box holds them.
  font?: number
}

export interface LookHandle {
  add?: (_card: LookCard, _options: { instant: boolean }) => void
  remove?: (_id: string) => void
  pin?: (_id: string | null) => void
  setPresenter?: (_on: boolean) => void
  setClosed?: (_on: boolean, _count: number) => void
  destroy?: () => void
  // Where a card's words come to rest, or null when it is not shown. Only
  // for a look that moves a new card into its place: otherwise the kit reads
  // where the card's words are (`data-wall-text` in the card's node, or the
  // node itself).
  place?: (_id: string) => LookBox | null
}

export interface LookModule {
  look: WallLook
  // The heading the stage draws over the look: the kicker and the prompt, or
  // none when the look draws the prompt itself.
  heading: "compact" | "none"
  // The look draws the closed state itself; otherwise the stage shows a pill.
  ownClose: boolean
  mount: (_ctx: LookContext) => LookHandle
}

export const el = <K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string | null,
  text?: string | null,
): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag)

  if (className) {
    node.className = className
  }

  if (text !== undefined && text !== null) {
    node.textContent = text
  }

  return node
}

/** A seeded stream of numbers from 0 to 1 (mulberry32): one seed, one layout. */
export const rng = (seed: number): (() => number) => {
  let state = seed >>> 0 || 1

  return () => {
    state = (state + 0x6d2b79f5) >>> 0

    let value = state

    value = Math.imul(value ^ (value >>> 15), value | 1)
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61)

    return ((value ^ (value >>> 14)) >>> 0) / 4_294_967_296
  }
}

/** A string's FNV-1a hash, as a seed. */
export const hash = (text: string): number => {
  let value = 2_166_136_261

  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 16_777_619)
  }

  return value >>> 0
}

/**
 * The largest whole-pixel font size from `min` to `max` at which the box's
 * content fits its own box. Measure a still node: a running transition on its
 * size or font would be read mid-way.
 */
export const fit = (
  box: HTMLElement,
  { min = 28, max = 48 }: FitRange = {},
): number => {
  let low = min
  let high = max
  let best = min

  while (low <= high) {
    const middle = Math.floor((low + high) / 2)

    box.style.fontSize = `${middle}px`

    if (
      box.scrollHeight <= box.clientHeight + 1 &&
      box.scrollWidth <= box.clientWidth + 1
    ) {
      best = middle
      low = middle + 1
    } else {
      high = middle - 1
    }
  }

  box.style.fontSize = `${best}px`

  return best
}

// One animation loop for every look on the page, running only while some
// look needs a frame.
const frameSubscribers = new Set<{ fn: FrameFn }>()
let frameRequest: number | null = null

const runFrame = (now: number) => {
  frameRequest = null

  for (const subscriber of [...frameSubscribers]) {
    try {
      subscriber.fn(now)
    } catch (error) {
      console.error(error)
    }
  }

  if (frameSubscribers.size > 0) {
    frameRequest = requestAnimationFrame(runFrame)
  }
}

export const onFrame = (fn: FrameFn): (() => void) => {
  const subscriber = { fn }

  frameSubscribers.add(subscriber)
  frameRequest ??= requestAnimationFrame(runFrame)

  return () => {
    frameSubscribers.delete(subscriber)
  }
}

export interface MountOptions {
  module: LookModule
  stage: HTMLElement
  root: HTMLElement
  top: number
  reduced: boolean
  prompt: string
  kicker: string
  limit: number
  groups: readonly string[]
  text: LookText
  requestRemove: (_id: string) => void
  requestPin: (_id: string | null) => void
}

/** A mounted look, as the stage drives it. A look that throws only logs. */
export interface MountedLook {
  add: (_card: LookCard, _instant: boolean) => void
  remove: (_id: string) => void
  pin: (_id: string | null) => void
  setPresenter: (_on: boolean) => void
  setClosed: (_on: boolean, _count: number) => void
  destroy: () => void
  // Where a card rests on the slide, or null when it is not shown.
  place: (_id: string) => LookBox | null
}

const guarded =
  (look: string, step: string) =>
  (call: () => void): void => {
    try {
      call()
    } catch (error) {
      console.error(`The ${look} look failed to ${step}.`, error)
    }
  }

/**
 * Mounts a look into the stage's layer. Its timers and frames end with it, and
 * nothing it was handed is called once it is destroyed.
 */
export const mountLook = (options: MountOptions): MountedLook => {
  const { module, stage, root } = options
  const state = { presenter: false, closed: false, dead: false }
  const timers = new Set<ReturnType<typeof setTimeout>>()
  const frames = new Set<() => void>()
  const groups = lookGroupsOf(options.groups)

  const ctx: LookContext = {
    W: STAGE_W,
    H: STAGE_H,
    stage,
    root,
    top: options.top,
    reduced: options.reduced,
    prompt: options.prompt,
    kicker: options.kicker,
    limit: options.limit,
    groups,
    group: (index) =>
      index === null ? null : (groups.find((g) => g.index === index) ?? null),
    get presenter() {
      return state.presenter
    },
    get closed() {
      return state.closed
    },
    requestRemove: (id) => {
      if (!state.dead) {
        options.requestRemove(id)
      }
    },
    requestPin: (id) => {
      if (!state.dead) {
        options.requestPin(id)
      }
    },
    onFrame: (fn) => {
      const stop = onFrame(fn)

      frames.add(stop)

      return () => {
        frames.delete(stop)
        stop()
      }
    },
    timeout: (fn, ms) => {
      const timer = setTimeout(() => {
        timers.delete(timer)

        if (!state.dead) {
          fn()
        }
      }, ms)

      timers.add(timer)
    },
    fit,
    rng,
    hash,
    el,
    text: options.text,
  }

  let handle: LookHandle = {}

  guarded(
    module.look,
    "mount",
  )(() => {
    handle = module.mount(ctx)
  })

  const call = (step: string, run: (_handle: LookHandle) => void) => {
    if (!state.dead) {
      guarded(
        module.look,
        step,
      )(() => {
        run(handle)
      })
    }
  }

  // Where a card's words are now, in slide pixels, and their size.
  const nodeBox = (id: string): LookBox | null => {
    const node = [
      ...root.querySelectorAll<HTMLElement>("[data-wall-card]"),
    ].find((drawn) => drawn.dataset.wallCard === id)
    const words = node?.querySelector<HTMLElement>("[data-wall-text]") ?? node
    const box = words?.getBoundingClientRect()

    if (!words || !box || box.width === 0 || box.height === 0) {
      return null
    }

    const slide = stage.getBoundingClientRect()
    const scale = slide.width > 0 ? slide.width / STAGE_W : 1
    const font = Number.parseFloat(getComputedStyle(words).fontSize)

    return {
      left: (box.left - slide.left) / scale,
      top: (box.top - slide.top) / scale,
      width: box.width / scale,
      height: box.height / scale,
      ...(font > 0 ? { font } : {}),
    }
  }

  return {
    add: (card, instant) => {
      call("add a card", (look) => look.add?.(card, { instant }))
    },
    remove: (id) => {
      call("remove a card", (look) => look.remove?.(id))
    },
    pin: (id) => {
      call("pin a card", (look) => look.pin?.(id))
    },
    setPresenter: (on) => {
      state.presenter = on
      call("show the controls", (look) => look.setPresenter?.(on))
    },
    setClosed: (on, count) => {
      state.closed = on
      call("close", (look) => look.setClosed?.(on, count))
    },
    place: (id) => {
      const found: { box: LookBox | null } = { box: null }

      call("place a card", (look) => {
        found.box = look.place ? look.place(id) : nodeBox(id)
      })

      return found.box
    },
    destroy: () => {
      call("stop", (look) => look.destroy?.())
      state.dead = true

      for (const timer of timers) {
        clearTimeout(timer)
      }

      for (const stop of frames) {
        stop()
      }

      timers.clear()
      frames.clear()
      root.replaceChildren()
    },
  }
}
