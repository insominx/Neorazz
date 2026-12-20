import * as Switch from "@radix-ui/react-switch"
import type { WallMine } from "@razzia/common/types/wall"
import { WALL_LIMITS, cleanWallText } from "@razzia/common/validators/wall"
import Button from "@razzia/web/components/Button"
import { useSocket } from "@razzia/web/features/game/contexts/socket-context"
import { usePlayerStore } from "@razzia/web/features/game/stores/player"
import {
  ANSWER_IDENTITY,
  ANSWER_INK,
} from "@razzia/web/features/game/utils/game-constants"
import PollFrame from "@razzia/web/features/poll/components/PollFrame"
import {
  QUESTION_CLASSES,
  questionTier,
} from "@razzia/web/features/poll/utils/type-tier"
import { sendWallDraft } from "@razzia/web/features/wall/send"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import clsx from "clsx"
import { Send } from "lucide-react"
import { type KeyboardEvent, type SyntheticEvent, useId } from "react"
import { useTranslation } from "react-i18next"

const PROMPT_ID = "wall-prompt"

interface CardProps {
  mine: WallMine
  groups: string[]
  username: string | undefined
}

// The phone's own card, as it went up: its text, its group and, unless the
// author turned it off, their name.
const SentCard = ({ mine, groups, username }: CardProps) => {
  const { t } = useTranslation()
  const group = mine.group === undefined ? null : groups[mine.group]

  return (
    <figure
      data-wall-mine
      className="bg-glass border-border rounded-rz-lg flex flex-col gap-2 border p-4"
    >
      <blockquote className="text-text-primary text-xl leading-snug font-semibold break-words">
        {mine.text}
      </blockquote>
      <figcaption className="text-text-muted flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        {group !== null && mine.group !== undefined && (
          <span className={clsx("font-semibold", ANSWER_INK[mine.group])}>
            {group}
          </span>
        )}
        <span className="font-mono">
          {mine.named && username ? username : t("wall:phone.anonymous")}
        </span>
      </figcaption>
    </figure>
  )
}

/**
 * A phone's idea wall, over whatever quiz screen it was on: the slide's
 * prompt, a box for one short idea, the slide's groups to pick from, and
 * "Show my name", on unless the person turns it off. A sent card can be
 * changed until the wall closes; it stays up meanwhile. The phone never shows
 * anyone else's card.
 */
