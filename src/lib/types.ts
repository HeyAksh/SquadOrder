/**
 * SquadOrder domain model.
 *
 * MONEY CONVENTION: every amount in the app is an integer number of PAISE
 * (₹1 = 100 paise). This keeps bill splitting exact: shares always sum to the
 * grand total with no floating-point drift. Convert to rupees only for display
 * (see lib/money.ts).
 */

export type Paise = number;

// ---------------------------------------------------------------------------
// Restaurant-side data (only ever produced by foodMcpAdapter)
// ---------------------------------------------------------------------------

export type CouponType = "flat" | "percent";

export interface Coupon {
  code: string;
  description: string;
  type: CouponType;
  /** flat: paise off. percent: whole-number percent (e.g. 20 = 20%). */
  value: number;
  /** Cap for percent coupons, in paise. */
  maxDiscount?: Paise;
  /** Minimum food subtotal to qualify, in paise. */
  minOrder: Paise;
}

/** Per-order charges a restaurant/platform applies. Charged once per ORDER. */
export interface FeeStructure {
  deliveryFee: Paise;
  platformFee: Paise;
  /** Orders with a food subtotal below this pay smallCartFee. */
  smallCartThreshold: Paise;
  smallCartFee: Paise;
  /** GST on food, in percent (restaurant food in India is typically 5%). */
  gstPercent: number;
}

export interface Restaurant {
  id: string;
  name: string;
  cuisines: string[];
  category: "fast-food" | "thali" | "chinese" | "bakery-cafe" | "biryani" | "late-night" | "other";
  /** "mock" = the bundled demo campus; "swiggy" = live data from the Swiggy Food MCP. */
  source?: "mock" | "swiggy";
  /** Swiggy photo, when there is one. */
  imageUrl?: string;
  /** Fees aren't in Swiggy's menu data, so live restaurants use an estimate. */
  feesEstimated?: boolean;
  rating: number;
  ratingCount: string;
  deliveryTimeMins: number;
  distanceKm: number;
  costForTwo: Paise;
  area: string;
  /** Visual identity for the UI (no external images — demo must work offline). */
  emoji: string;
  accentColor: string;
  fees: FeeStructure;
  offers: Coupon[];
}

export interface MenuItem {
  id: string;
  restaurantId: string;
  name: string;
  description: string;
  price: Paise;
  isVeg: boolean;
  category: string;
  bestseller?: boolean;
  /** Stand-in for a dish photo (keeps the demo offline-safe). */
  emoji: string;
  /** Swiggy dish photo, for live restaurants. */
  imageUrl?: string;
}

export interface Menu {
  restaurant: Restaurant;
  categories: string[];
  items: MenuItem[];
}

// ---------------------------------------------------------------------------
// Squad session (owned by our app, lives in lib/store.ts)
// ---------------------------------------------------------------------------

export type SplitMethod = "equal" | "proportional" | "custom";

/**
 * open    -> members can add/remove items
 * locked  -> window closed (timer or host); bill is final-ish, host reviews split
 * ordered -> one consolidated order placed via the adapter
 */
export type SessionStatus = "open" | "locked" | "ordered";

export interface Member {
  id: string;
  name: string;
  isHost: boolean;
  joinedAt: number;
}

export interface CartItem {
  id: string;
  memberId: string;
  menuItemId: string;
  /** Snapshot of name/price at time of adding, so the cart is self-contained. */
  name: string;
  unitPrice: Paise;
  isVeg: boolean;
  quantity: number;
  addedAt: number;
}

export interface RestaurantPayment {
  method: "UPI_DEMO";
  ref: string;
  amount: Paise;
  paidAt: number;
}

export interface Session {
  id: string; // short, link-friendly code e.g. "K7QX2M"
  restaurantId: string;
  hostMemberId: string;
  deliveryAddress: string;
  createdAt: number;
  windowMinutes: number;
  closesAt: number;
  status: SessionStatus;
  splitMethod: SplitMethod;
  /** Custom split: memberId -> final amount the host has pinned for that person. */
  customOverrides: Record<string, Paise>;
  couponCode: string | null;
  members: Member[];
  items: CartItem[];
  /** memberId -> host has confirmed they were paid back. */
  paid: Record<string, boolean>;
  /** Host's UPI ID; members get a QR to pay their share to it. */
  hostUpiId: string | null;
  /** memberId -> when they tapped "I've paid" (awaiting host confirmation). */
  paymentClaims: Record<string, number>;
  /** The host's payment to the restaurant (simulated: restaurants are mock). */
  restaurantPayment: RestaurantPayment | null;
  orderId: string | null;
  orderedAt: number | null;
  /** After this the session is deleted (see retention rules in lib/store.ts). */
  expiresAt: number;
}

// ---------------------------------------------------------------------------
// Order (produced by foodMcpAdapter.place_order / track_order)
// ---------------------------------------------------------------------------

export type OrderStatus =
  | "PLACED"
  | "CONFIRMED"
  | "PREPARING"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED";

export interface OrderLine {
  menuItemId: string;
  name: string;
  quantity: number;
  unitPrice: Paise;
}

export interface Order {
  orderId: string;
  restaurantId: string;
  restaurantName: string;
  lines: OrderLine[];
  deliveryAddress: string;
  couponCode: string | null;
  billTotal: Paise;
  placedAt: number;
  status: OrderStatus;
  statusHistory: { status: OrderStatus; at: number }[];
  etaMinutes: number;
  deliveryPartner?: { name: string; phone: string };
}

// ---------------------------------------------------------------------------
// Bill split output (produced by lib/split.ts — pure function)
// ---------------------------------------------------------------------------

/** What a single order costs, before it is divided between people. */
export interface Bill {
  subtotal: Paise;
  discount: Paise; // positive number, subtracted
  couponApplied: Coupon | null;
  deliveryFee: Paise;
  platformFee: Paise;
  smallCartFee: Paise;
  taxes: Paise;
  total: Paise;
}

export interface MemberShare {
  memberId: string;
  name: string;
  itemCount: number;
  subtotal: Paise;
  /** This person's slice of each shared component (sums across members = bill component). */
  deliveryFee: Paise;
  platformFee: Paise;
  smallCartFee: Paise;
  taxes: Paise;
  discount: Paise; // positive, subtracted
  /** Custom split only: final - (subtotal + shares) for this person. 0 otherwise. */
  customAdjustment: Paise;
  isOverridden: boolean;
  final: Paise;
  /** What this person would have paid ordering the same items alone. */
  soloCost: Paise;
  saved: Paise; // soloCost - final (can be negative under some splits)
}

export interface SplitResult {
  method: SplitMethod;
  bill: Bill;
  shares: MemberShare[];
  /** Members who have at least one item; only they share charges. */
  participantCount: number;
  savings: {
    /** The headline number: (N separate delivery fees) - (one delivery fee). */
    deliveryFees: Paise;
    platformFees: Paise;
    smallCartFees: Paise;
    /** Better coupon unlocked by the bigger combined cart (can be 0). */
    couponGain: Paise;
    /** GST difference that follows from the coupon difference. */
    taxDifference: Paise;
    /** sum(soloCost) - bill.total. Equals the sum of the parts above. */
    total: Paise;
  };
  errors: string[];
  warnings: string[];
}
