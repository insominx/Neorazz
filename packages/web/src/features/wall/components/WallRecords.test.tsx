import { EVENTS } from "@razzia/common/constants"
import type {
  WallDeleteOutcome,
  WallRecord,
  WallRecordMeta,
  WallRecordReply,
  WallsListReply,
} from "@razzia/common/types/wall"
import WallRecords from "@razzia/web/features/wall/components/WallRecords"
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react"
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"

// The kept walls page, with the server's answers played in by hand.

const mocks = vi.hoisted(() => {
  // What the server answers each request; a request with no answer here
  // never hears back.
  const replies = new Map<string, (_payload: unknown) => unknown>()
  const emit = vi.fn(
    (event: string, payload?: unknown, ack?: (_reply: unknown) => void) => {
      const reply = replies.get(event)

      // Answers come back later, as they would over the network.
      if (reply && ack) {
        void Promise.resolve(reply(payload)).then(ack)
      }
    },
  )

  return {
    emit,
    replies,
    socket: { emit },
    connected: true,
    // Every listener, as Socket.IO keeps them.
    handlers: new Map<string, Set<(_payload?: unknown) => void>>(),
    success: vi.fn(),
    error: vi.fn(),
    dismiss: vi.fn(),
    // One translator for the page's life, as react-i18next gives it.
    translation: {
      t: (key: string, values?: Record<string, unknown>) =>
        values ? `${key} ${JSON.stringify(values)}` : key,
      i18n: { language: "en" },
    },
  }
})

vi.mock("@razzia/web/features/game/contexts/socket-context", async () => {
  const { useEffect, useRef } = await import("react")

  return {
    useEvent: (event: string, handler: (_payload?: unknown) => void) => {
      const latest = useRef(handler)

      latest.current = handler
      useEffect(() => {
        const call = (payload?: unknown) => {
          latest.current(payload)
        }
        const set = mocks.handlers.get(event) ?? new Set()

        set.add(call)
        mocks.handlers.set(event, set)

        return () => {
          set.delete(call)
        }
      }, [event])
    },
    useSocket: () => ({ socket: mocks.socket, isConnected: mocks.connected }),
  }
})

vi.mock("react-hot-toast", () => ({
  default: {
    success: mocks.success,
    error: mocks.error,
    dismiss: mocks.dismiss,
  },
}))

vi.mock("react-i18next", () => ({
  useTranslation: () => mocks.translation,
}))

const ROOM: WallRecordMeta = {
  id: "rec-1",
  gameSubject: "CST 426",
  date: "2026-12-18T18:05:00.000Z",
  walls: 2,
  cards: 3,
  live: false,
}

const OPEN_ROOM: WallRecordMeta = {
  id: "rec-2",
  gameSubject: "Check-in",
  date: "2026-12-20T18:00:00.000Z",
  walls: 1,
  cards: 1,
  live: true,
}

const RECORD: WallRecord = {
  id: "rec-1",
  gameSubject: "CST 426",
  date: "2026-12-18T18:05:00.000Z",
  walls: [
    {
      id: "w1",
      prompt: "One change to this course?",
      groups: ["Time", "Space"],
      startedAt: "2026-12-18T18:05:00.000Z",
      closedAt: "2026-12-18T18:12:00.000Z",
      cards: [
        {
          id: "c1",
          text: "More labs",
          group: 1,
          name: "Ana",
          at: "2026-12-18T18:06:00.000Z",
        },
        { id: "c2", text: "Shorter quizzes", at: "2026-12-18T18:07:00.000Z" },
      ],
    },
    {
      // Its room ended before anyone closed it.
      id: "w2",
      prompt: "What next?",
      groups: [],
      startedAt: "2026-12-18T18:20:00.000Z",
      cards: [
        {
          id: "c3",
          text: "Shaders",
          name: "Bo",
          at: "2026-12-18T18:21:00.000Z",
        },
      ],
    },
  ],
}

const OPEN_RECORD: WallRecord = {
  id: "rec-2",
  gameSubject: "Check-in",
  date: "2026-12-20T18:00:00.000Z",
  walls: [
    {
      id: "w3",
      prompt: "Where are you stuck?",
      groups: [],
      startedAt: "2026-12-20T18:00:00.000Z",
      cards: [
        { id: "c4", text: "Quaternions", at: "2026-12-20T18:01:00.000Z" },
      ],
    },
  ],
}

