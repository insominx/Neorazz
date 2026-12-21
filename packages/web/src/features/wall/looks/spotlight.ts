import "@razzia/web/features/wall/looks/spotlight.css"
import {
  el,
  fit,
  type LookBox,
  type LookCard,
  type LookGroup,
  STAGE_W,
} from "@razzia/web/features/wall/looks/kit"

// The spotlight, from the lab's v08 arrival without its mosaic (task 0018): a
// layer over any look. While it is on, a new idea first takes the middle of the
// slide in large type, wiped in line by line, and holds there while the look
// waits dimmed behind it. Then its words shrink toward its place in the look
// and fade as the look lands it. Ideas that come together wait their turn:
// each one waiting takes half a second off the hold, never below 1.2 seconds.

export const SPOTLIGHT_TIMING = {
  // The hold with nobody waiting, what each idea waiting takes off it, and
  // the shortest it gets.
  hold: 3000,
  holdCut: 500,
  holdMin: 1200,
  // The flight to the idea's place in the look.
  fly: 850,
  // A removed idea fades where it stands.
  drop: 380,
} as const

// The words' box is 1560 px wide (the CSS) and at most this tall: their size
// is the largest that fits it.
const WORDS_H = 300
const FONT = { min: 56, max: 88 }
const EASE = "cubic-bezier(.55,0,.2,1)"
// A longer queue wipes its lines in faster too.
const WIPE = { duration: 640, stagger: 260, lead: 150, floor: 0.6, cut: 0.12 }

/** The words the spotlight shows, in the host's language. */
export interface SpotlightText {
  // The label over the idea, with how many wait behind it.
  label: (_waiting: number) => string
  remove: string
}

export interface SpotlightOptions {
  // The slide, 1920 by 1080: the layer goes over the look's.
  stage: HTMLElement
  reduced: boolean
  text: SpotlightText
  group: (_index: number | null) => LookGroup | null
  // The idea's turn is over: the look takes it now.
  land: (_card: LookCard) => void
  // Where the look puts a card it has, in slide pixels.
  place: (_id: string) => LookBox | null
  requestRemove: (_id: string) => void
}

/** The spotlight, as the stage drives it. */
export interface Spotlight {
  // A new idea: it waits its turn in the middle.
  add: (_card: LookCard) => void
  // An idea taken down. True when the look never had it.
  remove: (_id: string) => boolean
  // How many ideas the look is still waiting for: the one up and the queue.
  waiting: () => number
  // Off, or the wall closed: everything waiting goes to the look now.
  flush: () => void
  // Stops without landing anything: the look being mounted again has them.
  destroy: () => void
}

interface Spot {
  card: LookCard
  node: HTMLDivElement
  label: HTMLSpanElement
  words: HTMLDivElement
  lines: HTMLDivElement[]
  // When the hold began, once the lines are in.
  holdStart: number | null
  timer: (() => void) | null
}

