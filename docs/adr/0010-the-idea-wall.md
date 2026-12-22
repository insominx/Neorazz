# 0010. The idea wall: a lane the room writes to

Date: 2026-12-20  
Status: Proposed.

## Context

A deck slide asks the room something ("Something you always wanted to make for your class, but never did"). Every phone answers in a sentence, and the answers appear on the projector while the room keeps writing, so people read each other's ideas. It is the opposite of an ask (`0006`): the text is meant for the room.

The presenter asked for it on 2026-11-18 and judged ten looks in a live lab on 2026-12-20 (razzia-workflow task 0018). Decided then: four looks in the first build (Live feed, Constellation, columns by group, Departure board), named by the slide and switched live by the presenter without losing a card; groups named by the slide (two to four, or none); a spotlight switch in every look, off at the start; names "optional but default to show"; phones never show the wall; the presenter can remove any card and pin one; a record per room, readable afterwards. Not in this build: the word cloud, starting a wall without a deck, and reopening a closed wall.

A lecture room (`0002`) already runs lanes beside the quiz (polls `0004`, `0005`; asks `0006`). In a deck the host page is the projector, and the presenter's keys reach the deck, not the host page (`FORWARDED_KEYS`). Embedding is a public contract (`0009`). Up to sixty students and the teacher share one network address in a classroom.

## Decision

A **wall** runs in its own lane beside the quiz, the polls and the asks, with its own state on the server, its own events and its own client store. The quiz's status machine, scoring, caches and payloads, the poll lane and the ask lane are not changed, beyond the one-activity lock below. The code calls it the wall lane (`Wall`, `WallManager`, `features/wall`, `config/walls/`, events `wall:*` and `manager:*Wall*`, bridge feature `wall`). People read "idea wall"; a card on it is an "idea".

### What people see

- **W1. A card is for the room, and only the projector shows it.** A card's text and name go to the host page, which draws them, and to the author's own phone. They never go to another phone, into `manager:lectureState`, into a bridge message, or into the bridge state. The deck learns counts only.
- **W2. Names show unless the author turns them off.** Each phone has a "Show my name" switch, on at the start, and the phone says before sending that the name goes on the screen. The name is the seat's join name, read from the server's player record when the card is sent, never from the payload. A card sent without it has no author anywhere: neither the card nor its record holds a client id, a socket id or a name.
- **W3. Phones never show the wall.** A phone sees the prompt, the groups and its own card.
- **W4. The presenter moderates after the fact.** A card goes up the moment it is sent. With Neorazz's controls up (Q), every card can be removed or pinned. A removed card leaves the projector at once, is deleted from the record, and the author's phone says so; that seat cannot send to this wall again. One card can be pinned at a time; pinning enlarges it for the presenter to talk about.
- **W5. Nothing about a card is logged** (no text, name, client id or socket id), on success, refusal or a failed write.
- **W6. Card ids are random** (`nanoid`), never time-ordered. A card's time is kept to the minute it arrived in.

### The lane

- **One wall at a time per lecture room.** A lecture room's `WallManager` holds the wall on stage, the walls that closed (`done`), the room's record, and per-seat counters and nonces. It imports nothing from `RoundManager`, `PollManager`, `AskManager`, `Game` or storage; `Game` hands it the player list, a save function and its emitters.
- **Starting.** `manager:startWall { gameId, wall: { id, prompt, look?, groups? } }` is acked with an outcome: `accepted`, `notLecture`, `notManager`, `invalid`, `busy`, `alreadyRan` or `full`. The rules, checked on the server:
  - `id`: a slug, as a deck poll's (1 to 64 lowercase letters, digits and hyphens, starting with a letter or digit). A wall runs once per room: an id that already ran here answers `alreadyRan`. A room runs at most 50 walls (`full`).
  - `prompt`: 1 to 280 characters, cleaned as an ask's text, on one line.
  - `groups`: none, or 2 to 4 labels of 1 to 24 characters, different from each other ignoring case. Group _n_ is drawn in answer colour _n_ (amber, blue, pink, ice): never green or red, which mean right and wrong (`packages/web/STYLE.md`).
  - `look`: one of `feed`, `constellation`, `columns`, `board`. An unknown look, or `columns` without groups, opens in the first look of the host's list (`feed`), so a deck written for a later host still opens a wall. A look that retires stays a name that opens.
