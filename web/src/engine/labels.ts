/**
 * V9.1: event labels keep the participants' original Unicode spelling (Félix Auger-Aliassime, Даниил Медведев, 大坂なおみ).
 * Only control characters, line/paragraph separators and the job format's field separator "|" are replaced, and
 * whitespace collapses, so one label stays one line of the job body. Nothing is truncated: selection and checkout
 * rows wrap. Stable keys are the ESPN ids, never the label.
 */
export const cleanLabel = (s: string) => s.normalize("NFC").replace(/[\u0000-\u001F\u007F-\u009F\u2028\u2029|]/g, " ").replace(/\s+/g, " ").trim();
