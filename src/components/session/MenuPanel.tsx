"use client";

import { Minus, Plus, Search, Sparkles } from "lucide-react";
import { useMemo, useState } from "react";
import { AvatarStack, Money, VegMark, cx } from "@/components/ui";
import type { CartItem, Menu } from "@/lib/types";

export function MenuPanel({
  menu,
  mine,
  othersByItem,
  disabled,
  onAdd,
  onSetQty,
}: {
  menu: Menu;
  /** menuItemId -> my cart line */
  mine: Map<string, CartItem>;
  /** menuItemId -> names of other squad members who picked it */
  othersByItem: Map<string, string[]>;
  disabled: boolean;
  onAdd: (menuItemId: string) => void;
  onSetQty: (cartItemId: string, qty: number) => void;
}) {
  const [vegOnly, setVegOnly] = useState(false);
  const [q, setQ] = useState("");
  const r = menu.restaurant;

  const grouped = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const filtered = menu.items.filter(
      (i) => (!vegOnly || i.isVeg) && (!needle || `${i.name} ${i.description}`.toLowerCase().includes(needle)),
    );
    const popular = filtered.filter((i) => i.bestseller);
    const sections = menu.categories
      .map((c) => ({ category: c, items: filtered.filter((i) => i.category === c) }))
      .filter((s) => s.items.length);
    return needle || popular.length === 0 ? sections : [{ category: "Bestsellers", items: popular }, ...sections];
  }, [menu, vegOnly, q]);

  return (
    <div>
      <div className="sticky top-[65px] z-20 -mx-4 bg-canvas/95 px-4 pb-2 pt-3 backdrop-blur">
        <div className="flex gap-2">
          <div className="flex h-10 flex-1 items-center gap-2 rounded-xl border border-black/[0.06] bg-white px-3">
            <Search className="h-4 w-4 text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={`Search ${r.name}`} className="w-full bg-transparent text-sm outline-none" />
          </div>
          <button
            onClick={() => setVegOnly((v) => !v)}
            className={cx(
              "flex h-10 items-center gap-2 rounded-xl border px-3 text-sm font-bold",
              vegOnly ? "border-veg bg-emerald-50 text-veg" : "border-black/[0.06] bg-white",
            )}
          >
            <VegMark veg /> Veg
          </button>
        </div>
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
          {grouped.map((g) => (
            <a
              key={g.category}
              href={`#cat-${g.category}`}
              className="h-8 shrink-0 rounded-full bg-white px-3 text-xs font-bold leading-8 shadow-sm hover:bg-ink hover:text-white"
            >
              {g.category}
            </a>
          ))}
        </div>
      </div>

      {grouped.map((g) => (
        <section key={g.category} id={`cat-${g.category}`} className="scroll-mt-40 pt-4">
          <h3 className="mb-2 flex items-center gap-1.5 text-lg font-extrabold">
            {g.category === "Bestsellers" && <Sparkles className="h-4 w-4 text-brand-500" />}
            {g.category} <span className="text-sm font-semibold text-muted">({g.items.length})</span>
          </h3>
          <div className="divide-y divide-black/5 rounded-2xl bg-white px-4 shadow-sm">
            {g.items.map((item) => {
              const line = mine.get(item.id);
              const others = othersByItem.get(item.id) ?? [];
              return (
                <div key={item.id} className="flex gap-4 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <VegMark veg={item.isVeg} />
                      {item.bestseller && <span className="text-[11px] font-extrabold text-brand-600">★ Bestseller</span>}
                    </div>
                    <h4 className="mt-1 font-bold leading-snug">{item.name}</h4>
                    <Money p={item.price} className="text-sm font-bold" />
                    <p className="mt-1 line-clamp-2 text-xs text-muted">{item.description}</p>
                    {others.length > 0 && (
                      <p className="mt-2 flex items-center gap-1.5 text-xs font-semibold text-muted">
                        <AvatarStack names={others} size={18} max={3} />
                        {others.length === 1 ? `${others[0]} picked this` : `${others.length} squad mates picked this`}
                      </p>
                    )}
                  </div>
                  <div className="relative w-28 shrink-0">
                    {item.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element -- remote Swiggy CDN image
                      <img src={item.imageUrl} alt="" loading="lazy" className="h-24 w-28 rounded-xl object-cover" />
                    ) : (
                      <div
                        className="grid h-24 w-28 place-items-center rounded-xl text-4xl"
                        style={{ background: `linear-gradient(135deg, ${r.accentColor}22, ${r.accentColor}0d)` }}
                      >
                        {item.emoji}
                      </div>
                    )}
                    <div className="absolute -bottom-3 left-1/2 z-10 w-24 -translate-x-1/2">
                      {line ? (
                        <div className="flex h-9 items-center justify-between rounded-lg border border-black/10 bg-white text-brand-600 shadow-md">
                          <button disabled={disabled} onClick={() => onSetQty(line.id, line.quantity - 1)} className="grid h-full w-8 place-items-center disabled:opacity-40" aria-label="Remove one">
                            <Minus className="h-4 w-4" />
                          </button>
                          <span className="text-sm font-extrabold">{line.quantity}</span>
                          <button disabled={disabled} onClick={() => onAdd(item.id)} className="grid h-full w-8 place-items-center disabled:opacity-40" aria-label="Add one">
                            <Plus className="h-4 w-4" />
                          </button>
                        </div>
                      ) : (
                        <button
                          disabled={disabled}
                          onClick={() => onAdd(item.id)}
                          className="h-9 w-full rounded-lg border border-black/10 bg-white text-sm font-extrabold text-brand-600 shadow-md transition hover:bg-brand-50 disabled:opacity-40"
                        >
                          ADD
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ))}
      {grouped.length === 0 && <p className="py-10 text-center text-sm text-muted">Nothing matches that search.</p>}
    </div>
  );
}
