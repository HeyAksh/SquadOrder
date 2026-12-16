/**
 * Prints a worked example of all three split methods so the maths can be
 * sanity-checked by hand. Run: npm run split:demo
 */
import { createSession, joinSession, addItem, setSplitMethod, setCustomOverride, getSessionView } from "../src/lib/store";
import { formatINR as f } from "../src/lib/money";

async function main() {
  const { sessionId, memberId: aakash } = await createSession({
    hostName: "Aakash", restaurantId: "rst_burger_baba", windowMinutes: 20,
    splitMethod: "equal", deliveryAddress: "Block C, 2nd floor",
  });
  const priya = (await joinSession(sessionId, "Priya")).memberId;
  const rohan = (await joinSession(sessionId, "Rohan")).memberId;
  const sneha = (await joinSession(sessionId, "Sneha")).memberId;
  await joinSession(sessionId, "Kabir"); // joins, orders nothing

  for (const [who, ids] of [
    [aakash, ["bb-03", "bb-08"]], [priya, ["bb-02", "bb-10"]],
    [rohan, ["bb-01", "bb-11"]], [sneha, ["bb-05"]],
  ] as const) for (const i of ids) await addItem(sessionId, who, i);

  const show = async (label: string) => {
    const { split, restaurant } = await getSessionView(sessionId);
    const b = split.bill;
    console.log(`\n=== ${label} — ${restaurant.name} ===`);
    console.log(
      `Bill: food ${f(b.subtotal)} − ${b.couponApplied?.code ?? "no coupon"} ${f(b.discount)} + delivery ${f(b.deliveryFee)}` +
      ` + platform ${f(b.platformFee)} + small-cart ${f(b.smallCartFee)} + GST ${f(b.taxes)} = ${f(b.total)}`,
    );
    console.table(split.shares.map((s) => ({
      name: s.name, food: f(s.subtotal), delivery: f(s.deliveryFee), platform: f(s.platformFee),
      GST: f(s.taxes), discount: f(-s.discount), adjust: f(s.customAdjustment),
      PAYS: f(s.final) + (s.isOverridden ? " 📌" : ""), alone: f(s.soloCost), saved: f(s.saved),
    })));
    const sv = split.savings;
    console.log(
      `Squad saved ${f(sv.total)} vs ordering separately  ` +
      `(delivery ${f(sv.deliveryFees)}, platform ${f(sv.platformFees)}, small-cart ${f(sv.smallCartFees)},` +
      ` coupon ${f(sv.couponGain)}, GST ${f(sv.taxDifference)})`,
    );
    if (split.errors.length) console.log("ERRORS:", split.errors);
    if (split.warnings.length) console.log("Warnings:", split.warnings);
  };

  await show("EQUAL");
  await setSplitMethod(sessionId, aakash, "proportional");
  await show("PROPORTIONAL");
  await setSplitMethod(sessionId, aakash, "custom");
  await setCustomOverride(sessionId, aakash, rohan, 10000);
  await show("CUSTOM (Rohan pinned at ₹100)");
}
main();
