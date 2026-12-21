import { EVENTS } from "@razzia/common/constants"
import type {
  WallDeleteOutcome,
  WallRecord,
  WallRecordMeta,
  WallRecordReply,
  WallRecordWall,
  WallsListReply,
} from "@razzia/common/types/wall"
import ConfirmDialog from "@razzia/web/components/AlertDialog"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import ManagerPassword from "@razzia/web/features/manager/components/ManagerPassword"
import { emitWithAck } from "@razzia/web/features/poll/utils/emit-with-ack"
import {
  type LookGroup,
  lookGroupsOf,
} from "@razzia/web/features/wall/looks/kit"
import { wallsText, wallText } from "@razzia/web/features/wall/utils/wall-text"
import { useCallback, useEffect, useRef, useState } from "react"
import toast from "react-hot-toast"
import { useTranslation } from "react-i18next"
import { twMerge } from "tailwind-merge"

// 44 px tall: the page may be read on a phone after class.
const SMALL_BUTTON =
  "bg-panel border-border text-text-primary rounded-rz-md inline-flex min-h-11 items-center justify-center border px-3.5 text-sm font-semibold disabled:opacity-50"

const TOAST = { id: "wall-records" }

interface Opened {
  record: WallRecord
  live: boolean
}

// A room missing here is shown closed.
type OpenedRecords = Partial<Record<string, Opened>>

const without = (opened: OpenedRecords, id: string): OpenedRecords =>
  Object.fromEntries(Object.entries(opened).filter(([key]) => key !== id))

const useTimeFormat = () => {
  const { i18n } = useTranslation()
  const time = new Intl.DateTimeFormat(i18n.language, {
    hour: "numeric",
    minute: "2-digit",
  })
  const date = new Intl.DateTimeFormat(i18n.language, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  })

  return {
    time: (iso: string) => time.format(new Date(iso)),
    date: (iso: string) => date.format(new Date(iso)),
  }
}

// A browser that will not copy (no clipboard outside https, or a refusal):
// the text, selected, for copying by hand.
const ManualCopy = ({
  text,
  onClose,
}: {
  text: string
  onClose: () => void
}) => {
  const { t } = useTranslation()
  const box = useRef<HTMLTextAreaElement>(null)

  useEffect(() => {
    box.current?.focus()
    box.current?.select()
  }, [text])

  return (
    <section
      data-walls-manual
      className="bg-panel border-border rounded-rz-lg flex flex-col gap-3 border p-4"
    >
      <p className="text-text-primary text-sm font-semibold">
        {t("wall:records.copyByHand")}
      </p>
      <textarea
        ref={box}
        readOnly
        value={text}
        rows={Math.min(12, text.split("\n").length + 1)}
        className="bg-surface border-border text-text-body rounded-rz-md w-full border p-3 font-mono text-sm"
      />
      <button
        type="button"
        className={twMerge(SMALL_BUTTON, "self-start")}
        onClick={onClose}
      >
        {t("wall:records.close")}
      </button>
    </section>
  )
}

// A group as the stage draws it: its colour, then its name.
const GroupMark = ({ group }: { group: LookGroup }) => (
  <span className="inline-flex items-center gap-1.5">
    <span
      aria-hidden
      className="size-2 rounded-full"
      style={{ background: group.color }}
    />
    {group.label}
  </span>
)

interface WallProps {
  wall: WallRecordWall
  // Its room is still open: a wall with no end is still taking ideas.
  live: boolean
  copy: (_text: string) => void
}

// When a wall took ideas. One with no end in a room that ended was closed by
// its room, so it shows when it started.
const useSpan = (wall: WallRecordWall, live: boolean): string => {
  const { t } = useTranslation()
  const format = useTimeFormat()
  const start = format.time(wall.startedAt)

  if (wall.closedAt) {
    const end = format.time(wall.closedAt)

    return end === start ? start : `${start}–${end}`
  }

  return live ? `${start} · ${t("wall:records.stillOpen")}` : start
}

