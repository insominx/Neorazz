import type {
  WallCard,
  WallHostView,
  WallLook,
} from "@razzia/common/types/wall"
import WallStage from "@razzia/web/features/wall/components/WallStage"
import type { LookModule } from "@razzia/web/features/wall/looks/kit"
import { act, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  t: (key: string, options?: Record<string, unknown>) =>
    options ? `${key}:${JSON.stringify(options)}` : key,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: mocks.t, i18n: { language: "en" } }),
}))

// A second look, to switch to: it draws its own heading and close, and says
// how each card came.
vi.mock("@razzia/web/features/wall/looks", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("@razzia/web/features/wall/looks")>()
  const standIn: LookModule = {
    look: "board",
    heading: "none",
    ownClose: true,
    mount: (ctx) => {
      const node = ctx.el("div")

      node.dataset.standIn = ""
      ctx.root.append(node)

      return {
        add: (added, { instant }) => {
          node.append(
            ctx.el("p", null, `${added.id} ${instant ? "at rest" : "new"}`),
          )
        },
      }
    },
  }

  return {
    ...real,
    lookModuleOf: (look: WallLook) =>
      look === "board" ? standIn : real.lookModuleOf(look),
  }
})

// The animation frames requested, run by hand.
let frames: FrameRequestCallback[] = []

const runFrames = (count: number) => {
  for (let step = 0; step < count && frames.length; step += 1) {
    const due = frames

    frames = []

    for (const frame of due) {
      frame(step * 16)
    }
  }
}

// The clock moves on, for the timers the stage and its look set.
const pass = (ms: number) => {
  act(() => {
    vi.advanceTimersByTime(ms)
  })
}

class FakeResizeObserver {
  observe = vi.fn()

  disconnect = vi.fn()
}

const card = (id: string, extra: Partial<WallCard> = {}): WallCard => ({
  id,
  n: 1,
  text: `Idea ${id}`,
  at: "2026-12-20T10:00:00.000Z",
  ...extra,
})

const wall = (extra: Partial<WallHostView> = {}): WallHostView => ({
  id: "ideas",
  prompt: "One change to this course?",
  groups: [],
  phase: "open",
  look: "feed",
  spotlight: false,
  pinned: null,
  cards: [],
  ...extra,
})

const line = (id: string) =>
  document.querySelector<HTMLElement>(`[data-wall-card="${id}"]`)

const stageEl = () => document.querySelector<HTMLElement>("[data-wall-stage]")

const props = () => ({ onRemove: vi.fn(), onPin: vi.fn() })

