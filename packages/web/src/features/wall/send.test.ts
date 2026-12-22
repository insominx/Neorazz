import { EVENTS } from "@razzia/common/constants"
import type { WallPhoneView } from "@razzia/common/types/wall"
import type { SocketContextValue } from "@razzia/web/features/game/contexts/socket-context"
import { ACK_TIMEOUT_MS } from "@razzia/web/features/poll/utils/emit-with-ack"
import { sendWallDraft } from "@razzia/web/features/wall/send"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

type Ack = (_outcome: string) => void

const emit = vi.fn()
const socket = { emit } as unknown as SocketContextValue["socket"]

const view = (extra: Partial<WallPhoneView> = {}): WallPhoneView => ({
  id: "ideas",
  prompt: "One change to this course?",
  groups: ["Now", "Later"],
  phase: "open",
  mine: null,
  ...extra,
})

const answerWith = (outcome: string) => {
  emit.mockImplementation((_event: string, _payload: unknown, ack: Ack) => {
    ack(outcome)
  })
}

const sends = () =>
  emit.mock.calls
    .filter(([event]) => event === EVENTS.WALL.SEND)
    .map(([, payload]) => payload as Record<string, unknown>)

const store = () => useWallStore.getState()

describe("sending a phone's card", () => {
  beforeEach(() => {
    emit.mockReset()
    store().reset()
    store().applyPhone(view())
    store().editDraft({ text: "More labs", group: 1, named: false })
  })

  afterEach(() => {
    vi.useRealTimers()
    window.sessionStorage.clear()
  })

  it("sends the card with its group, its name choice and a nonce", async () => {
    answerWith("accepted")

    await sendWallDraft(socket, "g1")

    expect(sends()).toEqual([
      {
        gameId: "g1",
        wallId: "ideas",
        text: "More labs",
        group: 1,
        named: false,
        nonce: expect.any(String) as unknown,
      },
    ])
    expect(store().sending).toBe(false)
    expect(store().result).toBeNull()
  })

  it("ends a change once the server takes the new card", async () => {
    answerWith("accepted")
    store().applyPhone(view({ mine: { text: "Less labs", named: true } }))
    store().startEditing()

    await sendWallDraft(socket, "g1")

    expect(store().editing).toBe(false)
  })

  it("keeps the draft and says why when the card does not go up", async () => {
    answerWith("tooFast")

    await sendWallDraft(socket, "g1")

    expect(store().result).toBe("tooFast")
    expect(store().draft?.text).toBe("More labs")
  })

  it("says so when no answer comes, and sends the same card again as a repeat", async () => {
    vi.useFakeTimers()

    const lost = sendWallDraft(socket, "g1")

    await vi.advanceTimersByTimeAsync(ACK_TIMEOUT_MS)
    await lost

    expect(store().result).toBe("noAck")

    answerWith("accepted")
    await sendWallDraft(socket, "g1")

    const [first, again] = sends()

    expect(again.nonce).toBe(first.nonce)
  })

  it("lets an answer for the wall before say nothing on the next one", async () => {
    let late: Ack = () => {
      throw new Error("nothing was sent")
    }

    emit.mockImplementation((_event: string, _payload: unknown, ack: Ack) => {
      late = ack
    })

    const first = sendWallDraft(socket, "g1")

    store().applyPhone(view({ id: "next" }))
    // The next wall's box is free at once.
    expect(store().sending).toBe(false)

    store().editDraft({ text: "Fewer slides" })

    const second = sendWallDraft(socket, "g1")
    const answerSecond = late

    expect(sends().map(({ wallId }) => wallId)).toEqual(["ideas", "next"])

    const [, , answerFirst] = emit.mock.calls[0] as [string, unknown, Ack]

    answerFirst("closed")
    await first
    expect(store().result).toBeNull()
    // The next wall's own send is still out.
    expect(store().sending).toBe(true)

    answerSecond("tooFast")
    await second
    expect(store().sending).toBe(false)
    expect(store().result).toBe("tooFast")
  })

  it("sends nothing while a send is out, or for a wall that has gone", async () => {
    store().setSending(true)
    await sendWallDraft(socket, "g1")

    store().setSending(false)
    store().applyPhone(null)
    await sendWallDraft(socket, "g1")

    expect(sends()).toEqual([])
  })
})
