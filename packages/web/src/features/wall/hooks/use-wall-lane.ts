import { EVENTS } from "@razzia/common/constants"
import {
  useEvent,
  useSocket,
} from "@razzia/web/features/game/contexts/socket-context"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { useEffect } from "react"

/**
 * Keeps this screen's idea wall in step with the room. The server tells each
 * screen its own view as the wall starts, takes cards, closes and leaves: a
 * phone its own card (`wall:state`), the host page every card (`wall:host`).
 * This only records it.
 *
 * A screen that has just opened has missed whatever began before it was
 * listening, so it asks once, and again whenever its game changes. The answer
 * is the wall as it stands, or `null`. A reconnect brings the wall with it.
 */
export const useWallLane = (gameId: string | null) => {
  const { socket } = useSocket()

  useEvent(EVENTS.WALL.STATE, (view) => {
    useWallStore.getState().applyPhone(view)
  })

  useEvent(EVENTS.WALL.HOST, (view) => {
    useWallStore.getState().applyHost(view)
  })

  useEffect(() => {
    if (gameId) {
      socket.emit(EVENTS.WALL.SYNC, { gameId })
    }
  }, [socket, gameId])
}
