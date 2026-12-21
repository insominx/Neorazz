// Inside any frame a manager page may be on a projected screen (a deck's
// frame shows manager pages to the room), so a page that shows what students
// wrote draws a notice there instead.
export const isFramed = (win: { self: unknown; top: unknown }): boolean => {
  try {
    return win.self !== win.top
  } catch {
    // A parent of another origin that will not say: framed.
    return true
  }
}
