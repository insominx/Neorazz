import { EVENTS } from "@razzia/common/constants"
import { STATUS } from "@razzia/common/types/game/status"
import type { WallHostView } from "@razzia/common/types/wall"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { useQuestionStore } from "@razzia/web/features/game/stores/question"
import { usePollStore } from "@razzia/web/features/poll/stores/poll"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { act, cleanup, render, screen } from "@testing-library/react"
import type { ReactNode } from "react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  emit: vi.fn(),
  handlers: new Map<string, (_payload?: unknown) => void>(),
}))

vi.mock("@razzia/web/features/deck/embed", () => ({ IS_DECK_EMBED: false }))

vi.mock("@razzia/web/features/game/contexts/socket-context", () => ({
  socketClient: { emit: mocks.emit, connected: false },
  useEvent: (event: string, handler: (_payload?: unknown) => void) => {
    mocks.handlers.set(event, handler)
  },
  useSocket: () => ({ socket: { emit: mocks.emit }, isConnected: true }),
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
  useNavigate: () => mocks.navigate,
  useParams: () => ({ gameId: "g1" }),
  useBlocker: () => ({ status: "idle" }),
}))

vi.mock("@razzia/web/features/game/components/GameWrapper", () => ({
  default: ({ children }: { children: ReactNode }) => (
    <div data-testid="game">{children}</div>
  ),
}))

vi.mock("@razzia/web/features/game/components/GameScreenBoundary", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
}))

vi.mock("@razzia/web/features/game/components/states/Responses", () => ({
  default: () => null,
}))

vi.mock("@razzia/web/features/game/utils/constants", () => ({
  GAME_STATE_COMPONENTS_MANAGER: {
    SHOW_RESPONSES: () => <p>the results screen</p>,
  },
  getManagerSkipEvent: () => "manager:skip",
  isKeyOf: (obj: object, key: string) => key in obj,
}))

vi.mock("@razzia/web/components/Atmosphere", () => ({ default: () => null }))

vi.mock("@razzia/web/features/game/hooks/use-show-intensity", () => ({
  useCalmVisuals: () => false,
}))

vi.mock("react-hot-toast", () => ({
  default: { success: vi.fn(), error: vi.fn() },
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => ({ t: (key: string) => key }),
}))

// The wall itself is drawn by its own tests; here it only says it is up.
vi.mock("@razzia/web/features/wall/components/HostWall", () => ({
  default: () => <p>the idea wall</p>,
}))

interface RouteOptions {
  component: () => ReactNode
  onLeave: (_match: { params: { gameId: string } }) => void
}

const loadRoute = async () => {
  const { Route } = await import("@razzia/web/pages/party/manager/$gameId")

  return (Route as unknown as { options: RouteOptions }).options
}

const mount = async () => {
  const { component: Page } = await loadRoute()

  return render(<Page />)
}

const lecture = {
  inviteCode: "123456",
  total: 2,
  played: [0],
  current: 0,
  finished: false,
}

const ideas: WallHostView = {
  id: "ideas",
  prompt: "One change to this course?",
  groups: [],
  phase: "open",
  look: "feed",
  spotlight: false,
  pinned: null,
  cards: [],
}

const hostRoom = (extra: object = {}) =>
  useManagerStore.setState({
    gameId: "g1",
    status: { name: STATUS.SHOW_RESPONSES, data: {} } as never,
    hostControls: true,
    players: [],
    ...extra,
  })

describe("manager game page and idea walls", () => {
  beforeEach(() => {
    mocks.navigate.mockClear()
    mocks.emit.mockClear()
    mocks.handlers.clear()
    usePollStore.getState().reset()
    useWallStore.getState().reset()
    useManagerStore.getState().reset()
    useQuestionStore.setState({ questionStates: null })
  })

  afterEach(() => {
    cleanup()
  })

  it("asks where the wall stands when it opens on a lecture room, and not in a normal game", async () => {
    hostRoom({ lecture })
    const { unmount } = await mount()

    expect(mocks.emit).toHaveBeenCalledWith(EVENTS.WALL.SYNC, { gameId: "g1" })
    unmount()
    mocks.emit.mockClear()

    hostRoom({ lecture: null })
    await mount()

    expect(mocks.emit).not.toHaveBeenCalledWith(
      EVENTS.WALL.SYNC,
      expect.anything(),
    )
  })

  it("shows the wall above the results screen, which stays mounted but inert", async () => {
    hostRoom({ lecture })
    const { container } = await mount()

    act(() => {
      mocks.handlers.get(EVENTS.WALL.HOST)?.(ideas)
    })

    expect(await screen.findByText("the idea wall")).toBeInTheDocument()
    expect(screen.getByText("the results screen")).toBeInTheDocument()
    expect(container.querySelector("[inert]")).toContainElement(
      screen.getByTestId("game"),
    )
  })

  it("takes the wall that comes with a reconnect, and clears it when there is none", async () => {
    hostRoom({ lecture })
    await mount()
    const payload = {
      gameId: "g1",
      status: { name: STATUS.SHOW_RESPONSES, data: {} },
      players: [],
      currentQuestion: { current: 1, total: 2 },
      visuals: {},
      lecture,
    }

    act(() => {
      mocks.handlers.get(EVENTS.MANAGER.SUCCESS_RECONNECT)?.({
        ...payload,
        wall: ideas,
      })
    })

    expect(useWallStore.getState().host).toEqual(ideas)

    act(() => {
      mocks.handlers.get(EVENTS.MANAGER.SUCCESS_RECONNECT)?.(payload)
    })

    expect(useWallStore.getState().host).toBeNull()
  })

  it("clears the wall when the server resets the game", async () => {
    hostRoom({ lecture })
    await mount()
    act(() => {
      useWallStore.getState().applyHost(ideas)
    })

    act(() => {
      mocks.handlers.get(EVENTS.GAME.RESET)?.("errors:game.notFound")
    })

    expect(useWallStore.getState().host).toBeNull()
  })

  it("leaves no wall behind when the route is left", async () => {
    const { onLeave } = await loadRoute()
    useWallStore.getState().applyHost(ideas)

    onLeave({ params: { gameId: "g1" } })

    expect(useWallStore.getState().host).toBeNull()
  })
})
