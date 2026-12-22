import "@razzia/web/features/wall/looks/constellation.css"
import type {
  LookCard,
  LookContext,
  LookHandle,
  LookModule,
} from "@razzia/web/features/wall/looks/kit"

// Constellation, ported from the lab's v03 (task 0018): each idea is a star
// with its words beside it. The stars of one group gather in their own part of
// the sky, and a faint line joins each new star to the one before it in its
// group, so the room's groups grow into constellations as it writes. A wall
// without groups draws one constellation, from the middle of the sky. A new
// idea flies in as a point of light, flares and settles, then its words fade
// in.

const COLS = 4
const ROWS = 7
// The sky holds this many stars with their words. Past it, a new idea takes
// the place of the oldest star of its own group, so each constellation keeps
// its shape and the newest ideas stay up. The idea the presenter has enlarged
// never makes room, and one that made room comes back when a place frees up.
const SLOT_COUNT = COLS * ROWS
// The slot pitch across: a star and up to three lines of words.
const PX = 440
// The first slot's left edge, and the first and the last rows' words' tops.
// A taller heading moves the first row down and closes the rows up.
const X0 = 80
const Y0 = 244
const Y_LAST = 904
const STAR_X = 18
// Between a star and its words.
const GAP = 22
const FONT = 28
const LINE_HEIGHT = 1.12
const LABEL_W = 384
// A label that would need a fourth line (a very long word) steps down a size,
// to this at the least.
const FONT_MIN = 22
// Where the lab's heading ended.
const HEADING_BOTTOM = 172
const NAME_TOP = 204
const NAME_BOTTOM = 1024
// Where a pinned star comes to rest, how far the sky zooms in on it, and the
// box its words grow into.
const PIN = { x: 380, y: 470, zoom: 1.6 }
const BIG_LEFT = PIN.x + 54
const COMET_MS = 1000
const CAMERA = "cubic-bezier(.55,0,.2,1)"
const SVG_NS = "http://www.w3.org/2000/svg"
const NEUTRAL = "var(--stars-neutral)"

interface Point {
  x: number
  y: number
}

type Spot = readonly [number, number]

// Each group's home, in slots (column, row), by how many groups the wall has:
// two take the top corners, three add the middle of the bottom, four take all
// four corners. Stars without a group, and the one constellation of a wall
// without groups, grow from the middle.
const MIDDLE: Spot = [1.5, 3]
const HOMES: ReadonlyArray<readonly Spot[]> = [
  [],
  [],
  [
    [0, 0],
    [3, 0],
  ],
  [
    [0, 0],
    [3, 0],
    [1.5, 6],
  ],
  [
    [0, 0],
    [3, 0],
    [0, 6],
    [3, 6],
  ],
]

// Where each group's name sits, beside its home.
interface NameSpot {
  side: "left" | "right" | "center"
  bottom: boolean
}

const TOP_LEFT: NameSpot = { side: "left", bottom: false }
const TOP_RIGHT: NameSpot = { side: "right", bottom: false }
const NAME_SPOTS: ReadonlyArray<readonly NameSpot[]> = [
  [],
  [],
  [TOP_LEFT, TOP_RIGHT],
  [TOP_LEFT, TOP_RIGHT, { side: "center", bottom: true }],
  [
    TOP_LEFT,
    TOP_RIGHT,
    { side: "left", bottom: true },
    { side: "right", bottom: true },
  ],
]

const SLOTS = Array.from({ length: SLOT_COUNT }, (_, index) => ({
  c: index % COLS,
  r: Math.floor(index / COLS),
}))

// A flare's spike opens across the star and fades; `turn` stands one upright.
const spike = (turn: string): Keyframe[] => [
  { transform: `${turn}scaleX(.2)`, opacity: 0 },
  { transform: `${turn}scaleX(1)`, opacity: 1, offset: 0.2 },
  { transform: `${turn}scaleX(.15)`, opacity: 0 },
]

