// Logging with a debug switch. Turn on with settings.debug or
// localStorage["hqolb:debug"] = "1".

function storageFlag() {
  try {
    return localStorage.getItem("hqolb:debug") === "1";
  } catch {
    return false;
  }
}

let debug = storageFlag();

/** Debug is on if the setting is on or localStorage["hqolb:debug"] = "1". */
export function setDebug(on) {
  debug = !!on || storageFlag();
}

export const log = {
  debug: (...a) => debug && console.debug("[hqolb]", ...a),
  info: (...a) => console.info("[hqolb]", ...a),
  warn: (...a) => console.warn("[hqolb]", ...a),
  error: (...a) => console.error("[hqolb]", ...a),
};
