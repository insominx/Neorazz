import type { MEDIA_TYPES } from "@razzia/common/constants"
import type { AskCount } from "@razzia/common/types/ask"
import type { PollDone } from "@razzia/common/types/poll"
import type { VisualsConfig } from "@razzia/common/types/visuals"
import type { WallDone } from "@razzia/common/types/wall"

export interface Player {
  id: string
  clientId: string
  connected: boolean
  username: string
  points: number
  streak: number
}

// A player's clientId is their reconnect credential, and a host's clientId is
// also their manager login, so it never leaves the server. `never` makes the
// compiler reject a full Player wherever a PublicPlayer is sent.
export type PublicPlayer = Omit<Player, "clientId"> & { clientId?: never }

export interface Answer {
  // The socket id changes on reconnect; the clientId does not.
  clientId: string
  answerId: number
  points: number
  // How long after answering opened this answer came in. The room's fastest
  // right answer is named on the results.
  elapsedMs?: number
}

export type QuestionMediaType =
  | (typeof MEDIA_TYPES)[keyof typeof MEDIA_TYPES]
  | undefined

export interface QuestionMedia {
  type?: QuestionMediaType
  url: string
}

export interface Question {
  question: string
  media?: QuestionMedia
  answers: string[]
  solutions: number[]
  cooldown: number
  time: number
}

export interface Quizz {
  subject: string
  visuals?: VisualsConfig
  questions: Question[]
}

export type QuizzWithId = Quizz & { id: string }

export interface QuizzMeta {
  id: string
  subject: string
  /** How many questions, for the picker. Absent from an older server. */
  questionCount?: number
  /**
   * Against the copy shipped with the server: "committed" when it is the same,
   * "edited" when it was changed here. Absent when no copy was shipped.
   */
  seedState?: "committed" | "edited"
}

export interface GameUpdateQuestion {
  current: number
  total: number
  /**
   * Lecture games only: the 0-based questions played so far, this one
   * included. A deck plays questions in any order, so a phone cannot tell
   * from `current` which are done or whether this is the last.
   */
  played?: number[]
}

export interface PlayerAnswerRecord {
  playerName: string
  answerId: number | null
}

export type QuestionResult = Question & {
  playerAnswers: PlayerAnswerRecord[]
}

export interface GameResultPlayer {
  username: string
  points: number
  rank: number
}

export interface GameResult {
  id: string
  subject: string
  date: string
  players: GameResultPlayer[]
  questions: QuestionResult[]
  // A lecture game that closed before its final standings.
  partial?: boolean
}

// A lecture game plays one question at a time, whenever the deck asks for it.
export interface LectureState {
  inviteCode: string
  total: number
  // 0-based indices of the questions that have started, ascending.
  played: number[]
  // The question started most recently, or null before the first.
  current: number | null
  finished: boolean
  // Polls that closed in this room, oldest first, at most 50. Absent until the
  // first one closes, so a room without polls sends what it always did.
  pollsDone?: PollDone[]
  // The room's question box: how many new questions (at most 10) and whether
  // phones can send. Absent until the box first changes (an ask arrives or
  // the box closes), so a room without asks sends what it always did; absent
  // means none waiting and open. Never a question's text or a name.
  asks?: AskCount
  // Idea walls that closed in this room, oldest first, at most 50, with their
  // card counts. Absent until the first one closes. Never a card.
  wallsDone?: WallDone[]
}

export type LectureOutcome =
  | "accepted"
  | "notLecture"
  | "notManager"
  | "invalidIndex"
  | "alreadyPlayed"
  | "busy"
  | "noPlayers"
  | "finished"
  | "nothingPlayed"

export interface GameResultMeta {
  id: string
  subject: string
  date: string
  playerCount: number
}