const PlayerWallSheet = () => {
  const phone = useWallStore((state) => state.phone)
  const draft = useWallStore((state) => state.draft)
  const editing = useWallStore((state) => state.editing)
  const sending = useWallStore((state) => state.sending)
  const result = useWallStore((state) => state.result)
  const gameId = usePlayerStore((state) => state.gameId)
  const username = usePlayerStore((state) => state.player?.username)
  const backgroundUrl = usePlayerStore((state) => state.visuals.backgroundUrl)
  const { socket, isConnected } = useSocket()
  const { t } = useTranslation()
  const nameId = useId()
  const noteId = useId()

  if (!phone) {
    return null
  }

  const { prompt, groups, phase, mine } = phone
  const closed = phase === "closed"
  const removed = phone.removed === true
  const composing = !closed && !removed && (!mine || editing) && draft !== null
  const text = draft?.text ?? ""
  const sendable =
    composing &&
    isConnected &&
    !sending &&
    gameId !== null &&
    cleanWallText(text) !== null

  const send = (event?: SyntheticEvent) => {
    event?.preventDefault()

    if (sendable) {
      void sendWallDraft(socket, gameId)
    }
  }

  // One line: Enter sends, as the keyboard's Send key says.
  const handleKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.nativeEvent.isComposing) {
      event.preventDefault()
      send()
    }
  }

  let kicker = t("wall:label")

  if (removed) {
    kicker = t("wall:phone.removedTitle")
  } else if (closed) {
    kicker = t("wall:phone.closedTitle")
  }

  return (
    <PollFrame backgroundUrl={backgroundUrl} labelledBy={PROMPT_ID}>
      <main
        data-wall-sheet
        className="short:p-3 mx-auto flex min-h-0 w-full max-w-xl flex-1 flex-col overflow-y-auto p-4 pb-6"
      >
        <div className="short:gap-3 my-auto flex flex-col gap-4">
          <header className="flex flex-col gap-2">
            <p className="text-brand text-xs font-bold tracking-[0.12em] uppercase">
              {kicker}
            </p>
            <h2
              id={PROMPT_ID}
              className={clsx(
                "text-text-primary leading-snug font-bold break-words",
                QUESTION_CLASSES[questionTier(prompt)],
              )}
            >
              {prompt}
            </h2>
          </header>

          {removed && (
            <p
              role="status"
              data-wall-removed
              className="text-text-muted text-base"
            >
              {t("wall:phone.removed")}
            </p>
          )}

          {!removed && !composing && mine && (
            <div className="flex flex-col gap-3">
              <SentCard mine={mine} groups={groups} username={username} />
              <p role="status" className="text-text-muted text-sm">
                {closed ? t("wall:phone.closedThanks") : t("wall:phone.sent")}
              </p>
              {!closed && (
                <Button
                  type="button"
                  data-wall-change
                  className="bg-panel text-text-primary border-border border"
                  onClick={() => {
                    useWallStore.getState().startEditing()
                  }}
                >
                  {t("wall:phone.change")}
                </Button>
              )}
            </div>
          )}

          {!removed && closed && !mine && (
            <p role="status" className="text-text-muted text-base">
              {t("wall:phone.closedNone")}
            </p>
          )}

          {composing && (
            <form className="flex flex-col gap-4" onSubmit={send}>
              <div className="flex flex-col gap-1.5">
                <textarea
                  data-wall-text
                  value={text}
                  maxLength={WALL_LIMITS.TEXT}
                  rows={2}
                  readOnly={sending}
                  enterKeyHint="send"
                  aria-labelledby={PROMPT_ID}
                  aria-describedby={noteId}
                  placeholder={t("wall:phone.placeholder")}
                  onChange={(event) => {
                    useWallStore.getState().editDraft({
                      text: event.target.value,
                    })
                  }}
                  onKeyDown={handleKeyDown}
                  className="bg-panel border-border text-text-primary placeholder:text-text-faint focus-visible:outline-brand rounded-rz-md w-full resize-none border p-3 text-lg focus-visible:outline-2"
                />
                <span
                  aria-hidden
                  className="text-text-faint self-end font-mono text-xs"
                >
                  {text.length}/{WALL_LIMITS.TEXT}
                </span>
              </div>

              {groups.length > 0 && (
                <fieldset className="flex flex-col gap-2">
                  <legend className="text-text-muted mb-2 text-sm">
                    {t("wall:phone.groupsLabel")}
                  </legend>
                  <div className="grid grid-cols-2 gap-2">
                    {groups.map((label, index) => {
                      const picked = draft.group === index

                      return (
                        <button
                          key={label}
                          type="button"
                          data-wall-group={index}
                          aria-pressed={picked}
                          disabled={sending}
                          onClick={() => {
                            useWallStore.getState().editDraft({
                              group: picked ? null : index,
                            })
                          }}
                          className={clsx(
                            "rounded-rz-md ease-calm min-h-12 border-2 px-3 py-2 text-left text-base font-semibold break-words transition-transform active:scale-[0.98]",
                            picked
                              ? ANSWER_IDENTITY[index]
                              : "bg-glass border-border text-text-primary",
                          )}
                        >
                          {label}
                        </button>
                      )
                    })}
                  </div>
                </fieldset>
              )}

              <div className="flex flex-col gap-1">
                <div className="flex items-center gap-3">
                  <Switch.Root
                    id={nameId}
                    data-wall-named
                    checked={draft.named}
                    disabled={sending}
                    onCheckedChange={(named) => {
                      useWallStore.getState().editDraft({ named })
                    }}
                    className="bg-panel border-border focus-visible:outline-brand data-[state=checked]:bg-brand ease-calm relative h-6 w-11 shrink-0 cursor-pointer rounded-full border transition-colors focus-visible:outline-2"
                  >
                    <Switch.Thumb className="bg-text-primary ease-calm block size-4 translate-x-1 rounded-full transition-transform data-[state=checked]:translate-x-5.5" />
                  </Switch.Root>
                  {/* The label toggles the switch, so it carries the
                      finger-sized target the slim switch does not. */}
                  <label
                    htmlFor={nameId}
                    className="text-text-primary py-3 text-sm font-semibold"
                  >
                    {t("wall:phone.named")}
                  </label>
                </div>
                <p
                  id={noteId}
                  data-wall-note
                  className="text-text-muted text-sm"
                >
                  {draft.named && username
                    ? t("wall:phone.noteNamed", { name: username })
                    : t("wall:phone.noteAnonymous")}
                </p>
              </div>

              <div className="flex flex-col gap-2">
                <p
                  role="status"
                  data-wall-outcome={result ?? undefined}
                  className="text-warning min-h-5 text-sm font-semibold"
                >
                  {result && t(`wall:phone.outcome.${result}`)}
                </p>
                <Button
                  type="submit"
                  data-wall-send
                  size="lg"
                  disabled={!sendable}
                >
                  <Send aria-hidden className="size-5" />
                  {sending && t("wall:phone.sending")}
                  {!sending &&
                    (editing
                      ? t("wall:phone.sendChange")
                      : t("wall:phone.send"))}
                </Button>
                {editing && (
                  <Button
                    type="button"
                    data-wall-keep
                    className="bg-panel text-text-primary border-border border"
                    disabled={sending}
                    onClick={() => {
                      useWallStore.getState().stopEditing()
                    }}
                  >
                    {t("wall:phone.keep")}
                  </Button>
                )}
              </div>
            </form>
          )}
        </div>
      </main>
    </PollFrame>
  )
}

export default PlayerWallSheet