export const mountSpotlight = (options: SpotlightOptions): Spotlight => {
  const { stage, reduced, text } = options
  const layer = el("div", "wall-spot")
  const light = el("div", "wall-spot-light")
  const measure = el("div", "wall-spot-words wall-spot-measure")
  const queue: LookCard[] = []
  const flying = new Set<Spot>()
  const timers = new Set<ReturnType<typeof setTimeout>>()
  let spot: Spot | null = null
  let dead = false

  light.setAttribute("aria-hidden", "true")
  measure.setAttribute("aria-hidden", "true")
  layer.append(light, measure)
  stage.append(layer)

  if (reduced) {
    layer.classList.add("wall-spot-reduced")
  }

  const later = (fn: () => void, ms: number): (() => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer)

      if (!dead) {
        fn()
      }
    }, ms)

    timers.add(timer)

    return () => {
      clearTimeout(timer)
      timers.delete(timer)
    }
  }

  // The look waits dimmed while an idea is up.
  const dim = (on: boolean) => {
    stage.toggleAttribute("data-spotlit", on)
    light.classList.toggle("wall-spot-on", on)
  }

  const paintWaiting = () => {
    if (spot) {
      spot.label.textContent = text.label(queue.length)
    }
  }

  const holdFor = () =>
    Math.max(
      SPOTLIGHT_TIMING.holdMin,
      SPOTLIGHT_TIMING.hold - SPOTLIGHT_TIMING.holdCut * queue.length,
    )

  // Where the browser breaks the idea, so each line can be wiped in alone.
  const linesOf = (words: string, size: number): string[] => {
    measure.style.fontSize = `${size}px`
    measure.style.height = "auto"
    measure.replaceChildren()

    const spans = words
      .split(/\s+/u)
      .filter(Boolean)
      .map((word, index) => {
        if (index > 0) {
          measure.append(" ")
        }

        const span = el("span", null, word)

        measure.append(span)

        return span
      })
    const lines: string[][] = []
    let top: number | null = null

    for (const span of spans) {
      if (top === null || span.offsetTop - top > size / 2) {
        lines.push([])
        top = span.offsetTop
      }

      lines.at(-1)?.push(span.textContent)
    }

    return lines.map((line) => line.join(" "))
  }

  const sizeOf = (words: string): number => {
    measure.style.height = `${WORDS_H}px`
    measure.textContent = words

    return fit(measure, FONT)
  }

  const build = (card: LookCard): Spot => {
    const node = el("div", "wall-spot-card")
    const top = el("div", "wall-spot-top")
    const label = el("span", "wall-spot-label")
    const remove = el("button", "wall-spot-remove", "×")
    const words = el("div", "wall-spot-words")
    const meta = el("div", "wall-spot-meta")
    const size = sizeOf(card.text)
    const group = options.group(card.group)

    node.dataset.wallSpot = card.id
    remove.type = "button"
    remove.setAttribute("aria-label", text.remove)
    remove.addEventListener("click", (event) => {
      event.stopPropagation()

      if (!dead) {
        options.requestRemove(card.id)
      }
    })
    top.append(label, remove)
    words.style.fontSize = `${size}px`

    const lines = linesOf(card.text, size).map((line) => {
      const row = el("div", "wall-spot-line")

      row.append(el("span", null, line))
      words.append(row)

      return row
    })

    if (card.name) {
      meta.append(el("span", "wall-spot-name", card.name))
    }

    if (group) {
      const pill = el("span", "wall-spot-group", group.label)

      pill.style.setProperty("--c", group.color)
      meta.append(pill)
    }

    node.append(top, words, meta)
    layer.append(node)

    return { card, node, label, words, lines, holdStart: null, timer: null }
  }

  // The lines wipe in from the left, one after another. How long that takes.
  const reveal = (shown: Spot): number => {
    shown.node.classList.add("wall-spot-show")

    if (reduced) {
      return 0
    }

    const pace = Math.max(WIPE.floor, 1 - WIPE.cut * queue.length)
    const duration = Math.round(WIPE.duration * pace)
    const stagger = Math.round(WIPE.stagger * pace)

    for (const line of shown.lines) {
      line.style.transitionDuration = "0s"
      line.classList.add("wall-spot-wipe")
    }

    // The hidden start is drawn before each line wipes in.
    void shown.node.offsetWidth

    shown.lines.forEach((line, index) => {
      line.style.transitionDuration = `${duration}ms`
      line.style.transitionDelay = `${WIPE.lead + index * stagger}ms`
      line.classList.add("wall-spot-go")
    })

    return WIPE.lead + (shown.lines.length - 1) * stagger + duration
  }

  const stopTimer = (shown: Spot) => {
    shown.timer?.()
    shown.timer = null
  }

  // The stage's scale on the screen, to read the words in slide pixels.
  const boxOf = (node: Element): LookBox => {
    const slide = stage.getBoundingClientRect()
    const scale = slide.width > 0 ? slide.width / STAGE_W : 1
    const box = node.getBoundingClientRect()

    return {
      left: (box.left - slide.left) / scale,
      top: (box.top - slide.top) / scale,
      width: box.width / scale,
      height: box.height / scale,
    }
  }

  // The words go to the middle of the idea's place in the look, shrunk to
  // the size the look sets them in (or to the place's width); with no place
  // to go to, they shrink where they are.
  const flightTo = (shown: Spot): string => {
    const to = options.place(shown.card.id)
    const from = boxOf(shown.words)
    const size = Number.parseFloat(shown.words.style.fontSize)

    if (!to || from.width === 0) {
      return "scale(.6)"
    }

    const dx = to.left + to.width / 2 - (from.left + from.width / 2)
    const dy = to.top + to.height / 2 - (from.top + from.height / 2)
    const ratio =
      to.font !== undefined && size > 0 ? to.font / size : to.width / from.width
    const scale = Math.min(1, Math.max(0.15, ratio))

    return `translate(${Math.round(dx)}px, ${Math.round(dy)}px) scale(${scale.toFixed(3)})`
  }

  const finish = (shown: Spot) => {
    flying.delete(shown)
    shown.node.remove()
  }

  let next = () => {
    // Replaced below, once the steps it calls exist.
  }

  // The idea's turn is over: the look lands it, and its words fly there.
  const fly = (shown: Spot) => {
    if (spot === shown) {
      spot = null
    }

    stopTimer(shown)
    shown.node.classList.remove("wall-spot-show")
    shown.node.classList.add("wall-spot-leaving")
    options.land(shown.card)

    if (reduced) {
      shown.node.remove()

      if (queue.length === 0) {
        dim(false)
      }
    } else {
      flying.add(shown)
      shown.words.animate(
        [
          { transform: "none", opacity: 1 },
          { opacity: 1, offset: 0.5 },
          { transform: flightTo(shown), opacity: 0 },
        ],
        { duration: SPOTLIGHT_TIMING.fly, easing: EASE, fill: "forwards" },
      )
      later(
        () => {
          if (!spot) {
            dim(false)
          }
        },
        Math.round(SPOTLIGHT_TIMING.fly / 2),
      )
      later(() => {
        finish(shown)
      }, SPOTLIGHT_TIMING.fly + 40)
    }

    if (queue.length > 0) {
      later(next, reduced ? 0 : Math.round(SPOTLIGHT_TIMING.fly * 0.45))
    }
  }

  // The hold runs from the moment the lines are in. An idea that joins the
  // queue meanwhile shortens it.
  const armHold = (shown: Spot) => {
    if (shown.holdStart === null) {
      return
    }

    stopTimer(shown)
    shown.timer = later(
      () => {
        shown.timer = null

        if (spot === shown) {
          fly(shown)
        }
      },
      Math.max(0, shown.holdStart + holdFor() - performance.now()),
    )
  }

  next = () => {
    if (dead || spot) {
      return
    }

    const card = queue.shift()

    if (!card) {
      return
    }

    const shown = build(card)

    spot = shown
    dim(true)
    paintWaiting()

    const wiped = reveal(shown)

    shown.timer = later(
      () => {
        shown.timer = null

        if (spot !== shown) {
          return
        }

        for (const line of shown.lines) {
          line.classList.remove("wall-spot-wipe", "wall-spot-go")
          line.style.transitionDuration = ""
          line.style.transitionDelay = ""
        }

        shown.holdStart = performance.now()
        armHold(shown)
      },
      wiped + (reduced ? 0 : 60),
    )
  }

  // An idea taken down while it is up fades where it stands.
  const drop = (shown: Spot) => {
    spot = null
    stopTimer(shown)
    shown.node.classList.add("wall-spot-leaving")

    if (reduced) {
      shown.node.remove()
    } else {
      shown.node.animate(
        [
          { opacity: 1, transform: "none" },
          { opacity: 0, transform: "scale(.96)" },
        ],
        { duration: SPOTLIGHT_TIMING.drop, easing: "ease", fill: "forwards" },
      )
      later(() => {
        shown.node.remove()
      }, SPOTLIGHT_TIMING.drop + 20)
    }

    if (queue.length > 0) {
      later(next, reduced ? 0 : SPOTLIGHT_TIMING.drop + 40)
    } else {
      dim(false)
    }
  }

  return {
    add: (card) => {
      if (dead) {
        options.land(card)

        return
      }

      queue.push(card)

      if (spot) {
        paintWaiting()
        armHold(spot)
      } else {
        next()
      }
    },
    remove: (id) => {
      const index = queue.findIndex((card) => card.id === id)

      if (index !== -1) {
        queue.splice(index, 1)
        paintWaiting()

        if (spot) {
          armHold(spot)
        }

        return true
      }

      if (spot?.card.id === id) {
        drop(spot)

        return true
      }

      // Already on its way to the look: the look takes it down.
      for (const shown of flying) {
        if (shown.card.id === id) {
          finish(shown)
        }
      }

      return false
    },
    waiting: () => queue.length + (spot ? 1 : 0),
    flush: () => {
      for (const shown of [...flying]) {
        finish(shown)
      }

      const up = spot

      if (up) {
        spot = null
        stopTimer(up)
        up.node.remove()
        options.land(up.card)
      }

      for (const card of queue.splice(0)) {
        options.land(card)
      }

      dim(false)
    },
    destroy: () => {
      dead = true

      for (const timer of timers) {
        clearTimeout(timer)
      }

      timers.clear()
      flying.clear()
      queue.length = 0
      spot = null
      dim(false)
      layer.remove()
    },
  }
}
