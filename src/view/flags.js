// Language flags. Windows has no flag emoji (it draws the two letters), so
// check once by drawing one on a canvas: colour = real flag.

import { flagOf, LANGUAGES } from "../core/model.js";

let supported;

export function flagsSupported() {
  if (supported !== undefined) return supported;
  supported = false;
  try {
    const c = document.createElement("canvas");
    c.width = c.height = 24;
    const g = c.getContext("2d", { willReadFrequently: true });
    g.textBaseline = "top";
    g.font = '20px "Noto Color Emoji", "Apple Color Emoji", "Segoe UI Emoji", "Twemoji Mozilla", sans-serif';
    g.fillText(flagOf("ja"), 0, 0); // white with a red disc: red pixels only if drawn as a flag
    const d = g.getImageData(0, 0, 24, 24).data;
    for (let i = 0; i < d.length; i += 4) {
      if (d[i + 3] > 100 && d[i] > 150 && d[i + 1] < 90 && d[i + 2] < 90) {
        supported = true;
        break;
      }
    }
  } catch {
    /* no canvas: keep text */
  }
  return supported;
}

/** Short label for a card: flag if the system can draw it, else the code. */
export function langBadge(lang) {
  const f = flagOf(lang);
  return f && flagsSupported() ? { text: f, flag: true } : { text: lang, flag: false };
}

/** Name with the flag in front, for the panel and tooltip. */
export function langName(lang) {
  const name = LANGUAGES[lang] || lang;
  const f = flagOf(lang);
  return f && flagsSupported() ? `${f} ${name}` : name;
}
