import { EVENTS } from "@razzia/common/constants"
import type { WallSendOutcome } from "@razzia/common/types/wall"
import type { SocketContextValue } from "@razzia/web/features/game/contexts/socket-context"
import { emitWithAck } from "@razzia/web/features/poll/utils/emit-with-ack"
import { useWallStore } from "@razzia/web/features/wall/stores/wall"
import { wallDraftForSend } from "@razzia/web/features/wall/utils/draft"

/**
 * Sends the phone's card once and records what came of it. The nonce goes
 * into the draft before the send leaves, so a reload in between still sends
 * it again as a repeat. `accepted` ends the change (the server's view brings
 * the card back); anything else keeps the draft for another try, with a line
 * that says why. An answer that comes back once the phone has moved on to
 * another wall, or to none, says nothing about what it shows now.
 */
export const sendWallDraft = async (
  socket: SocketContextValue["socket"],
  gameId: string,
): Promise<void> => {
  const store = useWallStore.getState()
  const { phone, draft } = store

  if (store.sending || !phone || !draft || phone.id !== draft.wallId) {
    return
  }

  const outgoing = wallDraftForSend(draft)

  store.setDraft(outgoing)
  store.setResult(null)
  store.setSending(true)

  const outcome = await emitWithAck<WallSendOutcome>((ack) => {
    socket.emit(
      EVENTS.WALL.SEND,
      {
        gameId,
        wallId: phone.id,
        text: outgoing.text,
        group: outgoing.group,
        named: outgoing.named,
        nonce: outgoing.nonce,
      },
      ack,
    )
  })
  const after = useWallStore.getState()

  if (after.phone?.id !== phone.id) {
    return
  }

  after.setSending(false)

  if (outcome === "accepted") {
    after.stopEditing()

    return
  }

  after.setResult(outcome)
}
