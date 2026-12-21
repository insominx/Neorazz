import { EVENTS } from "@razzia/common/constants"
import { cleanup, render } from "@testing-library/react"
import { afterEach, describe, expect, it, vi } from "vitest"

// The kept walls route: in a frame it draws a notice and asks for nothing.

const mocks = vi.hoisted(() => ({
  emit: vi.fn(),
  // One translator for the page's life, as react-i18next gives it.
  translation: { t: (key: string) => key, i18n: { language: "en" } },
}))

vi.mock("@razzia/web/features/game/contexts/socket-context", () => ({
  useEvent: vi.fn(),
  useSocket: () => ({ socket: { emit: mocks.emit }, isConnected: true }),
}))

vi.mock("@tanstack/react-router", () => ({
  createFileRoute: () => (options: unknown) => ({ options }),
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => mocks.translation,
}))

afterEach(() => {
  cleanup()
  mocks.emit.mockClear()
})

describe("the kept walls route", () => {
  it("draws a notice in a frame, and neither asks for nor shows a wall", async () => {
    const { WallsView } = await import("@razzia/web/pages/manager/walls")

    render(<WallsView framed />)

    expect(document.querySelector("[data-walls-framed]")?.textContent).toBe(
      "wall:records.framed",
    )
    expect(document.querySelector("[data-walls-refresh]")).toBeNull()
    expect(mocks.emit).not.toHaveBeenCalled()
  })

  it("is the kept walls on its own", async () => {
    const { WallsView } = await import("@razzia/web/pages/manager/walls")

    render(<WallsView framed={false} />)

    expect(document.querySelector("[data-walls-framed]")).toBeNull()
    expect(document.querySelector("[data-walls-refresh]")).not.toBeNull()
    expect(mocks.emit).toHaveBeenCalledWith(
      EVENTS.WALLS.LIST,
      {},
      expect.any(Function),
    )
  })
})
