import { WALL_LOOKS, type WallLook } from "@razzia/common/types/wall"
import { wallLookFits } from "@razzia/common/validators/wall"
import { boardLook } from "@razzia/web/features/wall/looks/board"
import { columnsLook } from "@razzia/web/features/wall/looks/columns"
import { constellationLook } from "@razzia/web/features/wall/looks/constellation"
import { feedLook } from "@razzia/web/features/wall/looks/feed"
import type { LookModule } from "@razzia/web/features/wall/looks/kit"

// The looks this build draws, by the server's name for them.
const LOOK_MODULES: Readonly<Record<WallLook, LookModule>> = {
  feed: feedLook,
  constellation: constellationLook,
  columns: columnsLook,
  board: boardLook,
}

/**
 * The module that draws a look; the default one for a look this build does not
 * know (a newer server's).
 */
export const lookModuleOf = (look: WallLook): LookModule =>
  Object.hasOwn(LOOK_MODULES, look) ? LOOK_MODULES[look] : feedLook

/** The looks the host can switch this wall to: those fit for its groups. */
export const lookChoices = (groupCount: number): WallLook[] =>
  WALL_LOOKS.filter((look) => wallLookFits(look, groupCount))
