import { EVENTS } from "@razzia/common/constants"
import type { WallHostView, WallPhoneView } from "@razzia/common/types/wall"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useSoundStore } from "@razzia/web/features/game/stores/sound"
import WallShell from "@razzia/web/features/wall/components/WallShell"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { act, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ emit: vi.fn(), embed: false }))

vi.mock("@razzia/web/features/deck/embed", () => ({
  get IS_DECK_EMBED() {
    return mocks.embed
  },
}))

vi.mock("@razzia/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: mocks.emit } }),
  useEvent: vi.fn(),
}))

vi.mock("@razzia/web/features/wall/components/PlayerWallSheet", () => ({
  default: () => <p>wall sheet</p>,
}))

vi.mock("@razzia/web/features/wall/components/HostWall", () => ({
  default: () => <p>host wall</p>,
}))

const hostView: WallHostView = {
  id: "ideas",
  prompt: "One change to this course?",
  groups: [],
  phase: "open",
  look: "feed",
  spotlight: false,
  pinned: null,
  cards: [],
}

const view: WallPhoneView = {
  id: "ideas",
  prompt: "One change to this course?",
  groups: [],
  phase: "open",
  mine: null,
}

const syncs = () =>
  mocks.emit.mock.calls.filter(([event]) => event === EVENTS.WALL.SYNC)

describe("WallShell", () => {
  beforeEach(() => {
    mocks.emit.mockClear()
    mocks.embed = false
    useSoundStore.getState().setWallStage(false)
    useWallStore.getState().reset()
    usePlayerStore.getState().reset()
    useManagerStore.getState().reset()
  })

  it("leaves the game's own screens as they were while no wall is showing", () => {
    const { container } = render(
      <WallShell role="player">
        <p>the quiz</p>
      </WallShell>,
    )

    expect(screen.getByText("the quiz")).toBeVisible()
    expect(container.querySelector("[inert]")).toBeNull()
  })

  it("makes the game's screens inert, but keeps them mounted, while a wall shows", () => {
    const { container } = render(
      <WallShell role="player">
        <p>the quiz</p>
      </WallShell>,
    )

    act(() => {
      useWallStore.getState().applyPhone(view)
    })

    const inert = container.querySelector("[inert]")

    expect(inert).toHaveTextContent("the quiz")
    // The sheet is beside the inert part, not inside it.
    expect(inert).not.toHaveTextContent("wall sheet")
    expect(screen.getByText("wall sheet")).toBeInTheDocument()

    act(() => {
      useWallStore.getState().applyPhone(null)
    })

    expect(container.querySelector("[inert]")).toBeNull()
  })

  it("asks the server for the wall once the phone knows its game", () => {
    render(
      <WallShell role="player">
        <p>the quiz</p>
      </WallShell>,
    )
    expect(syncs()).toEqual([])

    act(() => {
      usePlayerStore.getState().setGameId("g1")
    })

    expect(syncs()).toEqual([[EVENTS.WALL.SYNC, { gameId: "g1" }]])
  })

  it("asks only in a lecture room on the host page, where a wall can run", () => {
    useManagerStore.setState({ gameId: "g1" })

    render(
      <WallShell role="host">
        <p>the quiz</p>
      </WallShell>,
    )

    expect(syncs()).toEqual([])
  })

  it("puts the host's wall over the quiz and holds the quiz's sound under it", async () => {
    const { container, unmount } = render(
      <WallShell role="host">
        <p>the quiz</p>
      </WallShell>,
    )

    expect(screen.queryByText("host wall")).toBeNull()

    act(() => {
      useWallStore.getState().applyHost(hostView)
    })

    expect(await screen.findByText("host wall")).toBeInTheDocument()
    expect(container.querySelector("[inert]")).toHaveTextContent("the quiz")
    expect(useSoundStore.getState().wallStage).toBe(true)

    act(() => {
      useWallStore.getState().applyHost(null)
    })
    expect(useSoundStore.getState().wallStage).toBe(false)

    act(() => {
      useWallStore.getState().applyHost(hostView)
    })
    unmount()
    expect(useSoundStore.getState().wallStage).toBe(false)
  })

  it("never holds the sound for a phone's wall", () => {
    render(
      <WallShell role="player">
        <p>the quiz</p>
      </WallShell>,
    )

    act(() => {
      useWallStore.getState().applyPhone(view)
    })

    expect(useSoundStore.getState().wallStage).toBe(false)
  })

  it("hides the quiz under the host's wall in a deck's frame, where the wall is clear", async () => {
    mocks.embed = true

    const { container } = render(
      <WallShell role="host">
        <p>the lobby, with its PIN</p>
      </WallShell>,
    )

    act(() => {
      useWallStore.getState().applyHost(hostView)
    })
    await screen.findByText("host wall")

    const hidden = container.querySelector("[data-wall-hides-quiz]")

    expect(hidden).toHaveClass("invisible")
    expect(hidden).toHaveTextContent("the lobby, with its PIN")
  })
})