describe("WallStage", () => {
  beforeEach(() => {
    frames = []
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] })
    vi.stubGlobal("ResizeObserver", FakeResizeObserver)
    vi.stubGlobal("requestAnimationFrame", (frame: FrameRequestCallback) => {
      frames.push(frame)

      return frames.length
    })
  })

  afterEach(() => {
    runFrames(400)
    vi.unstubAllGlobals()
    vi.useRealTimers()
  })

  it("heads the slide with the kicker and the slide's prompt", () => {
    render(<WallStage view={wall()} presenter={false} {...props()} />)

    expect(
      screen.getByRole("heading", { name: "One change to this course?" }),
    ).toHaveAttribute("id", "wall-stage-prompt")
    expect(screen.getByText("wall:label")).toBeInTheDocument()
  })

  it("draws every idea already up at once, in its look", () => {
    render(
      <WallStage
        view={wall({ cards: [card("c1"), card("c2")] })}
        presenter={false}
        {...props()}
      />,
    )

    expect(stageEl()).toHaveAttribute("data-look", "feed")
    expect(line("c1")).toHaveTextContent("Idea c1")
    expect(line("c2")).toHaveTextContent("Idea c2")
    expect(document.querySelector(".wall-feed-char")).toBeNull()
  })

  it("types each new idea in as it arrives", () => {
    const handlers = props()
    const { rerender } = render(
      <WallStage view={wall()} presenter={false} {...handlers} />,
    )

    rerender(
      <WallStage
        view={wall({ cards: [card("c1")] })}
        presenter={false}
        {...handlers}
      />,
    )

    expect(line("c1")?.querySelectorAll(".wall-feed-char")).toHaveLength(7)
  })

  it("takes a changed idea down and puts the new one up", () => {
    const handlers = props()
    const { rerender } = render(
      <WallStage
        view={wall({ cards: [card("c1"), card("c2")] })}
        presenter={false}
        {...handlers}
      />,
    )

    rerender(
      <WallStage
        view={wall({ cards: [card("c2"), card("c3", { text: "Changed" })] })}
        presenter={false}
        {...handlers}
      />,
    )

    expect(line("c1")).toHaveClass("wall-feed-gone")
    expect(line("c3")).not.toBeNull()

    act(() => {
      vi.advanceTimersByTime(420)
    })
    expect(line("c1")).toBeNull()
  })

  it("shows the remove controls only with the host's controls, and passes the requests on", () => {
    const handlers = props()
    const { rerender } = render(
      <WallStage
        view={wall({ cards: [card("c1")] })}
        presenter={false}
        {...handlers}
      />,
    )

    expect(stageEl()).not.toHaveAttribute("data-presenter")

    rerender(
      <WallStage
        view={wall({ cards: [card("c1")] })}
        presenter
        {...handlers}
      />,
    )
    expect(stageEl()).toHaveAttribute("data-presenter")

    line("c1")?.querySelector<HTMLButtonElement>("[data-wall-remove]")?.click()
    line("c1")?.querySelector<HTMLElement>(".wall-feed-body")?.click()

    expect(handlers.onRemove).toHaveBeenCalledWith("c1")
    expect(handlers.onPin).toHaveBeenCalledWith("c1")
  })

  it("enlarges the pinned idea, and puts it back when the pin goes", () => {
    const handlers = props()
    const { rerender } = render(
      <WallStage
        view={wall({ cards: [card("c1")], pinned: "c1" })}
        presenter={false}
        {...handlers}
      />,
    )

    expect(document.querySelector("[data-wall-pinned]")).toHaveAttribute(
      "data-wall-pinned",
      "c1",
    )

    rerender(
      <WallStage
        view={wall({ cards: [card("c1")] })}
        presenter={false}
        {...handlers}
      />,
    )
    act(() => {
      vi.advanceTimersByTime(420)
    })

    expect(document.querySelector("[data-wall-pinned]")).toBeNull()
  })

  it("says the wall is closed and how many ideas it kept, and rolls the credits", () => {
    const handlers = props()
    const cards = [card("c1"), card("c2")]
    const { rerender } = render(
      <WallStage view={wall({ cards })} presenter={false} {...handlers} />,
    )

    expect(document.querySelector("[data-wall-closed]")).toBeNull()

    rerender(
      <WallStage
        view={wall({ cards, phase: "closed" })}
        presenter={false}
        {...handlers}
      />,
    )

    expect(stageEl()).toHaveAttribute("data-closed")
    expect(document.querySelector("[data-wall-closed]")).toHaveTextContent(
      'wall:host.closed:{"count":2}',
    )
    expect(document.querySelector("[data-wall-credits]")).not.toBeNull()
  })

  it("draws a closed wall shown again at rest", () => {
    render(
      <WallStage
        view={wall({ cards: [card("c1")], phase: "closed" })}
        presenter={false}
        settled
        {...props()}
      />,
    )

    expect(document.querySelector("[data-wall-credits]")).not.toBeNull()
    expect(document.querySelector(".wall-feed-char")).toBeNull()
  })

  it("draws the same ideas again, at rest, in a new look", () => {
    const handlers = props()
    const cards = [card("c1")]
    const { rerender } = render(
      <WallStage view={wall({ cards })} presenter={false} {...handlers} />,
    )

    rerender(
      <WallStage
        view={wall({ cards, look: "board" })}
        presenter={false}
        {...handlers}
      />,
    )

    expect(stageEl()).toHaveAttribute("data-look", "board")
    expect(document.querySelector(".wall-feed")).toBeNull()
    expect(document.querySelector("[data-stand-in]")).toHaveTextContent(
      "c1 at rest",
    )
  })

  it("leaves the heading and the close to a look that draws its own", () => {
    render(
      <WallStage
        view={wall({ cards: [card("c1")], look: "board", phase: "closed" })}
        presenter={false}
        {...props()}
      />,
    )

    // The prompt still names the dialog, for screen readers only.
    expect(
      screen.getByRole("heading", { name: "One change to this course?" }),
    ).toHaveClass("sr-only")
    expect(screen.queryByText("wall:label")).toBeNull()
    expect(document.querySelector("[data-wall-closed]")).toBeNull()
  })

  it("draws a look this build does not know in the default one, without mounting it again", () => {
    const handlers = props()
    const cards = [card("c1")]
    const { rerender } = render(
      <WallStage view={wall({ cards })} presenter={false} {...handlers} />,
    )
    const before = document.querySelector(".wall-feed")

    // A newer server's look.
    rerender(
      <WallStage
        view={wall({ cards, look: "mosaic" as WallLook })}
        presenter={false}
        {...handlers}
      />,
    )

    expect(document.querySelector(".wall-feed")).toBe(before)
    expect(line("c1")).toHaveTextContent("Idea c1")
  })

  it("fits the slide in the screen, centred", () => {
    const viewport = { width: 960, height: 720 }

    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockImplementation(
      () => viewport.width,
    )
    vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockImplementation(
      () => viewport.height,
    )

    render(<WallStage view={wall()} presenter={false} {...props()} />)

    // Half size: 960 wide, 540 tall, 90 px from the top.
    expect(stageEl()?.style.transform).toBe("translate(0px, 90px) scale(0.5)")
    vi.restoreAllMocks()
  })

  describe("with the spotlight on", () => {
    // Long enough for any idea's turn in the middle, and its flight.
    const TURN = 6000

    // The stand-in look, as the presenter sees it: what it has drawn.
    const drawnText = () =>
      document.querySelector("[data-stand-in]")?.textContent ?? ""

    const spotlit = (id: string) =>
      document.querySelector<HTMLElement>(`[data-wall-spot="${id}"]`)

    const spotlightWall = (extra: Partial<WallHostView> = {}) =>
      wall({ look: "board", spotlight: true, ...extra })

    beforeEach(() => {
      // Jsdom has no Web Animations.
      Object.defineProperty(Element.prototype, "animate", {
        configurable: true,
        writable: true,
        value: () => ({ cancel: vi.fn(), finish: vi.fn() }),
      })
    })

    afterEach(() => {
      Reflect.deleteProperty(Element.prototype, "animate")
    })

    it("shows a new idea in the middle first, then hands it to the look", () => {
      const handlers = props()
      const { rerender } = render(
        <WallStage view={spotlightWall()} presenter={false} {...handlers} />,
      )

      rerender(
        <WallStage
          view={spotlightWall({ cards: [card("c1")] })}
          presenter={false}
          {...handlers}
        />,
      )

      expect(spotlit("c1")).toHaveTextContent("Idea c1")
      expect(stageEl()).toHaveAttribute("data-spotlit")
      expect(drawnText()).toBe("")

      pass(TURN)

      expect(drawnText()).toBe("c1 new")
      expect(spotlit("c1")).toBeNull()
      expect(stageEl()).not.toHaveAttribute("data-spotlit")
    })

    it("hands the look each idea in the order it came", () => {
      const handlers = props()
      const { rerender } = render(
        <WallStage view={spotlightWall()} presenter={false} {...handlers} />,
      )

      rerender(
        <WallStage
          view={spotlightWall({ cards: [card("c1"), card("c2")] })}
          presenter={false}
          {...handlers}
        />,
      )

      expect(spotlit("c1")).toHaveTextContent(
        'wall:stage.spotlight.waiting:{"count":1}',
      )
      expect(spotlit("c2")).toBeNull()

      pass(2 * TURN)

      expect(drawnText()).toBe("c1 newc2 new")
    })

    it("puts the ideas already up in the look, not in the middle", () => {
      render(
        <WallStage
          view={spotlightWall({ cards: [card("c1")] })}
          presenter={false}
          {...props()}
        />,
      )

      expect(drawnText()).toBe("c1 at rest")
      expect(document.querySelector("[data-wall-spot]")).toBeNull()
    })

    it("hands the look every idea waiting at once when it is turned off", () => {
      const handlers = props()
      const cards = [card("c1"), card("c2")]
      const { rerender } = render(
        <WallStage view={spotlightWall()} presenter={false} {...handlers} />,
      )

      rerender(
        <WallStage
          view={spotlightWall({ cards })}
          presenter={false}
          {...handlers}
        />,
      )
      rerender(
        <WallStage
          view={spotlightWall({ cards, spotlight: false })}
          presenter={false}
          {...handlers}
        />,
      )

      expect(drawnText()).toBe("c1 newc2 new")
      expect(document.querySelector("[data-wall-spot]")).toBeNull()
      expect(stageEl()).not.toHaveAttribute("data-spotlit")

      rerender(
        <WallStage
          view={spotlightWall({
            cards: [...cards, card("c3")],
            spotlight: false,
          })}
          presenter={false}
          {...handlers}
        />,
      )

      expect(drawnText()).toBe("c1 newc2 newc3 new")
    })

    it("hands the look every idea waiting when the wall closes", () => {
      const handlers = props()
      const cards = [card("c1"), card("c2")]
      const { rerender } = render(
        <WallStage view={spotlightWall()} presenter={false} {...handlers} />,
      )

      rerender(
        <WallStage
          view={spotlightWall({ cards })}
          presenter={false}
          {...handlers}
        />,
      )
      rerender(
        <WallStage
          view={spotlightWall({ cards, phase: "closed" })}
          presenter={false}
          {...handlers}
        />,
      )

      expect(drawnText()).toBe("c1 newc2 new")
      expect(document.querySelector("[data-wall-spot]")).toBeNull()
    })

    it("never hands the look an idea removed while it waited", () => {
      const handlers = props()
      const { rerender } = render(
        <WallStage view={spotlightWall()} presenter={false} {...handlers} />,
      )

      rerender(
        <WallStage
          view={spotlightWall({ cards: [card("c1"), card("c2")] })}
          presenter={false}
          {...handlers}
        />,
      )
      rerender(
        <WallStage
          view={spotlightWall({ cards: [card("c1")] })}
          presenter={false}
          {...handlers}
        />,
      )

      pass(2 * TURN)

      expect(drawnText()).toBe("c1 new")
    })

    it("lets the presenter remove the idea in the middle", () => {
      const handlers = props()
      const { rerender } = render(
        <WallStage view={spotlightWall()} presenter {...handlers} />,
      )

      rerender(
        <WallStage
          view={spotlightWall({ cards: [card("c1")] })}
          presenter
          {...handlers}
        />,
      )
      spotlit("c1")
        ?.querySelector<HTMLButtonElement>(".wall-spot-remove")
        ?.click()

      expect(handlers.onRemove).toHaveBeenCalledWith("c1")
    })

    it("draws every idea at rest in a new look, the waiting ones too", () => {
      const handlers = props()
      const { rerender } = render(
        <WallStage
          view={spotlightWall({ look: "feed" })}
          presenter={false}
          {...handlers}
        />,
      )

      rerender(
        <WallStage
          view={spotlightWall({ look: "feed", cards: [card("c1")] })}
          presenter={false}
          {...handlers}
        />,
      )

      expect(spotlit("c1")).not.toBeNull()

      rerender(
        <WallStage
          view={spotlightWall({ cards: [card("c1")] })}
          presenter={false}
          {...handlers}
        />,
      )

      expect(drawnText()).toBe("c1 at rest")
      expect(document.querySelector("[data-wall-spot]")).toBeNull()
      expect(stageEl()).not.toHaveAttribute("data-spotlit")
    })

    it("draws a wall shown again without it", () => {
      const handlers = props()
      const { rerender } = render(
        <WallStage
          view={spotlightWall()}
          presenter={false}
          settled
          {...handlers}
        />,
      )

      rerender(
        <WallStage
          view={spotlightWall({ cards: [card("c1")] })}
          presenter={false}
          settled
          {...handlers}
        />,
      )

      expect(drawnText()).toBe("c1 at rest")
      expect(document.querySelector("[data-wall-spot]")).toBeNull()
    })
  })
})
