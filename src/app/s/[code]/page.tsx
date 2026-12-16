"use client";

import { ChevronRight, RotateCcw, UserPlus, WifiOff, X } from "lucide-react";
import Link from "next/link";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookingCelebration } from "@/components/session/BookingCelebration";
import { JoinScreen } from "@/components/session/JoinScreen";
import { MenuPanel } from "@/components/session/MenuPanel";
import { OrderPanel } from "@/components/session/OrderPanel";
import { ShareSheet } from "@/components/session/ShareSheet";
import { SplitReview } from "@/components/session/SplitReview";
import { SquadCart, UnlockBanner } from "@/components/session/SquadCart";
import { SquadHeader } from "@/components/session/SquadHeader";
import { Avatar, Button, Logo, Money, Spinner, cx } from "@/components/ui";
import {
  api,
  forgetSquad,
  getIdentities,
  isGone,
  saveIdentity,
  useSessionView,
  type Identity,
  type SessionView,
} from "@/lib/client";
import { formatINR } from "@/lib/money";
import type { CartItem, Menu } from "@/lib/types";

export default function Page() {
  return (
    <Suspense fallback={<Spinner label="Opening squad…" />}>
      <SquadRoom />
    </Suspense>
  );
}

interface Toast {
  id: number;
  text: string;
  who?: string;
}