const WALL_TEXT =
  "One change to this course?\n\n- More labs (Ana, Space)\n- Shorter quizzes"
const TIME = new Intl.DateTimeFormat("en", {
  hour: "numeric",
  minute: "2-digit",
})

const timeOf = (iso: string) => TIME.format(new Date(iso))

const answerList = (reply: WallsListReply) => {
  mocks.replies.set(EVENTS.WALLS.LIST, () => reply)
}

const answerRooms = (
  reply: (_recordId: string) => WallRecordReply | Promise<WallRecordReply>,
) => {
  mocks.replies.set(EVENTS.WALLS.GET, (payload) =>
    reply((payload as { recordId: string }).recordId),
  )
}

const answerDelete = (outcome: WallDeleteOutcome) => {
  mocks.replies.set(EVENTS.WALLS.DELETE, () => outcome)
}

const recordOf = (recordId: string): WallRecordReply =>
  recordId === OPEN_RECORD.id
    ? { outcome: "accepted", record: OPEN_RECORD, live: true }
    : { outcome: "accepted", record: RECORD, live: false }

// A room's answer that waits until the test lets it go.
const heldAnswer = () => {
  let letGo: (_reply: WallRecordReply) => void = () => undefined
  const reply = new Promise<WallRecordReply>((resolve) => {
    letGo = resolve
  })

  return {
    reply,
    release: (answer: WallRecordReply) => {
      letGo(answer)
    },
  }
}

// Lets every answer already given reach the page.
const settle = async () => {
  await act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0)
    })
  })
}

const serverSends = (event: string, payload?: unknown) => {
  act(() => {
    for (const handler of mocks.handlers.get(event) ?? []) {
      handler(payload)
    }
  })
}

const sent = (event: string): unknown[][] =>
  (mocks.emit.mock.calls as unknown[][]).filter(([name]) => name === event)

// The element a selector names; a missing one fails the test there.
const required = (selector: string, root: ParentNode = document) => {
  const found = root.querySelector<HTMLElement>(selector)

  if (!found) {
    throw new Error(`No ${selector} on the page`)
  }

  return found
}

const room = (id: string) => required(`[data-wall-record="${id}"]`)

const shownRooms = () =>
  Array.from(document.querySelectorAll("[data-wall-record]"), (node) =>
    node.getAttribute("data-wall-record"),
  )

const open = async (id: string) => {
  fireEvent.click(required("[data-wall-record-open]", room(id)))
  await settle()
}

const confirmDelete = async (id: string) => {
  fireEvent.click(required("[data-wall-record-delete]", room(id)))
  fireEvent.click(
    within(screen.getByRole("alertdialog")).getByRole("button", {
      name: "wall:records.delete",
    }),
  )
  await settle()
}

const showPage = async () => {
  const view = render(<WallRecords />)

  await settle()

  return view
}

const clipboardWith = (writeText: (_text: string) => Promise<void>) => {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  })
}

beforeEach(() => {
  mocks.connected = true
  answerList({ outcome: "accepted", records: [OPEN_ROOM, ROOM] })
  answerRooms(recordOf)
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  mocks.replies.clear()
  mocks.handlers.clear()
  mocks.emit.mockClear()
  mocks.success.mockReset()
  mocks.error.mockReset()
  mocks.dismiss.mockReset()
  Reflect.deleteProperty(navigator, "clipboard")
})

