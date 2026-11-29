import { CHECKOUT_DICTS } from "./checkout";
import { NATIVE_DICTS } from "./native";
import { UI_KEYS } from "./keys";
import { ES } from "./es";
import { PT } from "./pt";
import { IT } from "./it";
import { RU } from "./ru";
import { JA } from "./ja";
import { ZH } from "./zh";
import { TH } from "./th";
import { PCM } from "./pcm";

export { UI_KEYS };
import { FR_UI as FR_BASE } from "./fr";
import { V5 } from "./v5";
import { V6 } from "./v6";
import { V7 } from "./v7";
import { V8 } from "./v8";
import { V9 } from "./v9";
import { V10 } from "./v10";
import { V11 } from "./v11";
import { V12 } from "./v12";
import { V13 } from "./v13";
import { V14 } from "./v14";
import { V15 } from "./v15";
import { V16 } from "./v16";
import { V17 } from "./v17";
/** French: the earlier catalogue wins where both have an entry, so existing wording is unchanged. */
export const FR_UI: Record<string, string> = { ...CHECKOUT_DICTS.fr, ...NATIVE_DICTS.fr, ...V17.fr, ...V16.fr, ...V15.fr, ...V14.fr, ...V13.fr, ...V12.fr, ...V11.fr, ...V10.fr, ...V9.fr, ...V8.fr, ...V7.fr, ...V6.fr, ...V5.fr, ...FR_BASE };
/** League codes are the same in every language; they still get an entry so the coverage check sees them handled. */
export const SAME: Record<string, string> = Object.fromEntries(["UFC", "NHL", "NFL", "NBA", "MLB"].map((k) => [k, k]));
export const UI_ROWS: Record<string, readonly string[]> = { es: ES, pt: PT, it: IT, ru: RU, ja: JA, zh: ZH, th: TH, pcm: PCM };
/** A row shorter than UI_KEYS leaves the tail without entries (English fallback), which the coverage check reports. */
export const UI_DICTS: Record<string, Record<string, string>> = Object.fromEntries(
  Object.entries(UI_ROWS).map(([l, row]) => [l, { ...CHECKOUT_DICTS[l], ...NATIVE_DICTS[l], ...SAME, ...V17[l], ...V16[l], ...V15[l], ...V14[l], ...V13[l], ...V12[l], ...V11[l], ...V10[l], ...V9[l], ...V8[l], ...V7[l], ...V6[l], ...V5[l], ...Object.fromEntries(UI_KEYS.flatMap((k, i) => (row[i] === undefined ? [] : [[k, row[i]]]))) }]),
);
