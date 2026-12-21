import {
  type LookBox,
  type LookCard,
  lookGroupsOf,
} from "@razzia/web/features/wall/looks/kit"
import {
  mountSpotlight,
  SPOTLIGHT_TIMING,
  type Spotlight,
} from "@razzia/web/features/wall/looks/spotlight"
import {
  animations,
  card,
  installLookStubs,
  removeLookStubs,
} from "@razzia/web/test/look-harness"
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest"

// One line wiped in with nobody waiting: the lead, then the line. The hold
// starts 60 ms after.
const WIPED = 150 + 640 + 60
const { hold, holdCut, holdMin, fly, drop } = SPOTLIGHT_TIMING
const groups = lookGroupsOf(["Now", "Later"])

interface Setup {
  stage: HTMLElement
  spot: Spotlight
  land: Mock<(_card: LookCard) => void>
  requestRemove: Mock<(_id: string) => void>
  // Where the look puts each idea, as `place` says.
  placed: Map<string, LookBox>
}

const setup = ({ reduced = false } = {}): Setup => {
  const stage = document.createElement("div")
  const placed = new Map<string, LookBox>()
  const land = vi.fn<(_card: LookCard) => void>()
  const requestRemove = vi.fn<(_id: string) => void>()

  stage.dataset.wallStage = ""
  document.body.append(stage)

  const spot = mountSpotlight({
    stage,
    reduced,
    text: {
      label: (waiting) =>
        waiting > 0 ? `New idea · ${waiting} more waiting` : "New idea",
      remove: "Remove this idea",
    },
    group: (index) => groups.find((group) => group.index === index) ?? null,
    land,
    place: (id) => placed.get(id) ?? null,
    requestRemove,
  })

  return { stage, spot, land, requestRemove, placed }
}

const shown = (id: string) =>
  document.querySelector<HTMLElement>(`[data-wall-spot="${id}"]`)

const shownOf = (id: string) => {
  const found = shown(id)

  if (!found) {
    throw new Error(`${id} is not in the spotlight.`)
  }

  return found
}

const landed = (land: Mock<(_card: LookCard) => void>) =>
  land.mock.calls.map(([landedCard]) => landedCard.id)

const labelOf = (id: string) =>
  shownOf(id).querySelector(".wall-spot-label")?.textContent