const KeptWall = ({ wall, live, copy }: WallProps) => {
  const { t } = useTranslation()
  const format = useTimeFormat()
  const groups = lookGroupsOf(wall.groups)
  const span = useSpan(wall, live)

  return (
    <article
      data-wall-kept={wall.id}
      className="border-border flex flex-col gap-3 border-t pt-3"
    >
      <header className="flex flex-wrap items-start gap-2">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <h3 className="text-text-primary text-base font-bold break-words">
            {wall.prompt}
          </h3>
          <p className="text-text-muted text-xs">
            {t("wall:records.ideas", { count: wall.cards.length })} · {span}
          </p>
          {/* Every group the slide named, chosen or not. */}
          {groups.length > 0 && (
            <ul
              data-wall-kept-groups
              className="text-text-muted mt-1 flex flex-wrap gap-x-3 gap-y-1 text-xs"
            >
              {groups.map((group) => (
                <li key={group.index}>
                  <GroupMark group={group} />
                </li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          data-wall-kept-copy
          className={SMALL_BUTTON}
          onClick={() => {
            copy(wallText(wall))
          }}
        >
          {t("wall:records.copy")}
        </button>
      </header>

      {wall.cards.length === 0 ? (
        <p className="text-text-muted text-sm">{t("wall:records.noIdeas")}</p>
      ) : (
        <ol className="flex flex-col gap-1.5">
          {wall.cards.map((card) => {
            const group =
              card.group === undefined ? undefined : groups.at(card.group)

            return (
              <li
                key={card.id}
                data-wall-kept-card={card.id}
                className="bg-panel rounded-rz-md flex flex-col gap-0.5 px-3 py-2"
              >
                <p className="text-text-primary break-words">{card.text}</p>
                <p className="text-text-muted flex flex-wrap items-center gap-x-3 text-xs">
                  {card.name && (
                    <span className="font-semibold">{card.name}</span>
                  )}
                  {group && <GroupMark group={group} />}
                  <span>{format.time(card.at)}</span>
                </p>
              </li>
            )
          })}
        </ol>
      )}
    </article>
  )
}

interface RoomProps {
  meta: WallRecordMeta
  opened: Opened | undefined
  toggle: () => void
  remove: () => void
  copy: (_text: string) => void
}

const KeptRoom = ({ meta, opened, toggle, remove, copy }: RoomProps) => {
  const { t } = useTranslation()
  const format = useTimeFormat()
  const walls = opened?.record.walls ?? []
  // The room's own answer when it was opened is newer than the list's.
  const live = opened?.live ?? meta.live

  return (
    <section
      data-wall-record={meta.id}
      data-wall-record-live={live ? "" : undefined}
      className="bg-surface border-border rounded-rz-lg flex flex-col gap-3 border p-4"
    >
      <header className="flex flex-wrap items-center gap-2">
        <div className="flex min-w-0 flex-1 flex-col">
          <p className="text-text-muted text-xs font-bold tracking-[0.12em] uppercase">
            {format.date(meta.date)}
          </p>
          <h2 className="text-text-primary truncate text-lg font-bold">
            {meta.gameSubject}
          </h2>
          <p className="text-text-muted text-xs">
            {t("wall:records.walls", { count: meta.walls })} ·{" "}
            {t("wall:records.ideas", { count: meta.cards })}
          </p>
        </div>
        {live && (
          <span className="bg-brand text-on-accent rounded-full px-2.5 py-0.5 text-xs font-bold">
            {t("wall:records.live")}
          </span>
        )}
      </header>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          data-wall-record-open
          aria-expanded={opened !== undefined}
          className={SMALL_BUTTON}
          onClick={toggle}
        >
          {opened ? t("wall:records.hide") : t("wall:records.open")}
        </button>
        {walls.length > 1 && (
          <button
            type="button"
            data-wall-record-copy
            className={SMALL_BUTTON}
            onClick={() => {
              copy(
                wallsText(
                  `${meta.gameSubject} · ${format.date(meta.date)}`,
                  walls,
                ),
              )
            }}
          >
            {t("wall:records.copyAll")}
          </button>
        )}
        {!live && (
          <ConfirmDialog
            trigger={
              <button
                type="button"
                data-wall-record-delete
                className={twMerge(
                  SMALL_BUTTON,
                  "text-danger hover:bg-danger-tint ml-auto",
                )}
              >
                {t("wall:records.delete")}
              </button>
            }
            title={t("wall:records.deleteTitle")}
            description={t("wall:records.deleteBody")}
            confirmLabel={t("wall:records.delete")}
            onConfirm={remove}
          />
        )}
      </div>

      {live && (
        <p className="text-text-muted text-xs">{t("wall:records.liveNote")}</p>
      )}

      {walls.map((wall) => (
        <KeptWall key={wall.id} wall={wall} live={live} copy={copy} />
      ))}
    </section>
  )
}

/**
 * The walls each lecture room kept (ADR 0010), newest room first, to read and
 * copy after class: every idea with its name, its group and its time. It
 * needs the host's login. A room still open is read from the room itself and
 * cannot be deleted until it ends.
 */
const WallRecords = () => {
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const [records, setRecords] = useState<WallRecordMeta[] | null>(null)
  const [needsLogin, setNeedsLogin] = useState(false)
  const [opened, setOpened] = useState<OpenedRecords>({})
  const [manual, setManual] = useState<string | null>(null)
  // The rooms shown open, for a refresh to fetch again.
  const shown = useRef<string[]>([])

  useEffect(() => {
    shown.current = Object.keys(opened)
  }, [opened])

  const failed = useCallback(() => {
    toast.error(t("wall:records.failed"), TOAST)
  }, [t])

  // Opens a room as the server holds it now. `again` only brings an open room
  // up to date: one hidden while the answer was on its way stays hidden.
  const fetchRecord = useCallback(
    async (id: string, again = false) => {
      const reply = await emitWithAck<WallRecordReply>((ack) => {
        socket.emit(EVENTS.WALLS.GET, { recordId: id }, ack)
      })

      if (reply === "noAck") {
        failed()

        return
      }

      if (reply.outcome === "accepted") {
        const room = { record: reply.record, live: reply.live }

        setOpened((now) =>
          again && !(id in now) ? now : { ...now, [id]: room },
        )
      } else if (reply.outcome === "notFound") {
        setOpened((now) => without(now, id))
        toast.error(t("wall:records.gone"), TOAST)
      } else if (reply.outcome === "invalid") {
        failed()
      }
    },
    [socket, failed, t],
  )

  // The list as the server holds it now: the rooms it still keeps, or null
  // when it gave no list.
  const load = useCallback(async (): Promise<Set<string> | null> => {
    const reply = await emitWithAck<WallsListReply>((ack) => {
      socket.emit(EVENTS.WALLS.LIST, {}, ack)
    })

    if (reply === "noAck") {
      failed()

      return null
    }

    if (reply.outcome === "unauthorized") {
      setNeedsLogin(true)

      return null
    }

    const kept = new Set(reply.records.map((meta) => meta.id))

    setNeedsLogin(false)
    setRecords(reply.records)
    setOpened((now) =>
      Object.fromEntries(Object.entries(now).filter(([id]) => kept.has(id))),
    )

    return kept
  }, [socket, failed])

  // The list, and every room shown open that it still has, as the server
  // holds them now.
  const refresh = useCallback(async () => {
    const kept = await load()

    for (const id of shown.current) {
      if (kept?.has(id)) {
        void fetchRecord(id, true)
      }
    }
  }, [load, fetchRecord])

  const remove = useCallback(
    async (id: string) => {
      const outcome = await emitWithAck<WallDeleteOutcome>((ack) => {
        socket.emit(EVENTS.WALLS.DELETE, { recordId: id }, ack)
      })

      if (outcome === "accepted") {
        toast.success(t("wall:records.deleted"), TOAST)
        setRecords((now) => now?.filter((meta) => meta.id !== id) ?? null)
        setOpened((now) => without(now, id))

        return
      }

      // An unknown login brings `manager:unauthorized`, which shows the login.
      if (outcome !== "unauthorized") {
        toast.error(
          outcome === "live"
            ? t("wall:records.liveNote")
            : t("wall:records.failed"),
          TOAST,
        )
        void load()
      }
    },
    [socket, t, load],
  )

  const copy = useCallback(
    async (text: string) => {
      try {
        await navigator.clipboard.writeText(text)
        toast.success(t("wall:records.copied"), TOAST)
      } catch {
        // An earlier "Copied." would contradict the box.
        toast.dismiss(TOAST.id)
        setManual(text)
      }
    },
    [t],
  )

  useEffect(() => {
    if (isConnected) {
      void load()
    }
  }, [isConnected, load])

  useEvent(EVENTS.MANAGER.UNAUTHORIZED, () => {
    setNeedsLogin(true)
  })

  // The answer to a login typed on this page.
  useEvent(EVENTS.MANAGER.CONFIG, () => {
    void refresh()
  })

  return (
    <main className="bg-canvas text-text-body min-h-dvh">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 pb-10">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <h1 className="text-text-primary text-2xl font-bold">
              {t("wall:records.title")}
            </h1>
            <p className="text-text-muted text-sm">{t("wall:records.lede")}</p>
          </div>
          {!needsLogin && (
            <button
              type="button"
              data-walls-refresh
              className={SMALL_BUTTON}
              disabled={!isConnected}
              onClick={() => {
                void refresh()
              }}
            >
              {t("wall:records.refresh")}
            </button>
          )}
        </header>

        {needsLogin && (
          <ManagerPassword
            onSubmit={(password) => {
              socket.emit(EVENTS.MANAGER.AUTH, password)
            }}
          />
        )}

        {manual !== null && (
          <ManualCopy
            text={manual}
            onClose={() => {
              setManual(null)
            }}
          />
        )}

        {!needsLogin && records === null && (
          <p className="text-text-muted">{t("common:loading")}</p>
        )}

        {!needsLogin && records !== null && records.length === 0 && (
          <p className="text-text-muted">{t("wall:records.none")}</p>
        )}

        {!needsLogin &&
          records?.map((meta) => (
            <KeptRoom
              key={meta.id}
              meta={meta}
              opened={opened[meta.id]}
              toggle={() => {
                if (opened[meta.id]) {
                  setOpened((now) => without(now, meta.id))
                } else {
                  void fetchRecord(meta.id)
                }
              }}
              remove={() => {
                void remove(meta.id)
              }}
              copy={(text) => {
                void copy(text)
              }}
            />
          ))}
      </div>
    </main>
  )
}

export default WallRecords
