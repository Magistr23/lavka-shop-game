const VIEWS = new Set(["shop", "analytics", "learning", "help"]);
/** Respect deep links, otherwise teach day-one players without changing saved economy. */
export function initialView(day, hash) {
  const requested = hash.replace(/^#/, "");
  return VIEWS.has(requested) ? requested : day === 1 ? "help" : "shop";
}
