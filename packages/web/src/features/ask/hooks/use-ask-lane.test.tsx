import { STATUS } from "@razzia/common/types/game/status"
import { useAskLane } from "@razzia/web/features/ask/hooks/use-ask-lane"
import { useAskStore } from "@razzia/web/features/ask/stores/ask"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { act, renderHook } from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

const mocks = vi.hoisted(() => ({ socket: { emit: () => undefined } }))

vi.mock("@razzia/web/features/game/contexts/socket-context", () => ({
  useSocket: () => ({ socket: mocks.socket, isConnected: true }),
  useEvent: vi.fn(),
}))

describe("useAskLane", () => {
  beforeEach(() => {
    useAskStore.getState().reset()
    useWallStore.getState().reset()
    usePlayerStore.getState().reset()
    usePlayerStore.getState().setStatus(STATUS.WAIT, { text: "lobby" })
  })

  afterEach(() => {
    window.sessionStorage.clear()
  })

  it("hides the question button while an idea wall has the phone's screen", () => {
    renderHook(() => {
      useAskLane("g1")
    })
    act(() => {
      useAskStore.getState().setBox({ open: true })
    })
    expect(useAskStore.getState().offered).toBe(true)

    act(() => {
      useAskStore.getState().openSheet()
      useWallStore.getState().applyPhone({
        id: "ideas",
        prompt: "One change to this course?",
        groups: [],
        phase: "open",
        mine: null,
      })
    })
    expect(useAskStore.getState().offered).toBe(false)
    expect(useAskStore.getState().sheetOpen).toBe(false)

    act(() => {
      useWallStore.getState().applyPhone(null)
    })
    expect(useAskStore.getState().offered).toBe(true)
  })
})
