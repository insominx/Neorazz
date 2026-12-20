import { EVENTS } from "@razzia/common/constants"
import type { WallPhoneView } from "@razzia/common/types/wall"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import PlayerWallSheet from "@razzia/web/features/wall/components/PlayerWallSheet"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  emit: vi.fn(),
  connected: true,
}))

vi.mock("@razzia/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({
    socket: { emit: mocks.emit },
    isConnected: mocks.connected,
  }),
  useEvent: vi.fn(),
}))

vi.mock("@razzia/web/components/Atmosphere", () => ({ default: () => null }))

vi.mock("@razzia/web/features/game/hooks/use-show-intensity", () => ({
  useCalmVisuals: () => false,
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string, options?: Record<string, unknown>) =>
      options ? `${key}:${JSON.stringify(options)}` : key,
  }),
}))

type Ack = (_outcome: string) => void

// The name switch sits in a form, where Radix measures it; jsdom cannot.
class FakeResizeObserver {
  observe = vi.fn()

  unobserve = vi.fn()

  disconnect = vi.fn()
}

const open = (extra: Partial<WallPhoneView> = {}): WallPhoneView => ({
  id: "ideas",
  prompt: "One change to this course?",
  groups: [],
  phase: "open",
  mine: null,
  ...extra,
})

const show = (view: WallPhoneView | null) => {
  act(() => {
    useWallStore.getState().applyPhone(view)
  })
}

const find = (selector: string): HTMLElement => {
  const element = document.querySelector<HTMLElement>(selector)

  if (!element) {
    throw new Error(`Nothing on screen matches ${selector}.`)
  }

  return element
}

const box = () => find("[data-wall-text]")
const sendButton = () => find("[data-wall-send]")
const note = () => find("[data-wall-note]")

const type = (text: string) => {
  fireEvent.change(box(), { target: { value: text } })
}

// A press, and the microtask in which the server's answer is acted on.
const press = async (element: Element) => {
  await act(async () => {
    fireEvent.click(element)
    await Promise.resolve()
  })
}

const answerWith = (outcome: string) => {
  mocks.emit.mockImplementation(
    (event: string, _payload: unknown, ack?: Ack) => {
      if (event === EVENTS.WALL.SEND) {
        ack?.(outcome)
      }
    },
  )
}

const sends = () =>
  mocks.emit.mock.calls
    .filter(([event]) => event === EVENTS.WALL.SEND)
    .map(([, payload]) => payload as Record<string, unknown>)

