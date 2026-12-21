import { EVENTS } from "@razzia/common/constants"
import type { WallHostView, WallLook } from "@razzia/common/types/wall"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import HostWall from "@razzia/web/features/wall/components/HostWall"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { act, fireEvent, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  emit: vi.fn(),
  toastError: vi.fn(),
  choices: ["feed"] as string[],
}))

vi.mock("@razzia/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: mocks.emit }, isConnected: true }),
  useEvent: vi.fn(),
}))

vi.mock("@razzia/web/components/Atmosphere", () => ({ default: () => null }))

vi.mock("@razzia/web/features/game/hooks/use-show-intensity", () => ({
  useCalmVisuals: () => false,
}))

vi.mock("react-hot-toast", () => ({ default: { error: mocks.toastError } }))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

vi.mock("@razzia/web/features/wall/looks", () => ({
  lookChoices: () => mocks.choices,
}))

// The stage draws; here it only shows what it was given and passes clicks on.
vi.mock("@razzia/web/features/wall/components/WallStage", () => ({
  WALL_PROMPT_ID: "wall-stage-prompt",
  default: ({
    view,
    presenter,
    settled,
    onRemove,
    onPin,
  }: {
    view: WallHostView
    presenter: boolean
    settled: boolean
    onRemove: (_id: string) => void
    onPin: (_id: string | null) => void
  }) => (
    <div data-stage={presenter ? "presenter" : "plain"}>
      <h2 id="wall-stage-prompt">{view.prompt}</h2>
      <p>{settled ? "at rest" : "live"}</p>
      <button type="button" onClick={() => onRemove("c1")}>
        remove c1
      </button>
      <button type="button" onClick={() => onPin("c1")}>
        pin c1
      </button>
      <button type="button" onClick={() => onPin(null)}>
        unpin
      </button>
    </div>
  ),
}))

type Ack = (_outcome: string) => void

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

const show = (view: WallHostView | null) => {
  act(() => {
    useWallStore.getState().applyHost(view)
  })
}

const answerWith = (outcome: string) => {
  mocks.emit.mockImplementation(
    (_event: string, _payload: unknown, ack?: Ack) => {
      ack?.(outcome)
    },
  )
}

const press = async (name: string) => {
  await act(async () => {
    fireEvent.click(screen.getByRole("button", { name }))
    await Promise.resolve()
  })
}

const sent = (event: string) =>
  mocks.emit.mock.calls
    .filter(([name]) => name === event)
    .map(([, payload]) => payload as unknown)

