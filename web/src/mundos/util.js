/** Ids of the newest `n` records (ids start at 1), newest first. */
export function ultimosIds(total, n = 40) {
  const ids = [];
  for (let i = total; i >= 1 && ids.length < n; i--) ids.push(i);
  return ids;
}

/** datetime-local value -> unix seconds */
export function aUnix(valor) {
  const t = Date.parse(valor);
  if (!Number.isFinite(t)) throw new Error("Fecha inválida.");
  return Math.floor(t / 1000);
}

/** unix seconds -> value for <input type="datetime-local"> */
export function aLocal(seg) {
  const d = new Date(seg * 1000);
  const p = (x) => String(x).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
