import { describe, expect, it } from "vitest";
import { isValidUpiId, normalizeUpiId, upiAmount, upiPayUri } from "./upi";

describe("upi", () => {
  it("validates UPI IDs", () => {
    for (const ok of ["aakash.k@okaxis", "9876543210@ybl", " Priya_S@paytm ", "a-b@upi"]) expect(isValidUpiId(ok)).toBe(true);
    for (const bad of ["", "aakash", "@okaxis", "aakash@", "aa kash@ok axis", "x@1bank", "a@b"]) expect(isValidUpiId(bad)).toBe(false);
    expect(normalizeUpiId(" Priya_S@Paytm ")).toBe("priya_s@paytm");
  });
  it("formats amounts in rupees", () => {
    expect(upiAmount(15900)).toBe("159.00");
    expect(upiAmount(20747)).toBe("207.47");
    expect(upiAmount(5)).toBe("0.05");
  });
  it("builds a UPI intent link", () => {
    const uri = upiPayUri({ upiId: "Aakash@OkAxis", payeeName: "Aakash K", amount: 24321, note: "SquadOrder K7QX2M" });
    expect(uri).toBe("upi://pay?pa=aakash@okaxis&pn=Aakash%20K&am=243.21&cu=INR&tn=SquadOrder%20K7QX2M");
  });
});