describe("the spotlight", () => {
  beforeEach(() => {
    installLookStubs()
  })

  afterEach(() => {
    removeLookStubs()
  })

  it("puts a new idea in the middle, with its name and group, and dims the look", () => {
    const { stage, spot, land } = setup()

    spot.add(card("a", { text: "More labs, please", name: "Ana", group: 1 }))

    const node = shownOf("a")
    const pill = node.querySelector<HTMLElement>(".wall-spot-group")

    expect(node.querySelector(".wall-spot-words")?.textContent).toBe(
      "More labs, please",
    )
    expect(node.querySelector(".wall-spot-name")?.textContent).toBe("Ana")
    expect(pill?.textContent).toBe("Later")
    expect(pill?.style.getPropertyValue("--c")).toBe("var(--rz-answer-b)")
    expect(labelOf("a")).toBe("New idea")
    expect(stage.hasAttribute("data-spotlit")).toBe(true)
    expect(spot.waiting()).toBe(1)
    expect(land).not.toHaveBeenCalled()
  })

  it("shows no name or group the idea came without", () => {
    const { spot } = setup()

    spot.add(card("a"))

    expect(shownOf("a").querySelector(".wall-spot-name")).toBeNull()
    expect(shownOf("a").querySelector(".wall-spot-group")).toBeNull()
  })

  it("wipes the idea in, holds it three seconds, then lands it in the look", () => {
    const { stage, spot, land } = setup()

    spot.add(card("a"))

    expect(shownOf("a").querySelector(".wall-spot-line")?.className).toBe(
      "wall-spot-line wall-spot-wipe wall-spot-go",
    )

    vi.advanceTimersByTime(WIPED + hold - 1)

    expect(land).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)

    expect(landed(land)).toEqual(["a"])
    expect(shownOf("a").classList.contains("wall-spot-leaving")).toBe(true)
    expect(stage.hasAttribute("data-spotlit")).toBe(true)

    vi.advanceTimersByTime(fly / 2)

    expect(stage.hasAttribute("data-spotlit")).toBe(false)

    vi.advanceTimersByTime(fly / 2 + 40)

    expect(shown("a")).toBeNull()
    expect(spot.waiting()).toBe(0)
  })

  it("flies the words to the idea's place in the look, in slide pixels", () => {
    const { stage, spot, placed } = setup()
    // A box on the screen: left, top, width, height.
    const rect = ([left, top, width, height]: readonly number[]) =>
      ({ left, top, width, height }) as DOMRect

    // The slide is shown at half size; the place is in the slide's pixels.
    stage.getBoundingClientRect = () => rect([0, 0, 960, 540])
    placed.set("a", { left: 1400, top: 800, width: 390, height: 40 })
    spot.add(card("a"))

    const words = shownOf("a").querySelector<HTMLElement>(".wall-spot-words")

    if (!words) {
      throw new Error("The idea has no words.")
    }

    words.getBoundingClientRect = () => rect([90, 200, 780, 48])
    vi.advanceTimersByTime(WIPED + hold)

    const flight = animations().find((animation) => animation.node === words)

    expect(flight?.keyframes.at(-1)).toEqual({
      transform: "translate(635px, 372px) scale(0.250)",
      opacity: 0,
    })
    expect(flight?.options.duration).toBe(fly)
  })

  it("shrinks the words to the size the look sets them in", () => {
    const { stage, spot, placed } = setup()
    const rect = ([left, top, width, height]: readonly number[]) =>
      ({ left, top, width, height }) as DOMRect

    stage.getBoundingClientRect = () => rect([0, 0, 960, 540])
    placed.set("a", { left: 1400, top: 800, width: 390, height: 40, font: 44 })
    spot.add(card("a"))

    const words = shownOf("a").querySelector<HTMLElement>(".wall-spot-words")

    if (!words) {
      throw new Error("The idea has no words.")
    }

    // Set at 88 px in the middle, 44 px in the look.
    expect(words.style.fontSize).toBe("88px")

    words.getBoundingClientRect = () => rect([90, 200, 780, 48])
    vi.advanceTimersByTime(WIPED + hold)

    expect(
      animations()
        .find((animation) => animation.node === words)
        ?.keyframes.at(-1),
    ).toEqual({ transform: "translate(635px, 372px) scale(0.500)", opacity: 0 })
  })

  it("shrinks the words where they are when the look has no place for them", () => {
    const { spot } = setup()

    spot.add(card("a"))
    vi.advanceTimersByTime(WIPED + hold)

    expect(animations().at(-1)?.keyframes.at(-1)).toEqual({
      transform: "scale(.6)",
      opacity: 0,
    })
  })

  it("lands ideas that come together in the order they came, one at a time", () => {
    const { stage, spot, land } = setup()

    spot.add(card("a"))
    spot.add(card("b"))
    spot.add(card("c"))

    expect(document.querySelectorAll("[data-wall-spot]")).toHaveLength(1)
    expect(labelOf("a")).toBe("New idea · 2 more waiting")
    expect(spot.waiting()).toBe(3)

    vi.advanceTimersByTime(20_000)

    expect(landed(land)).toEqual(["a", "b", "c"])
    expect(document.querySelectorAll("[data-wall-spot]")).toHaveLength(0)
    expect(stage.hasAttribute("data-spotlit")).toBe(false)
  })

  it("takes half a second off the hold for each idea waiting", () => {
    const { spot, land } = setup()

    spot.add(card("a"))
    spot.add(card("b"))
    spot.add(card("c"))
    vi.advanceTimersByTime(WIPED + hold - 2 * holdCut - 1)

    expect(land).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)

    expect(landed(land)).toEqual(["a"])
  })

  it("never holds an idea less than 1.2 seconds", () => {
    const { spot, land } = setup()

    for (const id of ["a", "b", "c", "d", "e", "f", "g"]) {
      spot.add(card(id))
    }

    vi.advanceTimersByTime(WIPED + holdMin - 1)

    expect(land).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)

    expect(landed(land)).toEqual(["a"])
  })

  it("shortens the hold already running when another idea arrives", () => {
    const { spot, land } = setup()

    spot.add(card("a"))
    vi.advanceTimersByTime(WIPED + 1000)
    spot.add(card("b"))

    expect(labelOf("a")).toBe("New idea · 1 more waiting")

    vi.advanceTimersByTime(hold - holdCut - 1000 - 1)

    expect(land).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)

    expect(landed(land)).toEqual(["a"])
  })

  it("takes a waiting idea out of the queue: it never lands", () => {
    const { spot, land } = setup()

    spot.add(card("a"))
    spot.add(card("b"))

    expect(spot.remove("b")).toBe(true)
    expect(labelOf("a")).toBe("New idea")

    vi.advanceTimersByTime(20_000)

    expect(landed(land)).toEqual(["a"])
  })

  it("fades the idea up where it stands when it is removed, and brings on the next", () => {
    const { spot, land } = setup()

    spot.add(card("a"))
    spot.add(card("b"))
    vi.advanceTimersByTime(1000)

    expect(spot.remove("a")).toBe(true)
    expect(shownOf("a").classList.contains("wall-spot-leaving")).toBe(true)
    expect(animations().at(-1)?.options.duration).toBe(drop)

    vi.advanceTimersByTime(drop + 20)

    expect(shown("a")).toBeNull()
    expect(shown("b")).toBeNull()

    vi.advanceTimersByTime(20)

    expect(shown("b")).not.toBeNull()

    vi.advanceTimersByTime(20_000)

    expect(landed(land)).toEqual(["b"])
  })

  it("lets the look take down an idea already on its way there", () => {
    const { spot, land } = setup()

    spot.add(card("a"))
    vi.advanceTimersByTime(WIPED + hold)

    expect(landed(land)).toEqual(["a"])
    expect(spot.remove("a")).toBe(false)
    expect(shown("a")).toBeNull()
  })

  it("says nothing of an idea it never had", () => {
    const { spot } = setup()

    expect(spot.remove("z")).toBe(false)
  })

  it("asks the host to take the idea up down from its own remove", () => {
    const { spot, requestRemove } = setup()

    spot.add(card("a"))
    shownOf("a").querySelector<HTMLButtonElement>(".wall-spot-remove")?.click()

    expect(requestRemove).toHaveBeenCalledWith("a")
  })

  it("lands the idea up and every waiting one at once when it is flushed", () => {
    const { stage, spot, land } = setup()

    spot.add(card("a"))
    spot.add(card("b"))
    spot.add(card("c"))
    vi.advanceTimersByTime(1000)
    spot.flush()

    expect(landed(land)).toEqual(["a", "b", "c"])
    expect(document.querySelectorAll("[data-wall-spot]")).toHaveLength(0)
    expect(stage.hasAttribute("data-spotlit")).toBe(false)
    expect(spot.waiting()).toBe(0)

    vi.advanceTimersByTime(20_000)

    expect(landed(land)).toEqual(["a", "b", "c"])
  })

  it("lands nothing twice when flushed while an idea flies", () => {
    const { spot, land } = setup()

    spot.add(card("a"))
    spot.add(card("b"))
    vi.advanceTimersByTime(WIPED + hold - holdCut)

    expect(landed(land)).toEqual(["a"])

    spot.flush()

    expect(landed(land)).toEqual(["a", "b"])
    expect(document.querySelectorAll("[data-wall-spot]")).toHaveLength(0)

    vi.advanceTimersByTime(20_000)

    expect(landed(land)).toEqual(["a", "b"])
  })

  it("holds, then lands, without a wipe or a flight under reduced motion", () => {
    const { stage, spot, land } = setup({ reduced: true })

    spot.add(card("a"))

    expect(
      document
        .querySelector(".wall-spot")
        ?.classList.contains("wall-spot-reduced"),
    ).toBe(true)
    expect(shownOf("a").querySelector(".wall-spot-wipe")).toBeNull()

    vi.advanceTimersByTime(hold - 1)

    expect(land).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)

    expect(landed(land)).toEqual(["a"])
    expect(shown("a")).toBeNull()
    expect(stage.hasAttribute("data-spotlit")).toBe(false)
    expect(animations()).toHaveLength(0)
  })

  it("stops without landing anything when it is taken down", () => {
    const { stage, spot, land } = setup()

    spot.add(card("a"))
    spot.add(card("b"))
    spot.destroy()

    expect(document.querySelector(".wall-spot")).toBeNull()
    expect(stage.hasAttribute("data-spotlit")).toBe(false)

    vi.advanceTimersByTime(20_000)

    expect(land).not.toHaveBeenCalled()
  })
})
