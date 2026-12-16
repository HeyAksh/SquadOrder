/** Swiggy search needs a query, so the home page's chips map to queries. */
export const CHIPS = [
  { id: "popular", label: "Popular" },
  { id: "biryani", label: "Biryani" },
  { id: "pizza", label: "Pizza" },
  { id: "burger", label: "Burgers" },
  { id: "chinese", label: "Chinese" },
  { id: "south indian", label: "South Indian" },
  { id: "north indian", label: "North Indian" },
  { id: "rolls", label: "Rolls" },
  { id: "desserts", label: "Desserts" },
] as const;

/** "Popular" mixes a few queries that suit the time of day (IST). */
export function queriesFor(chip: string, now: Date): string[] {
  const c = chip.toLowerCase();
  if (c !== "popular") return CHIPS.some((x) => x.id === c) ? [c] : ["biryani"];
  const hourIst = (now.getUTCHours() + 5.5 + 24) % 24;
  if (hourIst >= 6 && hourIst < 11) return ["breakfast", "south indian", "coffee"];
  if (hourIst >= 16 && hourIst < 19) return ["snacks", "rolls", "pizza"];
  if (hourIst >= 23 || hourIst < 6) return ["pizza", "burger", "biryani"];
  return ["biryani", "pizza", "north indian"];
}