describe("HostWall", () => {
  beforeEach(() => {
    mocks.emit.mockReset()
    mocks.toastError.mockReset()
    mocks.choices = ["feed"]
    useWallStore.getState().reset()
    useManagerStore.getState().reset()
    useManagerStore.setState({ gameId: "g1", hostControls: true })
  })

  it("shows nothing while no wall is up", () => {
    const { container } = render(<HostWall />)

    expect(container).toBeEmptyDOMElement()
  })

  it("covers the quiz with the wall, a dialog named by its prompt", () => {
    render(<HostWall />)
    show(wall())

    expect(screen.getByRole("dialog")).toHaveAccessibleName(
      "One change to this course?",
    )
  })

  it("shows its controls only while the host's own controls are up", () => {
    useManagerStore.setState({ hostControls: false })
    render(<HostWall />)
    show(wall())

    expect(document.querySelector("[data-wall-controls]")).toBeNull()
    expect(document.querySelector('[data-stage="plain"]')).not.toBeNull()

    act(() => {
      useManagerStore.setState({ hostControls: true })
    })

    expect(document.querySelector("[data-wall-controls]")).not.toBeNull()
    expect(document.querySelector('[data-stage="presenter"]')).not.toBeNull()
  })

  it("closes an open wall, and clears a closed one", async () => {
    answerWith("accepted")
    render(<HostWall />)
    show(wall())

    await press("wall:host.close")
    expect(sent(EVENTS.MANAGER.CLOSE_WALL)).toEqual([
      { gameId: "g1", wallId: "ideas" },
    ])

    show(wall({ phase: "closed" }))
    await press("wall:host.done")
    expect(sent(EVENTS.MANAGER.DISMISS_WALL)).toEqual([
      { gameId: "g1", wallId: "ideas" },
    ])
  })

  it("says why a command was refused, and asks the server what it holds", async () => {
    answerWith("notCurrent")
    render(<HostWall />)
    show(wall())

    await press("wall:host.close")

    expect(mocks.toastError).toHaveBeenCalledWith(
      "wall:host.outcome.notCurrent",
      { id: "wall-command" },
    )
    expect(sent(EVENTS.WALL.SYNC)).toEqual([{ gameId: "g1" }])
  })

  it("takes a card down with the controls up, and not without", async () => {
    answerWith("accepted")
    render(<HostWall />)
    show(wall())

    await press("remove c1")
    expect(sent(EVENTS.MANAGER.WALL_REMOVE)).toEqual([
      { gameId: "g1", cardId: "c1" },
    ])

    act(() => {
      useManagerStore.setState({ hostControls: false })
    })
    await press("remove c1")
    expect(sent(EVENTS.MANAGER.WALL_REMOVE)).toHaveLength(1)
  })

  it("enlarges a card with the controls up, and lets any click put it back", async () => {
    answerWith("accepted")
    render(<HostWall />)
    show(wall())

    await press("pin c1")
    expect(sent(EVENTS.MANAGER.WALL_PIN)).toEqual([
      { gameId: "g1", cardId: "c1" },
    ])

    act(() => {
      useManagerStore.setState({ hostControls: false })
    })
    show(wall({ pinned: "c1" }))

    await press("pin c1")
    await press("unpin")
    expect(sent(EVENTS.MANAGER.WALL_PIN)).toEqual([
      { gameId: "g1", cardId: "c1" },
      { gameId: "g1", cardId: null },
      { gameId: "g1", cardId: null },
    ])
  })

  it("offers the looks this wall can take, and switches", async () => {
    answerWith("accepted")
    mocks.choices = ["feed", "board"] satisfies WallLook[]
    render(<HostWall />)
    show(wall())

    const current = document.querySelector('[data-wall-look="feed"]')

    expect(current).toHaveAttribute("aria-pressed", "true")
    expect(screen.getByRole("group")).toHaveAccessibleName("wall:host.looks")

    await press("wall:looks.board")
    await press("wall:looks.feed")

    expect(sent(EVENTS.MANAGER.WALL_VIEW)).toEqual([
      { gameId: "g1", look: "board" },
    ])
  })

  it("turns the spotlight on and off, and shows which it is", async () => {
    answerWith("accepted")
    render(<HostWall />)
    show(wall())

    const toggle = () =>
      screen.getByRole("button", { name: "wall:host.spotlight" })

    expect(toggle()).toHaveAttribute("aria-pressed", "false")

    await press("wall:host.spotlight")
    show(wall({ spotlight: true }))

    expect(toggle()).toHaveAttribute("aria-pressed", "true")

    await press("wall:host.spotlight")

    expect(sent(EVENTS.MANAGER.WALL_VIEW)).toEqual([
      { gameId: "g1", spotlight: true },
      { gameId: "g1", spotlight: false },
    ])
  })

  it("offers no spotlight once the wall is closed", () => {
    render(<HostWall />)
    show(wall({ phase: "closed", spotlight: true }))

    expect(document.querySelector("[data-wall-spotlight]")).toBeNull()
  })

  it("offers no picker while only one look fits", () => {
    render(<HostWall />)
    show(wall())

    expect(screen.queryByRole("group")).toBeNull()
  })

  it("draws a closed wall shown again at rest, with no control and no pin", async () => {
    answerWith("accepted")
    render(<HostWall />)
    act(() => {
      useWallStore.getState().setReview(wall({ phase: "closed" }))
    })

    expect(screen.getByText("at rest")).toBeInTheDocument()
    expect(document.querySelector("[data-wall-controls]")).toBeNull()

    await press("pin c1")
    await press("remove c1")
    expect(mocks.emit).not.toHaveBeenCalled()
  })
})
