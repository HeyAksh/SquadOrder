import { Divide, PieChart, SlidersHorizontal } from "lucide-react";
import type { SplitMethod } from "@/lib/types";

export const SPLIT_OPTIONS: { id: SplitMethod; title: string; desc: string; icon: typeof Divide }[] = [
  { id: "equal", title: "Equal", desc: "Fees, taxes & discount shared evenly", icon: Divide },
  { id: "proportional", title: "Proportional", desc: "Bigger order, bigger share of fees", icon: PieChart },
  { id: "custom", title: "Custom", desc: "You set amounts, the rest auto-adjusts", icon: SlidersHorizontal },
];
