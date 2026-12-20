import { IS_DECK_EMBED } from "@razzia/web/features/deck/embed"
import { useManagerStore } from "@razzia/web/features/game/stores/manager"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import PlayerWallSheet from "@razzia/web/features/wall/components/PlayerWallSheet"
import { useWallLane } from "@razzia/web/features/wall/hooks/use-wall-lane"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import clsx from "clsx"
import type { ReactNode } from "react"

interface Props {
  role: "player" | "host"
  children: ReactNode
}

/**
 * Where a game page takes an idea wall (ADR 0010). The page's own screens go
 * inside; while a wall is on the stage they are made inert, and the wall sits
 * above them. Nothing of the quiz moves: its screens, statuses and stores are
 * never touched.
 *
 * In a deck's frame the quiz screen under the wall (the lobby, with its PIN,
 * QR code and every player's name) is hidden as well as inert, as under a
 * poll, and stays mounted.
 */
const WallShell = ({ role, children }: Props) => {
  const playerGameId = usePlayerStore((state) => state.gameId)
  const hostGameId = useManagerStore((state) => state.gameId)
  const lecture = useManagerStore((state) => state.lecture)
  const showing = useWallStore((state) =>
    role === "player"
      ? state.phone !== null
      : state.host !== null || state.review !== null,
  )
  const hidden = showing && IS_DECK_EMBED && role === "host"

  // A wall runs only in a lecture room, so a host page asks only in one.
  let gameId: string | null = null

  if (role === "player") {
    gameId = playerGameId
  } else if (lecture) {
    gameId = hostGameId
  }

  useWallLane(gameId)

  return (
    <>
      <div
        className={clsx("contents", hidden && "invisible")}
        inert={showing}
        data-wall-hides-quiz={hidden ? "" : undefined}
      >
        {children}
      </div>

      {role === "player" && <PlayerWallSheet />}
    </>
  )
}

export default WallShell
