// The player's name, in a campaign's own text. A location's description, the intro or an epilogue can say
// {name} or {surname} (or {NAME}, {SURNAME} in capitals, as on a whiteboard), and it's filled in from whoever
// the player is playing: "VALE TO JOIN" for Dr. Jordan Vale, "MORROW TO JOIN" for Ash Morrow.

/** The last word of a name, without a title or punctuation: "Dr. Jordan Vale" → "Vale", "Ash" → "Ash". */
export function surnameOf(name: string): string {
  const words = name.trim().split(/\s+/).map((w) => w.replace(/[^\p{L}\p{N}'-]/gu, "")).filter(Boolean);
  return words.at(-1) ?? name.trim();
}

/** The text with its name placeholders filled in from `name`. */
export function withNames(text: string, name: string): string {
  const surname = surnameOf(name);
  return text
    .replaceAll("{name}", name)
    .replaceAll("{NAME}", name.toUpperCase())
    .replaceAll("{surname}", surname)
    .replaceAll("{SURNAME}", surname.toUpperCase());
}