const svgNode = <K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Readonly<Record<string, string>> = {},
): SVGElementTagNameMap[K] => {
  const node = document.createElementNS(SVG_NS, tag)

  for (const [name, value] of Object.entries(attributes)) {
    node.setAttribute(name, value)
  }

  return node
}

// A wall without groups draws one constellation. Its stars fill the sky from
// the middle outwards, so the one before is often across the sky: each star
// joins the nearest star that came before it instead, and the lines stay
// short. A group's stars join the one before, as in the lab.
const ONE_SKY = "all"

const nearest = (star: Star, before: readonly Star[]) =>
  before.reduce((best, other) =>
    Math.hypot(other.x - star.x, other.y - star.y) <
    Math.hypot(best.x - star.x, best.y - star.y)
      ? other
      : best,
  )

interface Star {
  card: LookCard
  // The group's index, or null for none.
  kind: number | null
  // The constellation it joins, or null for a star that joins none.
  chain: string | null
  color: string
  node: HTMLDivElement
  star: HTMLDivElement
  glow: HTMLDivElement
  core: HTMLDivElement
  label: HTMLParagraphElement
  holes: SVGGElement | null
  // Its own small offset in its slot, its twinkle, and its comet's path.
  jx: number
  jy: number
  period: number
  phase: number
  from: number
  bend: number
  slot: number
  x: number
  y: number
}

interface Comet {
  star: Star
  node: HTMLDivElement
  tail: HTMLDivElement
  p0: Point
  p1: Point
  p2: Point
  start: number
}

interface Big {
  node: HTMLParagraphElement
  size: number
  top: number
}

interface LabelBox {
  x: number
  y: number
  size: number
}

// A quadratic Bézier curve and its slope, at `t` from 0 to 1.
const along = (comet: Comet, t: number): Point => {
  const u = 1 - t

  return {
    x: u * u * comet.p0.x + 2 * u * t * comet.p1.x + t * t * comet.p2.x,
    y: u * u * comet.p0.y + 2 * u * t * comet.p1.y + t * t * comet.p2.y,
  }
}

const slope = (comet: Comet, t: number): Point => ({
  x:
    2 * (1 - t) * (comet.p1.x - comet.p0.x) + 2 * t * (comet.p2.x - comet.p1.x),
  y:
    2 * (1 - t) * (comet.p1.y - comet.p0.y) + 2 * t * (comet.p2.y - comet.p1.y),
})

// Each mounted sky needs its own ids for its mask and its blur.
let skies = 0