function SquadRoom() {
  const { code: rawCode } = useParams<{ code: string }>();
  const code = rawCode.toUpperCase();
  const params = useSearchParams();
  const router = useRouter();
  const demo = params.get("demo") === "1";
  // "Not you?" -> show the join screen. State, not just the URL, so auto-resume can't race it.
  const [forceNew, setForceNew] = useState(params.get("new") === "1");
  const { view, error, act, clockOffset, refresh, setView, reconnecting } = useSessionView(code);
  const gone = isGone(error);

  const [meId, setMeId] = useState<string | null>(params.get("m"));
  const [menu, setMenu] = useState<Menu | null>(null);
  const [shareOpen, setShareOpen] = useState(params.get("share") === "1");
  const [tab, setTab] = useState<"menu" | "cart">("menu");
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [freshIds, setFreshIds] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState<string | null>(null);
  const prev = useRef<SessionView | null>(null);
  const [resumedAs, setResumedAs] = useState<string | null>(null);
  const [celebrate, setCelebrate] = useState(false);

  const me = view?.session.members.find((m) => m.id === meId) ?? null;

  const goAs = useCallback(
    (id: Identity) => {
      saveIdentity(code, id);
      setForceNew(false);
      setMeId(id.memberId);
      router.replace(`/s/${code}?m=${id.memberId}${demo ? "&demo=1" : ""}`);
    },
    [code, demo, router],
  );

  // Who this device was in this squad (still a member), most recent first.
  const savedHere = useMemo(
    () => (view ? getIdentities(code).filter((k) => view.session.members.some((m) => m.id === k.memberId)) : []),
    [code, view],
  );
  const willResume = !!view && !me && !forceNew && savedHere.length > 0;

  // Auto-rejoin: plain invite link, home page or a stale ?m= puts you back in your squad.
  useEffect(() => {
    if (!view || me) return;
    if (meId) forgetSquad(code, meId); // the ?m= member isn't in this squad any more
    if (willResume) {
      setResumedAs(savedHere[0].name);
      goAs(savedHere[0]);
    }
  }, [view, me, meId, willResume, savedHere, code, goAs]);

  // A squad that expired or never existed: forget it on this device.
  useEffect(() => {
    if (gone) forgetSquad(code);
  }, [gone, code]);

  const toast = useCallback((text: string, who?: string) => {
    const id = Date.now() + Math.random();
    setToasts((t) => [...t.slice(-1), { id, text, who }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);

  // Remember this identity on the device (also powers "Your squads" on the home page).
  const restaurantName = view?.restaurant.name;
  const restaurantEmoji = view?.restaurant.emoji;
  useEffect(() => {
    if (me)
      saveIdentity(code, {
        memberId: me.id,
        name: me.name,
        isHost: me.isHost,
        restaurantName,
        emoji: restaurantEmoji,
      });
  }, [code, me?.id, me?.name, me?.isHost, restaurantName, restaurantEmoji]); // eslint-disable-line react-hooks/exhaustive-deps

  // Menu (via the adapter-backed API) once we know the restaurant.
  const restaurantId = view?.session.restaurantId;
  useEffect(() => {
    if (restaurantId) api<Menu>(`/api/restaurants/${restaurantId}/menu`).then(setMenu);
  }, [restaurantId]);

  // Live activity: toast + highlight what other people did since the last poll.
  useEffect(() => {
    if (!view || !me) return;
    const p = prev.current;
    prev.current = view;
    if (!p) return;
    const name = (id: string) => view.session.members.find((m) => m.id === id)?.name ?? "Someone";
    const oldIds = new Set(p.session.items.map((i) => i.id));
    const added = view.session.items.filter((i) => !oldIds.has(i.id));
    for (const m of view.session.members) {
      if (!p.session.members.some((x) => x.id === m.id) && m.id !== me.id) toast(`${m.name} joined the squad`, m.name);
    }
    const byMember = new Map<string, CartItem[]>();
    for (const i of added) if (i.memberId !== me.id) byMember.set(i.memberId, [...(byMember.get(i.memberId) ?? []), i]);
    for (const [id, list] of byMember) {
      toast(list.length === 1 ? `${name(id)} added ${list[0].name}` : `${name(id)} added ${list.length} items`, name(id));
    }
    if (added.length) {
      setFreshIds(new Set(added.map((i) => i.id)));
      setTimeout(() => setFreshIds(new Set()), 2000);
    }
    if (p.session.status === "open" && view.session.status === "locked") toast("🔒 Cart locked. Time to split the bill.");
    // Payments: the host hears about claims; members hear when they're confirmed or the QR appears.
    const isHostNow = view.session.hostMemberId === me.id;
    const claims = view.session.paymentClaims ?? {};
    const oldClaims = p.session.paymentClaims ?? {};
    if (isHostNow) {
      for (const id of Object.keys(claims)) {
        if (oldClaims[id] == null) {
          const share = view.split.shares.find((x) => x.memberId === id);
          toast(`💸 ${name(id)} says they paid you${share ? ` ${formatINR(share.final)}` : ""}. Confirm when it arrives.`, name(id));
        }
      }
    } else {
      if (!p.session.paid[me.id] && view.session.paid[me.id]) toast(`✅ ${name(view.session.hostMemberId)} confirmed your payment`);
      if (view.session.status === "ordered" && !p.session.hostUpiId && view.session.hostUpiId)
        toast(`📲 ${name(view.session.hostMemberId)} added their UPI. Your pay QR is ready.`);
    }
    // The payoff moment: everyone in the squad sees the booking animation when the order lands.
    if (p.session.status !== "ordered" && view.session.status === "ordered") setCelebrate(true);
  }, [view, me, toast]);

  const run = useCallback(
    async (label: string, body: Record<string, unknown>) => {
      setBusy(label);
      try {
        await act({ memberId: meId, ...body });
      } catch (e) {
        toast(`⚠️ ${(e as Error).message}`);
      } finally {
        setBusy(null);
      }
    },
    [act, meId, toast],
  );

  const mine = useMemo(() => {
    const m = new Map<string, CartItem>();
    view?.session.items.filter((i) => i.memberId === meId).forEach((i) => m.set(i.menuItemId, i));
    return m;
  }, [view, meId]);

  const othersByItem = useMemo(() => {
    const m = new Map<string, string[]>();
    if (!view) return m;
    for (const i of view.session.items) {
      if (i.memberId === meId) continue;
      const n = view.session.members.find((x) => x.id === i.memberId)?.name;
      if (n) m.set(i.menuItemId, [...(m.get(i.menuItemId) ?? []), n]);
    }
    return m;
  }, [view, meId]);

  if (gone)
    return (
      <main className="mx-auto max-w-md p-6 text-center">
        <Logo className="text-lg" />
        <p className="mt-12 text-5xl">⌛</p>
        <p className="mt-3 text-xl font-extrabold">This squad has ended</p>
        <p className="mt-1 text-sm text-muted">
          Squads close after their order window and are cleared a while after the order is placed. {error?.message}
        </p>
        <Link href="/" className="mt-6 inline-block rounded-xl bg-brand-500 px-5 py-3 font-bold text-white">
          Start a new squad
        </Link>
      </main>
    );
  if (error && !view)
    return (
      <main className="mx-auto max-w-md p-6 text-center">
        <Logo className="text-lg" />
        <p className="mt-12 text-xl font-extrabold">Can&apos;t reach SquadOrder</p>
        <p className="mt-1 text-sm text-muted">Check your connection. Your squad and cart are saved.</p>
        <Button className="mt-6" onClick={refresh}>
          <RotateCcw className="h-4 w-4" /> Try again
        </Button>
      </main>
    );
  if (!view) return <Spinner label="Opening squad…" />;
  if (willResume) return <Spinner label="Rejoining your squad…" />;

  if (!me) {
    return (
      <JoinScreen
        view={view}
        clockOffset={clockOffset}
        onContinue={goAs}
        onJoin={async (name) => {
          const res = await api<{ memberId: string; view: SessionView }>(`/api/sessions/${code}`, { action: "join", name });
          localStorage.setItem("squadorder:name", name.trim());
          setView(res.view); // includes the new member, so the room renders straight away
          goAs({ memberId: res.memberId, name: res.view.session.members.find((m) => m.id === res.memberId)!.name });
        }}
      />
    );
  }

  const s = view.session;
  const isHost = s.hostMemberId === me.id;
  const myShare = view.split.shares.find((x) => x.memberId === me.id);
  const myCount = s.items.filter((i) => i.memberId === me.id).reduce((n, i) => n + i.quantity, 0);
  const totalCount = s.items.reduce((n, i) => n + i.quantity, 0);
  const host = s.members.find((m) => m.isHost)!;

  const onAdd = (menuItemId: string) => run("add", { action: "add", menuItemId });
  const onSetQty = (itemId: string, quantity: number) => run("qty", { action: "setQty", itemId, quantity });

  return (
    <div className="min-h-screen">
      <SquadHeader view={view} clockOffset={clockOffset} onShare={() => setShareOpen(true)} />

      {reconnecting && (
        <div
          role="status"
          className="animate-toast-in fixed left-1/2 top-20 z-40 flex w-[calc(100%-2rem)] max-w-md -translate-x-1/2 items-center gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900 shadow-lg"
        >
          <WifiOff className="h-4 w-4 shrink-0" />
          <span className="min-w-0 flex-1">Reconnecting… others&apos; changes may be a little behind.</span>
          <button onClick={refresh} className="shrink-0 rounded-lg px-2 py-1 font-bold underline underline-offset-2">
            Retry
          </button>
        </div>
      )}

      {resumedAs && (
        <div className="border-b border-emerald-100 bg-emerald-50">
          <div className="mx-auto flex max-w-6xl items-center gap-2 px-4 py-2 text-sm text-emerald-900">
            <span className="flex-1">
              👋 Welcome back, <b>{me.name}</b>. Your squad and cart are right where you left them.
            </span>
            <button
              className="font-bold underline underline-offset-2"
              onClick={() => {
                setResumedAs(null);
                setForceNew(true);
                setMeId(null);
                router.replace(`/s/${code}?new=1${demo ? "&demo=1" : ""}`);
              }}
            >
              Not {me.name}?
            </button>
            <button onClick={() => setResumedAs(null)} aria-label="Dismiss" className="p-1">
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>
      )}

      {s.status === "open" && (
        <div className="mx-auto max-w-6xl px-4 pb-28 lg:pb-10">
          <div className="mt-4 flex items-center gap-2 text-sm">
            <Avatar name={me.name} size={24} />
            <span className="text-muted">
              {isHost ? (
                <>You&apos;re hosting. Share the link, then add your own food.</>
              ) : (
                <>
                  Hi <b className="text-ink">{me.name}</b>, add your food to {host.name}&apos;s squad order.
                </>
              )}
            </span>
          </div>
          <div className="mt-3">
            <UnlockBanner view={view} />
          </div>

          {/* Mobile tabs */}
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-xl bg-black/5 p-1 lg:hidden">
            {(["menu", "cart"] as const).map((t) => (
              <button
                key={t}
                onClick={() => setTab(t)}
                className={cx("h-9 rounded-lg text-sm font-bold", tab === t ? "bg-white shadow-sm" : "text-muted")}
              >
                {t === "menu" ? "Menu" : `Squad cart (${totalCount})`}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_380px]">
            <div className={cx("min-w-0", tab !== "menu" && "hidden lg:block")}>
              {menu ? (
                <MenuPanel menu={menu} mine={mine} othersByItem={othersByItem} disabled={busy === "add"} onAdd={onAdd} onSetQty={onSetQty} />
              ) : (
                <Spinner label="Loading menu…" />
              )}
            </div>
            <aside className={cx("lg:sticky lg:top-24 lg:mt-4 lg:self-start", tab !== "cart" && "hidden lg:block", "mt-4")}>
              <SquadCart
                view={view}
                meId={me.id}
                freshIds={freshIds}
                onSetQty={onSetQty}
                onLock={isHost ? () => run("lock", { action: "lock" }) : undefined}
                locking={busy === "lock"}
                onRemoveMember={isHost ? (targetMemberId) => run("remove", { action: "removeMember", targetMemberId }) : undefined}
              />
            </aside>
          </div>

          {/* Mobile bottom bar */}
          {tab === "menu" && (
            <div className="fixed inset-x-0 bottom-0 z-30 p-3 pb-[calc(0.75rem+var(--host-badge,0px))] lg:hidden">
              <button
                onClick={() => setTab("cart")}
                className="flex h-14 w-full items-center justify-between rounded-2xl bg-brand-500 px-4 text-white shadow-lg shadow-brand-500/30"
              >
                <span className="min-w-0 text-left text-sm leading-tight">
                  <b>{myCount} item{myCount === 1 ? "" : "s"} from you</b>
                  <br />
                  <span className="text-white/80">
                    Squad: {totalCount} items · <Money p={view.split.bill.subtotal} />
                  </span>
                </span>
                <span className="flex items-center gap-1 text-sm font-extrabold">
                  {myShare && myShare.subtotal > 0 && <Money p={myShare.final} className="mr-1" />}
                  View cart <ChevronRight className="h-4 w-4" />
                </span>
              </button>
            </div>
          )}
        </div>
      )}

      {s.status === "locked" && <SplitReview view={view} meId={me.id} act={(b) => act(b)} />}
      {s.status === "ordered" && <OrderPanel view={view} meId={me.id} act={(b) => act(b)} />}

      {celebrate && view.order && (
        <BookingCelebration
          view={view}
          meId={me.id}
          menuItems={menu?.items ?? []}
          onDone={() => setCelebrate(false)}
        />
      )}

      {shareOpen && (
        <ShareSheet
          code={s.id}
          restaurantName={view.restaurant.name}
          hostName={host.name}
          onClose={() => {
            setShareOpen(false);
            if (params.get("share")) router.replace(`/s/${code}?m=${me.id}${demo ? "&demo=1" : ""}`);
          }}
        />
      )}

      {demo && isHost && s.status === "open" && (
        <Button
          variant="dark"
          size="sm"
          className="fixed bottom-24 right-4 z-40 shadow-lg lg:bottom-[calc(1.5rem+var(--host-badge,0px))]"
          loading={busy === "demo"}
          onClick={() => run("demo", { action: "demoRoommate" })}
        >
          <UserPlus className="h-4 w-4" /> Simulate roommate
        </Button>
      )}

      {/* Toasts */}
      <div className="pointer-events-none fixed inset-x-0 top-20 z-50 flex flex-col items-center gap-2 px-4">
        {toasts.map((t) => (
          <div key={t.id} className="animate-toast-in pointer-events-auto flex items-center gap-2 rounded-full bg-ink py-1.5 pl-1.5 pr-3 text-sm font-semibold text-white shadow-lg">
            {t.who ? <Avatar name={t.who} size={24} /> : <span className="w-1" />}
            {t.text}
            <button onClick={() => setToasts((x) => x.filter((y) => y.id !== t.id))} aria-label="Dismiss">
              <X className="h-3.5 w-3.5 text-white/60" />
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