describe("the kept walls page", () => {
  it("lists each room as the server orders them, with its counts", async () => {
    await showPage()

    expect(sent(EVENTS.WALLS.LIST)).toEqual([
      [EVENTS.WALLS.LIST, {}, expect.any(Function)],
    ])
    expect(shownRooms()).toEqual(["rec-2", "rec-1"])
    expect(room("rec-1").textContent).toContain("CST 426")
    expect(room("rec-1").textContent).toContain(
      'wall:records.walls {"count":2}',
    )
    expect(room("rec-1").textContent).toContain(
      'wall:records.ideas {"count":3}',
    )
    // The list carries no idea.
    expect(document.body.textContent).not.toContain("More labs")
  })

  it("marks a room still open, and offers no delete for it", async () => {
    await showPage()

    expect(room("rec-2").hasAttribute("data-wall-record-live")).toBe(true)
    expect(room("rec-2").textContent).toContain("wall:records.liveNote")
    expect(room("rec-2").querySelector("[data-wall-record-delete]")).toBeNull()
    expect(room("rec-1").hasAttribute("data-wall-record-live")).toBe(false)
    expect(
      room("rec-1").querySelector("[data-wall-record-delete]"),
    ).not.toBeNull()
  })

  it("says so when no room kept a wall", async () => {
    answerList({ outcome: "accepted", records: [] })

    await showPage()

    expect(document.body.textContent).toContain("wall:records.none")
    expect(shownRooms()).toEqual([])
  })

  it("asks for the login, and lists the rooms once the server takes it", async () => {
    answerList({ outcome: "unauthorized" })

    await showPage()

    expect(shownRooms()).toEqual([])
    expect(document.querySelector("[data-walls-refresh]")).toBeNull()

    fireEvent.change(
      screen.getByPlaceholderText("manager:passwordPlaceholder"),
      {
        target: { value: "letmein" },
      },
    )
    fireEvent.click(screen.getByRole("button", { name: "common:submit" }))

    expect(sent(EVENTS.MANAGER.AUTH)).toEqual([
      [EVENTS.MANAGER.AUTH, "letmein"],
    ])

    answerList({ outcome: "accepted", records: [ROOM] })
    serverSends(EVENTS.MANAGER.CONFIG, {})
    await settle()

    expect(shownRooms()).toEqual(["rec-1"])
    expect(
      screen.queryByPlaceholderText("manager:passwordPlaceholder"),
    ).toBeNull()
  })

  it("asks for the login again when the server forgets it", async () => {
    await showPage()

    serverSends(EVENTS.MANAGER.UNAUTHORIZED)

    expect(
      screen.getByPlaceholderText("manager:passwordPlaceholder"),
    ).not.toBeNull()
    expect(shownRooms()).toEqual([])
  })

  it("opens a room to read every idea with its name, group and time", async () => {
    await showPage()
    await open("rec-1")

    expect(sent(EVENTS.WALLS.GET)).toEqual([
      [EVENTS.WALLS.GET, { recordId: "rec-1" }, expect.any(Function)],
    ])

    const walls = room("rec-1").querySelectorAll("[data-wall-kept]")
    const first = required('[data-wall-kept-card="c1"]')
    const second = required('[data-wall-kept-card="c2"]')

    expect(walls).toHaveLength(2)
    expect(walls[0].textContent).toContain("One change to this course?")
    expect(walls[0].textContent).toContain(
      `${timeOf("2026-12-18T18:05:00.000Z")}–${timeOf("2026-12-18T18:12:00.000Z")}`,
    )
    expect(first.textContent).toContain("More labs")
    expect(first.textContent).toContain("Ana")
    expect(first.textContent).toContain("Space")
    expect(first.textContent).toContain(timeOf("2026-12-18T18:06:00.000Z"))
    expect(second.textContent).toBe(
      `Shorter quizzes${timeOf("2026-12-18T18:07:00.000Z")}`,
    )
    // Closed by its room: when it started, and nothing says it is open.
    expect(walls[1].textContent).toContain(timeOf("2026-12-18T18:20:00.000Z"))
    expect(walls[1].textContent).not.toContain("wall:records.stillOpen")
    expect(
      required("[data-wall-record-open]", room("rec-1")).getAttribute(
        "aria-expanded",
      ),
    ).toBe("true")
  })

  it("names a wall's minute once when it opened and closed in it", async () => {
    answerRooms(() => ({
      outcome: "accepted",
      record: {
        ...RECORD,
        walls: [
          {
            ...RECORD.walls[0],
            closedAt: RECORD.walls[0].startedAt,
          },
        ],
      },
      live: false,
    }))
    await showPage()
    await open("rec-1")

    const start = timeOf(RECORD.walls[0].startedAt)
    const line = required('[data-wall-kept="w1"] p')

    expect(line.textContent).toBe(`wall:records.ideas {"count":2} · ${start}`)
  })

  it("marks the room's delete as one that removes", async () => {
    await showPage()

    const remove = required("[data-wall-record-delete]", room("rec-1"))

    expect(remove.classList.contains("text-danger")).toBe(true)
    expect(remove.classList.contains("text-text-primary")).toBe(false)
  })

  it("names every group a wall had, chosen or not", async () => {
    await showPage()
    await open("rec-1")

    const groups = required('[data-wall-kept="w1"] [data-wall-kept-groups]')

    expect(
      Array.from(groups.querySelectorAll("li"), (item) => item.textContent),
    ).toEqual(["Time", "Space"])
    // No idea chose Time, and it is still named.
    expect(required('[data-wall-kept="w1"] ol').textContent).not.toContain(
      "Time",
    )
    expect(
      document.querySelector('[data-wall-kept="w2"] [data-wall-kept-groups]'),
    ).toBeNull()
  })

  it("says a wall in a room still open is still open", async () => {
    await showPage()
    await open("rec-2")

    expect(required('[data-wall-kept="w3"]').textContent).toContain(
      `${timeOf("2026-12-20T18:00:00.000Z")} · wall:records.stillOpen`,
    )
  })

  it("hides an open room again without asking the server", async () => {
    await showPage()
    await open("rec-1")
    await open("rec-1")

    expect(room("rec-1").querySelector("[data-wall-kept]")).toBeNull()
    expect(sent(EVENTS.WALLS.GET)).toHaveLength(1)
    expect(
      required("[data-wall-record-open]", room("rec-1")).getAttribute(
        "aria-expanded",
      ),
    ).toBe("false")
  })

  it("copies a wall as plain text", async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve())

    clipboardWith(writeText)
    await showPage()
    await open("rec-1")

    fireEvent.click(required('[data-wall-kept="w1"] [data-wall-kept-copy]'))
    await settle()

    expect(writeText).toHaveBeenCalledWith(WALL_TEXT)
    expect(mocks.success).toHaveBeenCalledWith(
      "wall:records.copied",
      expect.anything(),
    )
  })

  it("copies every wall of a room at once, and offers it only for two or more", async () => {
    const writeText = vi.fn((_text: string) => Promise.resolve())

    clipboardWith(writeText)
    await showPage()
    await open("rec-1")
    await open("rec-2")

    expect(room("rec-2").querySelector("[data-wall-record-copy]")).toBeNull()

    fireEvent.click(required("[data-wall-record-copy]", room("rec-1")))
    await settle()

    const text = writeText.mock.calls.at(0)?.[0] ?? ""

    expect(text.startsWith("CST 426 · ")).toBe(true)
    expect(
      text.endsWith(`\n\n${WALL_TEXT}\n\nWhat next?\n\n- Shaders (Bo)`),
    ).toBe(true)
  })

  it("shows the text selected, to copy by hand, when the browser will not copy", async () => {
    clipboardWith(() => Promise.reject(new Error("NotAllowedError")))
    await showPage()
    await open("rec-1")

    fireEvent.click(required('[data-wall-kept="w1"] [data-wall-kept-copy]'))
    await settle()

    const box = required("[data-walls-manual] textarea") as HTMLTextAreaElement

    expect(box.value).toBe(WALL_TEXT)
    expect(document.activeElement).toBe(box)
    expect([box.selectionStart, box.selectionEnd]).toEqual([
      0,
      WALL_TEXT.length,
    ])
    expect(mocks.success).not.toHaveBeenCalled()
    // An earlier "Copied." goes.
    expect(mocks.dismiss).toHaveBeenCalledWith("wall-records")

    fireEvent.click(screen.getByRole("button", { name: "wall:records.close" }))

    expect(document.querySelector("[data-walls-manual]")).toBeNull()
  })

  it("deletes a room only once it is confirmed, and drops it when the server agrees", async () => {
    answerDelete("accepted")
    await showPage()
    await open("rec-1")

    fireEvent.click(required("[data-wall-record-delete]", room("rec-1")))

    expect(sent(EVENTS.WALLS.DELETE)).toEqual([])
    expect(screen.getByRole("alertdialog").textContent).toContain(
      "wall:records.deleteTitle",
    )

    fireEvent.click(
      within(screen.getByRole("alertdialog")).getByRole("button", {
        name: "wall:records.delete",
      }),
    )
    await settle()

    expect(sent(EVENTS.WALLS.DELETE)).toEqual([
      [EVENTS.WALLS.DELETE, { recordId: "rec-1" }, expect.any(Function)],
    ])
    expect(shownRooms()).toEqual(["rec-2"])
    expect(mocks.success).toHaveBeenCalledWith(
      "wall:records.deleted",
      expect.anything(),
    )
  })

  it.each([
    ["live", "wall:records.liveNote"],
    ["failed", "wall:records.failed"],
  ] as const)(
    "keeps a room the server would not delete (%s), says why and looks again",
    async (outcome, message) => {
      answerDelete(outcome)
      await showPage()
      await confirmDelete("rec-1")

      expect(mocks.error).toHaveBeenCalledWith(message, expect.anything())
      expect(sent(EVENTS.WALLS.LIST)).toHaveLength(2)
      expect(shownRooms()).toEqual(["rec-2", "rec-1"])
    },
  )

  it("says nothing of its own when the login is gone: the login shows instead", async () => {
    answerDelete("unauthorized")
    await showPage()
    await confirmDelete("rec-1")

    expect(mocks.error).not.toHaveBeenCalled()
    expect(sent(EVENTS.WALLS.LIST)).toHaveLength(1)
  })

  it("says a room is gone when it no longer exists", async () => {
    answerRooms(() => ({ outcome: "notFound" }))
    await showPage()
    await open("rec-1")

    expect(mocks.error).toHaveBeenCalledWith(
      "wall:records.gone",
      expect.anything(),
    )
    expect(room("rec-1").querySelector("[data-wall-kept]")).toBeNull()
  })

  it("fetches the list and every room shown open again on refresh", async () => {
    await showPage()
    await open("rec-1")

    fireEvent.click(required("[data-walls-refresh]"))
    await settle()

    expect(sent(EVENTS.WALLS.LIST)).toHaveLength(2)
    expect(sent(EVENTS.WALLS.GET)).toHaveLength(2)
    expect(room("rec-1").querySelectorAll("[data-wall-kept]")).toHaveLength(2)
  })

  it("closes a room the server no longer keeps", async () => {
    await showPage()
    await open("rec-1")

    answerList({ outcome: "accepted", records: [OPEN_ROOM] })
    fireEvent.click(required("[data-walls-refresh]"))
    await settle()

    expect(shownRooms()).toEqual(["rec-2"])
    expect(sent(EVENTS.WALLS.GET)).toHaveLength(1)
  })

  it("leaves a room hidden that was hidden while its refresh was on the way", async () => {
    const held = heldAnswer()

    await showPage()
    await open("rec-1")
    answerRooms(() => held.reply)

    fireEvent.click(required("[data-walls-refresh]"))
    await settle()
    await open("rec-1")
    held.release(recordOf("rec-1"))
    await settle()

    expect(sent(EVENTS.WALLS.GET)).toHaveLength(2)
    expect(room("rec-1").querySelector("[data-wall-kept]")).toBeNull()
  })

  it("waits for the connection before it asks", async () => {
    mocks.connected = false

    const view = await showPage()

    expect(mocks.emit).not.toHaveBeenCalled()
    expect(required("[data-walls-refresh]").hasAttribute("disabled")).toBe(true)

    mocks.connected = true
    view.rerender(<WallRecords />)
    await settle()

    expect(sent(EVENTS.WALLS.LIST)).toHaveLength(1)
    expect(shownRooms()).toEqual(["rec-2", "rec-1"])
  })

  it("gives up on a server that never answers, and says so", async () => {
    vi.useFakeTimers()
    mocks.replies.delete(EVENTS.WALLS.LIST)
    render(<WallRecords />)

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000)
    })

    expect(mocks.error).toHaveBeenCalledWith(
      "wall:records.failed",
      expect.anything(),
    )
    expect(document.body.textContent).toContain("common:loading")
  })
})