const mount = (ctx: LookContext): LookHandle => {
  const shift = Math.max(0, Math.round(ctx.top - HEADING_BOTTOM))
  const firstTop = Y0 + shift
  const pitchY = (Y_LAST - firstTop) / (ROWS - 1)
  const homes = HOMES.at(ctx.groups.length) ?? []

  skies += 1

  const uid = `wall-stars-${skies}`
  const layer = ctx.el("div", "wall-stars")
  const dim = ctx.el("div", "wall-stars-dim")
  const cam = ctx.el("div", "wall-stars-cam")

  if (ctx.reduced) {
    layer.classList.add("wall-stars-still")
  }

  // The lines lie under a mask with a soft hole around every label's words: a
  // line that passes behind a label fades out at its words and shows only in
  // open sky, so no idea is ever struck through.
  const svg = svgNode("svg", {
    class: "wall-stars-lines",
    viewBox: "0 0 1920 1080",
    "aria-hidden": "true",
  })
  const defs = svgNode("defs")
  const soft = svgNode("filter", {
    id: `${uid}-soft`,
    x: "-20%",
    y: "-20%",
    width: "140%",
    height: "140%",
  })
  const mask = svgNode("mask", {
    id: `${uid}-mask`,
    maskUnits: "userSpaceOnUse",
    x: "-400",
    y: "-400",
    width: "2720",
    height: "1880",
  })
  const holes = svgNode("g", { fill: "#000", filter: `url(#${uid}-soft)` })
  const lineLayer = svgNode("g", { mask: `url(#${uid}-mask)` })

  soft.append(svgNode("feGaussianBlur", { stdDeviation: "4" }))
  mask.append(
    svgNode("rect", {
      x: "-400",
      y: "-400",
      width: "2720",
      height: "1880",
      fill: "#fff",
    }),
    holes,
  )
  defs.append(soft, mask)
  svg.append(defs, lineLayer)
  cam.append(svg)

  // Each group's name, shown once its constellation has a star.
  const names = new Map<number, HTMLParagraphElement>()
  const nameSpots = NAME_SPOTS.at(ctx.groups.length) ?? []

  for (const group of ctx.groups) {
    const spot = nameSpots.at(group.index)

    if (!spot) {
      continue
    }

    const name = ctx.el(
      "p",
      `wall-stars-name wall-stars-name-${spot.side}`,
      group.label,
    )

    name.style.setProperty("--star", group.color)
    name.style.top = `${spot.bottom ? NAME_BOTTOM : NAME_TOP + shift}px`
    cam.append(name)
    names.set(group.index, name)
  }

  const measure = ctx.el("p", "wall-stars-big wall-stars-measure")

  measure.setAttribute("aria-hidden", "true")
  layer.append(dim, cam, measure)
  ctx.root.append(layer)

  // Every idea on the wall, with or without a place on the sky.
  const cards = new Map<string, LookCard>()
  // The stars on the sky, and the card on each slot.
  const stars = new Map<string, Star>()
  const taken: Array<string | null> = SLOTS.map(() => null)
  const lines = new Map<string, SVGLineElement>()
  const comets: Comet[] = []
  let stopFrames: (() => void) | null = null
  let pinned: string | null = null
  let big: Big | null = null
  let dead = false
  let refilling = false

  const labelTop = (star: Star) => Math.round(star.y - (FONT * LINE_HEIGHT) / 2)

  const fillText = (box: HTMLElement, card: LookCard) => {
    box.textContent = card.text

    if (card.name) {
      box.append(" ", ctx.el("span", "wall-stars-by", `— ${card.name}`))
    }
  }

  const chainOf = (kind: number | null) => {
    if (!ctx.groups.length) {
      return ONE_SKY
    }

    return kind === null ? null : String(kind)
  }

  const build = (card: LookCard): Star => {
    const random = ctx.rng(ctx.hash(`stars:${card.id}`))
    const group = ctx.group(card.group)
    const kind = group ? group.index : null
    const color = group ? group.color : NEUTRAL
    const node = ctx.el("div", "wall-stars-item")
    const star = ctx.el("div", "wall-stars-star")
    const glow = ctx.el("div", "wall-stars-glow")
    const core = ctx.el("div", "wall-stars-core")
    const remove = ctx.el("button", "wall-stars-remove", "×")
    const label = ctx.el("p", "wall-stars-label")

    node.dataset.wallCard = card.id
    // Where the spotlight hands the idea's words over.
    label.dataset.wallText = ""
    node.style.setProperty("--star", color)
    core.addEventListener("click", () => {
      ctx.requestPin(card.id)
    })
    remove.type = "button"
    remove.dataset.wallRemove = card.id
    remove.setAttribute("aria-label", ctx.text.remove)
    remove.addEventListener("click", (event) => {
      event.stopPropagation()
      ctx.requestRemove(card.id)
    })
    star.append(glow, core, remove)
    fillText(label, card)
    label.addEventListener("click", () => {
      ctx.requestPin(card.id)
    })
    node.append(star, label)

    return {
      card,
      kind,
      chain: chainOf(kind),
      color,
      node,
      star,
      glow,
      core,
      label,
      holes: null,
      jx: Math.round((random() * 2 - 1) * 12),
      jy: Math.round((random() * 2 - 1) * 6),
      period: 2600 + random() * 2400,
      phase: random() * Math.PI * 2,
      from: random() < 0.5 ? -1 : 1,
      bend: random() * 2 - 1,
      slot: -1,
      x: 0,
      y: 0,
    }
  }

  // The free slot closest to the home of the star's group. Rows weigh the same
  // as columns, so a group grows as a loose patch rather than a column.
  const pickSlot = (kind: number | null) => {
    const [homeC, homeR] = kind === null ? MIDDLE : (homes.at(kind) ?? MIDDLE)
    let best = -1
    let bestDistance = Infinity

    for (const [index, { c, r }] of SLOTS.entries()) {
      if (taken[index] !== null) {
        continue
      }

      const distance = Math.hypot(c - homeC, r - homeR) + 0.001 * (c + r)

      if (distance < bestDistance) {
        bestDistance = distance
        best = index
      }
    }

    return best
  }

  // Three lines at most: a label that would need a fourth steps down a size.
  const fitLabel = ({ label }: Star) => {
    for (let size = FONT; size >= FONT_MIN; size -= 1) {
      label.style.fontSize = `${size}px`

      if (
        label.offsetHeight <= Math.ceil(3 * FONT * LINE_HEIGHT) + 1 &&
        label.scrollWidth <= LABEL_W + 1
      ) {
        return
      }
    }
  }

  // Cuts the label's line boxes out of the lines' mask. Measured against the
  // label itself and scaled back to sky units, so it holds while the screen
  // scales the stage, the sky is zoomed or the label is sliding in.
  const cutHoles = (star: Star) => {
    star.holes?.remove()

    const group = svgNode("g")
    const range = document.createRange()
    const box = star.label.getBoundingClientRect()
    const scale = box.width ? star.label.offsetWidth / box.width : 1
    const left = star.x + GAP
    const top = labelTop(star)

    range.selectNodeContents(star.label)

    for (const rect of Array.from(range.getClientRects())) {
      if (rect.width >= 1) {
        group.append(
          svgNode("rect", {
            x: (left + (rect.left - box.left) * scale - 8).toFixed(1),
            y: (top + (rect.top - box.top) * scale - 2).toFixed(1),
            width: (rect.width * scale + 16).toFixed(1),
            height: (rect.height * scale + 4).toFixed(1),
            rx: "8",
          }),
        )
      }
    }

    holes.append(group)
    star.holes = group
  }

  const place = (star: Star, slot: number) => {
    const { c, r } = SLOTS[slot]

    taken[slot] = star.card.id
    star.slot = slot
    star.x = X0 + c * PX + STAR_X + star.jx
    star.y =
      Math.round(firstTop + r * pitchY + (FONT * LINE_HEIGHT) / 2) + star.jy
    star.star.style.left = `${star.x}px`
    star.star.style.top = `${star.y}px`
    star.label.style.left = `${star.x + GAP}px`
    star.label.style.top = `${labelTop(star)}px`
    fitLabel(star)
    cutHoles(star)
  }

  const syncNames = () => {
    const present = new Set<number>()

    for (const { kind } of stars.values()) {
      if (kind !== null) {
        present.add(kind)
      }
    }

    for (const [index, name] of names) {
      name.classList.toggle("on", present.has(index))
    }
  }

  // ---- Lines: each star joins the star before it in its constellation.
  const drawLine = (newer: Star, older: Star, fresh: Star | null) => {
    const dx = older.x - newer.x
    const dy = older.y - newer.y
    const length = Math.hypot(dx, dy)

    if (length < 24) {
      return null
    }

    const cut = 11
    const ux = dx / length
    const uy = dy / length
    const line = svgNode("line", {
      x1: (newer.x + ux * cut).toFixed(1),
      y1: (newer.y + uy * cut).toFixed(1),
      x2: (older.x - ux * cut).toFixed(1),
      y2: (older.y - uy * cut).toFixed(1),
    })

    line.style.setProperty("--star", newer.color)
    lineLayer.append(line)

    if (ctx.reduced || !fresh) {
      return line
    }

    // Drawn from the new star back to the one before it, once the new star
    // has lit.
    const span = length - 2 * cut

    line.style.strokeDasharray = `${span} ${span}`

    const drawing = line.animate(
      [{ strokeDashoffset: span }, { strokeDashoffset: 0 }],
      {
        duration: 900,
        delay: newer === fresh ? COMET_MS + 250 : 150,
        easing: "cubic-bezier(.4,0,.2,1)",
        fill: "both",
      },
    )

    drawing.onfinish = () => {
      line.style.strokeDasharray = ""
      drawing.cancel()
    }

    return line
  }

  const syncLines = (fresh: Star | null) => {
    const chains = new Map<string, Star[]>()

    for (const star of stars.values()) {
      if (star.chain !== null) {
        chains.set(star.chain, [...(chains.get(star.chain) ?? []), star])
      }
    }

    const wanted = new Map<string, readonly [Star, Star]>()

    for (const [name, chain] of chains) {
      chain.sort((a, b) => a.card.n - b.card.n)

      for (let index = 1; index < chain.length; index += 1) {
        const newer = chain[index]
        const older =
          name === ONE_SKY
            ? nearest(newer, chain.slice(0, index))
            : chain[index - 1]

        wanted.set(`${newer.card.id}>${older.card.id}`, [newer, older])
      }
    }

    for (const [key, line] of lines) {
      if (wanted.has(key)) {
        continue
      }

      lines.delete(key)

      if (ctx.reduced) {
        line.remove()
      } else {
        line.style.opacity = "0"
        ctx.timeout(() => {
          line.remove()
        }, 650)
      }
    }

    for (const [key, [newer, older]] of wanted) {
      if (!lines.has(key)) {
        const line = drawLine(newer, older, fresh)

        if (line) {
          lines.set(key, line)
        }
      }
    }
  }

  // ---- Motion: comets in flight, and every lit star breathing slowly.
  const flare = (star: Star) => {
    star.star.classList.remove("wall-stars-wait")

    const burst = ctx.el("div", "wall-stars-flare")
    const bloom = ctx.el("i", "wall-stars-bloom")
    const across = ctx.el("i", "wall-stars-spike")
    const down = ctx.el("i", "wall-stars-spike wall-stars-spike-down")

    burst.append(bloom, across, down)
    star.star.append(burst)
    bloom.animate(
      [
        { transform: "scale(.15)", opacity: 0 },
        { transform: "scale(1.25)", opacity: 1, offset: 0.22 },
        { transform: "scale(.55)", opacity: 0 },
      ],
      { duration: 900, easing: "cubic-bezier(.2,.7,.3,1)" },
    )
    across.animate(spike(""), { duration: 900, easing: "ease-out" })
    down.animate(spike("rotate(90deg) "), {
      duration: 900,
      easing: "ease-out",
    })
    ctx.timeout(() => {
      burst.remove()
    }, 950)
    ctx.timeout(() => {
      star.label.classList.remove("wall-stars-wait")
    }, 380)
  }

  const frame = (now: number) => {
    for (let index = comets.length - 1; index >= 0; index -= 1) {
      const comet = comets[index]

      // Its star left the sky while it flew.
      if (stars.get(comet.star.card.id) !== comet.star) {
        comet.node.remove()
        comets.splice(index, 1)

        continue
      }

      if (comet.start < 0) {
        comet.start = now
      }

      const progress = Math.min(1, (now - comet.start) / COMET_MS)
      const eased = 1 - (1 - progress) ** 3
      const at = along(comet, eased)
      const heading = slope(comet, eased)
      const speed = Math.hypot(heading.x, heading.y) * 3 * (1 - progress) ** 2
      const tail = Math.max(0, Math.min(190, speed * 0.16))

      comet.tail.style.left = `${-tail}px`
      comet.tail.style.width = `${tail}px`
      comet.node.style.transform = `translate(${at.x.toFixed(1)}px,${at.y.toFixed(1)}px) rotate(${Math.atan2(heading.y, heading.x).toFixed(3)}rad)`

      if (progress >= 1) {
        comet.node.remove()
        comets.splice(index, 1)
        flare(comet.star)
      }
    }

    for (const star of stars.values()) {
      const wave =
        0.5 + 0.5 * Math.sin((now / star.period) * Math.PI * 2 + star.phase)

      star.glow.style.opacity = (0.5 + 0.5 * wave).toFixed(3)
      star.core.style.transform = `scale(${(0.82 + 0.36 * wave).toFixed(3)})`
    }

    if (!stars.size && !comets.length && stopFrames) {
      stopFrames()
      stopFrames = null
    }
  }

  const keepMoving = () => {
    if (!ctx.reduced && stars.size) {
      stopFrames ??= ctx.onFrame(frame)
    }
  }

  // A point of light flies in from above the sky to the star's place.
  const ignite = (star: Star) => {
    const node = ctx.el("div", "wall-stars-comet")
    const tail = ctx.el("div", "wall-stars-tail")
    const p0 = {
      x: star.x - star.from * (380 + 160 * Math.abs(star.bend)),
      y: -70,
    }
    const nx = -(star.y - p0.y)
    const ny = star.x - p0.x
    const across = Math.hypot(nx, ny) || 1

    node.style.setProperty("--star", star.color)
    node.append(tail, ctx.el("div", "wall-stars-head"))
    cam.append(node)
    comets.push({
      star,
      node,
      tail,
      p0,
      p1: {
        x: (p0.x + star.x) / 2 + (nx / across) * 160 * star.bend,
        y: (p0.y + star.y) / 2 + (ny / across) * 160 * star.bend,
      },
      p2: { x: star.x, y: star.y },
      start: -1,
    })
  }

  // ---- Pinned: the sky zooms toward the star and its words grow large.
  const labelBox = (star: Star): LabelBox => ({
    x: star.x + GAP,
    y: labelTop(star),
    size: parseFloat(star.label.style.fontSize) || FONT,
  })

  const moveCamera = (star: Star | null) => {
    cam.style.transform = star
      ? `translate(${(PIN.x - PIN.zoom * star.x).toFixed(1)}px,${(PIN.y - PIN.zoom * star.y).toFixed(1)}px) scale(${PIN.zoom})`
      : ""
  }

  const dropBig = (gone: Big, to: LabelBox | null) => {
    delete gone.node.dataset.wallPinned
    gone.node.style.pointerEvents = "none"

    if (ctx.reduced || !to) {
      gone.node.remove()

      return
    }

    const end = `translate(${to.x - BIG_LEFT}px,${to.y - gone.top}px) scale(${(to.size / gone.size).toFixed(4)})`
    const leaving = gone.node.animate(
      [
        { transform: "none", opacity: 1 },
        { opacity: 0.6, offset: 0.6 },
        { transform: end, opacity: 0 },
      ],
      { duration: 1100, easing: CAMERA, fill: "forwards" },
    )

    leaving.onfinish = () => {
      gone.node.remove()
    }
    ctx.timeout(() => {
      gone.node.remove()
    }, 1200)
  }

  const setPin = (id: string | null) => {
    const next = id === null ? null : (stars.get(id) ?? null)
    const was = pinned === null ? null : (stars.get(pinned) ?? null)

    was?.node.classList.remove("wall-stars-on")

    if (big) {
      dropBig(big, was ? labelBox(was) : null)
      big = null
    }

    pinned = next ? next.card.id : null
    cam.classList.toggle("wall-stars-pinning", next !== null)
    dim.classList.toggle("on", next !== null)
    moveCamera(next)

    if (!next) {
      return
    }

    next.node.classList.add("wall-stars-on")
    fillText(measure, next.card)

    const size = ctx.fit(measure, { min: 44, max: 84 })
    const top = Math.round(PIN.y - (size * 1.1) / 2)
    const node = ctx.el("p", "wall-stars-big")

    node.dataset.wallPinned = next.card.id
    fillText(node, next.card)
    node.style.fontSize = `${size}px`
    node.style.top = `${top}px`
    node.addEventListener("click", () => {
      ctx.requestPin(null)
    })
    layer.append(node)
    big = { node, size, top }

    if (ctx.reduced) {
      return
    }

    const from = labelBox(next)

    node.animate(
      [
        {
          transform: `translate(${from.x - BIG_LEFT}px,${from.y - top}px) scale(${(from.size / size).toFixed(4)})`,
          opacity: 0,
        },
        { opacity: 1, offset: 0.35 },
        { transform: "none", opacity: 1 },
      ],
      { duration: 1100, easing: CAMERA },
    )
  }

  cam.addEventListener("click", (event) => {
    if (pinned !== null && event.target === cam) {
      ctx.requestPin(null)
    }
  })

  // A star leaves the sky: removed, or making room for a newer idea.
  const takeDown = (star: Star, now: boolean) => {
    stars.delete(star.card.id)
    taken[star.slot] = null

    if (pinned === star.card.id) {
      setPin(null)
    }

    const gone = () => {
      star.node.remove()
      star.holes?.remove()
    }

    if (now) {
      gone()

      return
    }

    // The star dims out and its words fade; its line closes up behind it.
    star.node.classList.add("wall-stars-gone")
    star.star.animate([{ transform: "scale(1)" }, { transform: "scale(.2)" }], {
      duration: 700,
      easing: "ease-in",
      fill: "forwards",
    })
    ctx.timeout(gone, 750)
  }

  // The sky is full: the oldest star of the new idea's group (or the oldest
  // of all, when its group has none up) makes room, but never the pinned one.
  const makeRoom = (kind: number | null, now: boolean) => {
    const shown = [...stars.values()].filter(({ card }) => card.id !== pinned)
    const own = shown.filter((star) => star.kind === kind)
    const pool = own.length ? own : shown
    const oldest = pool.reduce<Star | null>(
      (found, star) => (found && found.card.n <= star.card.n ? found : star),
      null,
    )

    if (oldest) {
      takeDown(oldest, now)
    }
  }

  // Gives an idea its place on the sky: a new one flies in, one that comes
  // back fades in, and one that was already up is simply there.
  const show = (card: LookCard, how: "fly" | "fade" | "still") => {
    const quiet = how === "still" || ctx.reduced
    const star = build(card)

    if (!taken.includes(null)) {
      makeRoom(star.kind, quiet)
    }

    const slot = pickSlot(star.kind)

    if (slot < 0) {
      return
    }

    const flies = !quiet && how === "fly"

    // Hidden from the first style pass, so neither the words nor the star
    // shows before the light arrives.
    if (flies) {
      star.star.classList.add("wall-stars-wait")
      star.label.classList.add("wall-stars-wait")
    }

    stars.set(card.id, star)
    cam.append(star.node)
    place(star, slot)

    if (flies) {
      ignite(star)
    } else if (!quiet) {
      // After the star it takes over from has gone.
      star.node.animate([{ opacity: 0 }, { opacity: 1 }], {
        duration: 900,
        delay: 600,
        fill: "backwards",
      })
    }

    syncLines(quiet ? null : star)
    syncNames()
    keepMoving()
  }

  // Free places go to the newest ideas that made room earlier. It waits for
  // the change to finish: a changed idea is a removal and an arrival, and the
  // arrival takes the place.
  const refill = () => {
    if (refilling) {
      return
    }

    refilling = true
    queueMicrotask(() => {
      refilling = false

      if (dead) {
        return
      }

      const free = taken.filter((id) => id === null).length
      const waiting = [...cards.values()]
        .filter(({ id }) => !stars.has(id))
        .sort((a, b) => b.n - a.n)

      for (const card of waiting.slice(0, free)) {
        show(card, "fade")
      }
    })
  }

  return {
    add: (card, { instant }) => {
      if (cards.has(card.id)) {
        return
      }

      cards.set(card.id, card)
      show(card, instant ? "still" : "fly")
    },
    remove: (id) => {
      cards.delete(id)

      const star = stars.get(id)

      if (!star) {
        return
      }

      takeDown(star, ctx.reduced)
      syncLines(ctx.reduced ? null : star)
      syncNames()
      refill()
    },
    pin: (id) => {
      const away = id === null || stars.has(id) ? null : cards.get(id)

      // Enlarged in another look, and without a place on this sky.
      if (away) {
        show(away, "still")
      }

      setPin(id)
    },
    destroy: () => {
      dead = true
      stopFrames?.()
      stopFrames = null
    },
  }
}

export const constellationLook: LookModule = {
  look: "constellation",
  heading: "compact",
  ownClose: false,
  mount,
}