describe("PlayerWallSheet", () => {
  beforeEach(() => {
    vi.stubGlobal("ResizeObserver", FakeResizeObserver)
    mocks.emit.mockReset()
    mocks.connected = true
    useWallStore.getState().reset()
    usePlayerStore.getState().reset()
    usePlayerStore.setState({ gameId: "g1", player: { username: "Ada" } })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    window.sessionStorage.clear()
  })

  it("shows nothing while no wall is showing", () => {
    const { container } = render(<PlayerWallSheet />)

    expect(container).toBeEmptyDOMElement()
  })

  it("takes the screen with the slide's prompt and a box for one idea", () => {
    render(<PlayerWallSheet />)
    show(open())

    const dialog = screen.getByRole("dialog")

    expect(dialog).toHaveAccessibleName("One change to this course?")
    expect(box()).toHaveAttribute("maxLength", "60")
    expect(box()).toHaveAccessibleName("One change to this course?")
  })

  it("says before sending that the name goes on the screen, and shows it by default", () => {
    render(<PlayerWallSheet />)
    show(open())

    expect(find("[data-wall-named]")).toHaveAttribute("aria-checked", "true")
    expect(note()).toHaveTextContent('wall:phone.noteNamed:{"name":"Ada"}')
    expect(box()).toHaveAccessibleDescription(
      'wall:phone.noteNamed:{"name":"Ada"}',
    )
  })

  it("sends without the name once the switch is off, and says so", async () => {
    answerWith("accepted")
    render(<PlayerWallSheet />)
    show(open())

    fireEvent.click(find("[data-wall-named]"))
    expect(note()).toHaveTextContent("wall:phone.noteAnonymous")

    type("More labs")
    await press(sendButton())

    expect(sends()).toEqual([
      expect.objectContaining({ text: "More labs", named: false }),
    ])
  })

  it("offers the slide's groups, picked and unpicked by a tap", async () => {
    answerWith("accepted")
    render(<PlayerWallSheet />)
    show(open({ groups: ["Now", "Next term", "Never"] }))

    const later = find('[data-wall-group="1"]')

    expect(later).toHaveTextContent("Next term")
    expect(later).toHaveAttribute("aria-pressed", "false")

    fireEvent.click(later)
    expect(later).toHaveAttribute("aria-pressed", "true")

    fireEvent.click(later)
    expect(later).toHaveAttribute("aria-pressed", "false")

    fireEvent.click(find('[data-wall-group="2"]'))
    type("Drop the final")
    await press(sendButton())

    expect(sends()).toEqual([
      expect.objectContaining({ text: "Drop the final", group: 2 }),
    ])
  })

  it("asks for no group when the slide names none", () => {
    render(<PlayerWallSheet />)
    show(open())

    expect(document.querySelector("[data-wall-group]")).toBeNull()
  })

  it("sends the card to the server for this game and wall", async () => {
    answerWith("accepted")
    render(<PlayerWallSheet />)
    show(open())

    type("More labs")
    await press(sendButton())

    expect(sends()).toEqual([
      {
        gameId: "g1",
        wallId: "ideas",
        text: "More labs",
        group: null,
        named: true,
        nonce: expect.any(String) as unknown,
      },
    ])
  })

  it("sends with Enter, as the keyboard's Send key says", async () => {
    answerWith("accepted")
    render(<PlayerWallSheet />)
    show(open())

    type("More labs")
    await act(async () => {
      fireEvent.keyDown(box(), { key: "Enter" })
      await Promise.resolve()
    })

    expect(sends()).toHaveLength(1)
  })

  it("will not send a blank card, or while the connection is down", () => {
    render(<PlayerWallSheet />)
    show(open())

    type("   ")
    expect(sendButton()).toBeDisabled()

    mocks.connected = false
    type("More labs")
    expect(sendButton()).toBeDisabled()
    // The frame says it once, at the top.
    expect(screen.getAllByText("common:reconnecting")).toHaveLength(1)
  })

  it("keeps the draft and says why when the card does not go up", async () => {
    answerWith("tooFast")
    render(<PlayerWallSheet />)
    show(open())

    type("More labs")
    await press(sendButton())

    expect(find("[data-wall-outcome]")).toHaveAttribute(
      "data-wall-outcome",
      "tooFast",
    )
    expect(screen.getByText("wall:phone.outcome.tooFast")).toBeInTheDocument()
    expect(box()).toHaveValue("More labs")
  })

  it("shows the sent card back, with its group and name, and offers a change", () => {
    render(<PlayerWallSheet />)
    show(
      open({
        groups: ["Now", "Later"],
        mine: { text: "More labs", group: 1, named: true },
      }),
    )

    const card = find("[data-wall-mine]")

    expect(card).toHaveTextContent("More labs")
    expect(card).toHaveTextContent("Later")
    expect(card).toHaveTextContent("Ada")
    expect(document.querySelector("[data-wall-text]")).toBeNull()
    expect(find("[data-wall-change]")).toBeEnabled()
  })

  it("says a card sent without the name went up without it", () => {
    render(<PlayerWallSheet />)
    show(open({ mine: { text: "More labs", named: false } }))

    expect(find("[data-wall-mine]")).toHaveTextContent("wall:phone.anonymous")
    expect(find("[data-wall-mine]")).not.toHaveTextContent("Ada")
  })

  it("changes a sent card in place, or keeps it", async () => {
    answerWith("accepted")
    render(<PlayerWallSheet />)
    show(open({ mine: { text: "More labs", named: true } }))

    fireEvent.click(find("[data-wall-change]"))

    expect(box()).toHaveValue("More labs")
    expect(sendButton()).toHaveTextContent("wall:phone.sendChange")

    fireEvent.click(find("[data-wall-keep]"))
    expect(find("[data-wall-mine]")).toHaveTextContent("More labs")

    fireEvent.click(find("[data-wall-change]"))
    type("Fewer labs")
    await press(sendButton())

    expect(sends()).toEqual([expect.objectContaining({ text: "Fewer labs" })])
  })

  it("thanks the writer once the wall closes, with no change offered", () => {
    render(<PlayerWallSheet />)
    show(open({ phase: "closed", mine: { text: "More labs", named: true } }))

    expect(screen.getByText("wall:phone.closedThanks")).toBeInTheDocument()
    expect(document.querySelector("[data-wall-change]")).toBeNull()
    expect(document.querySelector("[data-wall-text]")).toBeNull()
  })

  it("says the wall closed to a phone that sent nothing", () => {
    render(<PlayerWallSheet />)
    show(open({ phase: "closed" }))

    expect(screen.getByText("wall:phone.closedNone")).toBeInTheDocument()
    expect(document.querySelector("[data-wall-text]")).toBeNull()
  })

  it("tells the writer when the presenter took their card down, and takes no other", () => {
    render(<PlayerWallSheet />)
    show(open({ removed: true, mine: null }))

    expect(find("[data-wall-removed]")).toHaveTextContent("wall:phone.removed")
    expect(document.querySelector("[data-wall-text]")).toBeNull()
    expect(document.querySelector("[data-wall-mine]")).toBeNull()
  })
})
