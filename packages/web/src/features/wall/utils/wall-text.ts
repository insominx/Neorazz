import type { WallRecordCard, WallRecordWall } from "@razzia/common/types/wall"

// Who sent an idea and its group, where it has them: " (Ana, Time)".
const asideOf = (card: WallRecordCard, groups: readonly string[]): string => {
  const parts = [
    card.name,
    card.group === undefined ? undefined : groups.at(card.group),
  ].filter((part): part is string => Boolean(part))

  return parts.length > 0 ? ` (${parts.join(", ")})` : ""
}

/**
 * A wall as plain text, to paste into notes or a document: its prompt, then
 * each idea in the order it came, with who sent it and its group.
 */
export const wallText = (wall: WallRecordWall): string =>
  wall.cards.length > 0
    ? [
        wall.prompt,
        "",
        ...wall.cards.map(
          (card) => `- ${card.text}${asideOf(card, wall.groups)}`,
        ),
      ].join("\n")
    : wall.prompt

/** A room's walls as plain text, one after another under the room's line. */
export const wallsText = (
  heading: string,
  walls: readonly WallRecordWall[],
): string => [heading, ...walls.map(wallText)].join("\n\n")
