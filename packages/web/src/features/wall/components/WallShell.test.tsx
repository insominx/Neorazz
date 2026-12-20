import { EVENTS } from "@razzia/common/constants"
import type { WallPhoneView } from "@razzia/common/types/wall"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import WallShell from "@razzia/web/features/wall/components/WallShell"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { act, render, screen } from "@testing-library/react"
import { beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ emit: vi.fn() }))

vi.mock("@razzia/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: { emit: mocks.emit } }),
  useEvent: vi.fn(),
}))

vi.mock("@razzia/web/features/wall/components/PlayerWallSheet", () => ({
  default: () => <p>wall sheet</p>,
}))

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
})