- **When a wall can start.** In a lecture room at rest (the lobby, between questions, after the podium), as a deck poll (`0005`). A poll or wall that is open answers `busy`. A closed poll's result or a closed wall on the stage is replaced in the same step, so back-to-back faces never show the quiz between them.
- **The one-activity lock.** While a wall is on the stage, open or closed, the quiz is held as it is under a poll: `start`, the next round, the standings, `playQuestion` and `finish` answer `busy`, and a poll cannot start over an open wall.
- **Closing and leaving.** `manager:closeWall { gameId, wallId? }` stops the phones; the cards stay up, the wall joins the room's `done` list, and its record is written. `manager:dismissWall { gameId, wallId? }` takes the wall off the stage and gives the room back to the quiz; dismissing an open wall closes it first. A named wall that is not the one on the stage answers `notCurrent`; nothing on the stage answers `none`.
- **The view.** `manager:wallView { gameId, look?, spotlight? }` changes the look or the spotlight of the wall on the stage. The server keeps both, so a reloaded host page comes back to the same look. A look the wall cannot take (unknown, or `columns` without groups) answers `invalid` and changes nothing.
- **Moderation.** `manager:wallRemove { gameId, cardId }` and `manager:wallPin { gameId, cardId | null }`, by the game's manager only. A removal that names a card its author has since replaced takes the seat's card now, so an edit never outruns it.
- **Sending.** `wall:send { gameId, wallId, text, group, named, nonce }` is acked with an outcome (an accepted card reaches its author's phone in `wall:state`): `accepted`, `notLecture`, `notPlayer`, `closed` (the named wall is not open on the stage), `invalid`, `tooFast`, `tooMany`, `full` or `removed`. Text is 1 to 60 characters on one line, cleaned as an ask's (control characters and reordering marks stripped, line breaks and runs of spaces made one space, ends trimmed), with at least one character that shows and at most four marks stacked on a letter. `group` is a group's index or `null`. One card per seat: a second send replaces the first, which leaves the wall, and the new text arrives as a new card. The caps are per seat and per wall, never per address: one send per seat every 2 seconds (`tooFast`), 20 sends per seat per wall (`tooMany`), 150 cards on a wall and 3,000 sends per wall (`full`). A seat costs nothing to invent, so the caps are a speed bump and the presenter's Remove is the defence. No cap ever touches the manager's own commands. The phone makes a random nonce per draft; a nonce accepted in this room in the last 30 minutes answers `accepted` again and changes nothing.
- **What each screen is told.** Each screen gets its own view, and nothing is broadcast to the room. `wall:state` carries a phone its view, `{ id, prompt, groups, phase, mine, removed? }`, where `mine` is that seat's own card; `wall:host` carries the host page its view, which adds `look`, `spotlight`, `pinned` and every card `{ id, n, text, group, name, at }` (`n` counts arrivals on this wall). `null` means no wall on the stage. A change sends its view to each screen it changes: a card goes to the host page and back to its author's phone only. `wall:sync { gameId }` answers the sender's view, for a screen that has just opened, and both reconnect payloads carry `wall` while one is on the stage, as they carry `poll`.
- **What the host page and the deck see of done walls.** `LectureState.wallsDone` (`[{ id, cards }]`, oldest first, at most 50) is pushed through `manager:lectureState` when a wall closes. It is absent until the first wall closes, so a lecture room without walls sends exactly what it always did. `manager:wallGet { gameId, wallId }` answers a done wall's host view as it was left, for a review.
- **Write-through storage.** One record per room, `config/walls/<id>.json` (`{ id, gameSubject, date, walls: [{ id, prompt, groups, startedAt, closedAt?, cards: [{ id, text, group, name?, at }] }] }`), created when the room's first wall starts and written atomically (`writeFileAtomic`) on every change, because the host sleeps when idle and a restart loses live rooms. A replaced card keeps only its latest text; a removed card is deleted. A failed write is logged without content, the record stays in memory marked not saved, and the next change or the room's close tries again. Listing never throws. Every record id from a client passes `isSafeId`. The files are never served.
- **Reading walls afterwards.** `/manager/walls`, behind the manager login: the rooms' records, newest first; a record shows each wall's prompt, groups and cards, with Copy (the wall as plain text) and Delete (refused for a live room's record, `live`). It refuses to draw inside a frame, because a deck's frame is the projector and a record can hold another class's names. Its events (`walls:list`, `walls:get`, `walls:delete`) need the login and answer through an ack. The lane adds nothing to `ManagerConfig`.
- **The phone.** While a wall is on the stage, the phone's screen is the wall sheet, drawn over the quiz's screen as a poll's is: the prompt, a text box with a count, the groups as optional buttons, the "Show my name" switch and its line, and Send. After sending it shows the card and Change it; the card stays up while it is changed, until the new one replaces it. Closed, it says so and keeps the card. The question button is hidden while a wall is on the stage. The draft, its group, its switch and its nonce are kept in the tab's session storage until sent.

### The projector

- **The stage.** The host page draws the wall on a 1920×1080 layer scaled to fit, over the slide (`data-backdrop="slide"`), with the quiz's screen hidden and inert under it, as under a poll. The layer is a dialog marked `data-deck-keys`, so the presenter's keys still reach the deck. It has no sky of its own: like a poll's frame it stands on the host page's backdrop, or on the deck's slide when the deck asks for `backdrop: slide`, so a deck that wants the lab's skies puts them on the wall's slide. The stage draws the kicker and the prompt from the command (fitted to two lines), and the look draws the cards; a look may draw the prompt itself instead. The slide's own prompt is for hosts without the wall.
- **Looks are modules.** Each look is an imperative module that the stage mounts, with the lab's contract: `mount(ctx)` returns `add(card, { instant })`, `remove(id)`, `pin(id | null)`, `setPresenter(on)`, `setClosed(on, count)` and `destroy()`. The lab's helpers (`onFrame`, `timeout`, `fit`, `rng`, `hash`, `el`) are one shared module; a look's CSS is a stylesheet bundled with it, not injected, and it uses the product's fonts and colour tokens. React owns the lane's state; a look only draws. A switch destroys one look and adds every card to the next at rest.
- **The spotlight** is a layer over any look: while it is on, a new card first fills the middle of the screen (3 seconds, 0.5 s less for each card waiting, at least 1.2 s), then lands in the look. Cards that arrive together wait their turn. Off at the start of every wall.
- **Neorazz's controls (Q).** While the host's own controls show (`hostControls`, the deck's `controls`), the stage shows a look picker (columns only with groups), the spotlight switch, Close or Done, a Remove on every card, and pinning by clicking a card.
- **Type.** A card's text is at least 28 px at 1080p, the lab's lit-room floor that the presenter judged, below `STYLE.md`'s 43 px room floor: sixty 60-character cards do not fit one screen at 43 px. `STYLE.md` records it as the wall's exception.

### The deck

- The bridge lists `wall` in `features`, and the state gains `wall` (`{ id, phase, look, spotlight, cards } | null`, where `cards` is a count), `wallsDone` (`[{ id, cards }]`), `reviewingWall` (a done wall's id or `null`) and `wallLooks` (the looks this host draws, in order; the first is the default).
- Commands: `startWall { wall }`, `closeWall { wallId?, gameId? }`, `dismissWall { wallId?, gameId? }`, `wallView { look?, spotlight? }` (either alone, as in `sound`) and `reviewWall { id | null }`. They are never held: before the page hosts a room they answer `notAttached`. A start that fails the rules is answered `invalid` with `error` `wallInvalid`, and so is a malformed `startWall`. `reviewWall` shows a done wall again as it was left, on this page only, as `reviewPoll`; while one shows, `wallView` changes its look on this page.
- The deck's face is the course repository's (`Tools/razzia-host/`): `data-razzia="wall"`, `data-razzia-wall="<id>"`, `[data-wall-prompt]`, `data-wall-look` and the groups. A deck key sends `wallView`, because the presenter's keys reach the deck. Without Neorazz, or on a host that does not list `wall`, the face is a slide with the prompt on it.
- Protocol version stays 1. `protocol.ts`, `docs/embedding.md` and `public/neorazz-embed.js` change together.

## Alternatives considered

- **A wall as a kind of poll** (free-text options). Rejected: free text, per-card moderation, names on the projector and a record of words are a different lane, and the poll's screens are bars. The presenter dropped the poll-like look in the lab.
- **The cards in the bridge state**, so a deck could draw its own wall. Rejected (W1): every deck would carry the looks, and names would travel to every page allowed to embed.
- **The looks as `FEATURES` entries** (`wallBoard`, ...). Rejected for `wallLooks`: one token per look, the same one the command takes, and the list's order gives the default.
- **Moderation before a card shows** (the presenter approves each one). Rejected by the presenter: a card goes up the moment it is sent.
- **Several cards per seat.** Rejected: one card per seat, replaced by an edit, keeps the wall to the room's size and the caps simple.
- **The spotlight's timing on the server.** Rejected: it is drawing; the server keeps only the switch, so a reload keeps it.
- **Any limit keyed on the address.** Rejected: a classroom is one address.
- **A tab on the manager's configuration page for the records.** Rejected: the deck's frame can show those pages on the projector.

## Consequences

- Common, socket and web ship together, as before. An old phone page ignores `wall:state`; a new page on an old server never gets one and never shows the sheet. An old deck ignores `wall`; a new deck on an old host sees no `wall` feature and shows its slide.
- Each card is one `wall:state` to the host and one atomic write of the room's record.
- Records keep names with words on the host's volume until the presenter deletes them.
- A host restart loses the wall on the stage, as it loses the room (`0002`); the record survives as written.
- The bridge state grows by four fields; a room without walls reports `wall: null`, `wallsDone: []`, `reviewingWall: null`.
- Phone, projector and manager copy is in `wall.json` in all six languages. The es, fr, it, de and ja strings are checked for key parity only and want a native reader.
