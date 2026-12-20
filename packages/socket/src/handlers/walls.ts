import { EVENTS } from "@razzia/common/constants"
import type {
  WallDeleteOutcome,
  WallRecordMeta,
  WallRecordReply,
  WallsListReply,
} from "@razzia/common/types/wall"
import { ackOf, fieldsOf, textOf } from "@razzia/socket/handlers/payload"
import type { SocketContext } from "@razzia/socket/handlers/types"
import manager from "@razzia/socket/services/manager"
import Registry from "@razzia/socket/services/registry"
import {
  deleteWallRecord,
  getWallRecordById,
  listWallRecordMeta,
  wallRecordMetaOf,
} from "@razzia/socket/services/wall-store"
import { isSafeId } from "@razzia/socket/utils/safe"

// An id from the client names a file: a plain name, or nothing.
const idOf = (value: unknown): string | undefined => {
  const id = textOf(value)

  return id !== undefined && isSafeId(id) && id.length <= 64 ? id : undefined
}

const timeOf = (date: string): number => {
  const time = new Date(date).getTime()

  return Number.isNaN(time) ? 0 : time
}

/**
 * The walls rooms kept, read after class (ADR 0010). Every event needs the
 * manager login and answers through its ack; an action is an ordinary
 * authorized call, so it refreshes the login like any other.
 *
 * A record that belongs to a live room is read from the room itself, which
 * holds the latest even when a write failed, and cannot be deleted.
 */
export const wallsSocketHandlers = ({ socket }: SocketContext) => {
  const registry = Registry.getInstance()

  const authorized = () => {
    if (manager.isLogged(socket)) {
      return true
    }

    socket.emit(EVENTS.MANAGER.UNAUTHORIZED)

    return false
  }

  const liveRecords = () =>
    registry.getAllGames().flatMap((game) => {
      const record = game.getWallRecord()

      return record ? [record] : []
    })

  // A client may send the ack alone, without a message first.
  socket.on(EVENTS.WALLS.LIST, (message, ack) => {
    const reply = ackOf(
      typeof message === "function" ? (message as unknown as typeof ack) : ack,
    )

    if (!authorized()) {
      reply?.({ outcome: "unauthorized" } satisfies WallsListReply)

      return
    }

    const live = liveRecords()
    const liveIds = new Set(live.map((record) => record.id))
    // A live room's record from memory; its file may lag behind a failed
    // write, or not exist yet.
    const records: WallRecordMeta[] = [
      ...live.map((record) => wallRecordMetaOf(record, true)),
      ...listWallRecordMeta(liveIds).filter(
        (record) => !liveIds.has(record.id),
      ),
    ].sort((a, b) => timeOf(b.date) - timeOf(a.date))

    reply?.({ outcome: "accepted", records })
  })

  socket.on(EVENTS.WALLS.GET, (message, ack) => {
    const reply = ackOf(ack)

    if (!authorized()) {
      reply?.({ outcome: "unauthorized" } satisfies WallRecordReply)

      return
    }

    const id = idOf(fieldsOf(message).recordId)

    if (id === undefined) {
      reply?.({ outcome: "invalid" })

      return
    }

    const live = liveRecords().find((record) => record.id === id)

    if (live) {
      reply?.({ outcome: "accepted", record: live, live: true })

      return
    }

    try {
      reply?.({
        outcome: "accepted",
        record: getWallRecordById(id),
        live: false,
      })
    } catch {
      reply?.({ outcome: "notFound" })
    }
  })

  socket.on(EVENTS.WALLS.DELETE, (message, ack) => {
    const reply = ackOf(ack)

    if (!authorized()) {
      reply?.("unauthorized" satisfies WallDeleteOutcome)

      return
    }

    const id = idOf(fieldsOf(message).recordId)

    if (id === undefined) {
      reply?.("invalid")

      return
    }

    if (liveRecords().some((record) => record.id === id)) {
      reply?.("live")

      return
    }

    reply?.(deleteWallRecord(id))
  })
}
