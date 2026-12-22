// @vitest-environment node
import { describe, it, expect } from "vitest";
import { priceProduct, listPriceFor, maxDiscountFor, summarize, marginsCsv, discountOff, cleanSettings } from "../lib/costMath.js";

// A product that costs $40 of material and $20 of labor, sold at $100.
const lines = [{ cost: 40, input: { kind: "material" } }, { cost: 20, input: { kind: "labor" } }];
const none = { overheadPct: 0, feePct: 0, targetMargin: 25 };

describe("one product's margin", () => {
  it("with nothing else, is profit over the selling price", () => {
    const r = priceProduct({ sellPrice: 100 }, lines, none);
    expect(r).toMatchObject({ cost: 60, net: 100, profit: 40, margin: 40 });
    expect(r.markup).toBeCloseTo(66.67, 2);
  });
  it("a 10% discount comes off the price the customer pays, and the margin with it", () => {
    const r = priceProduct({ sellPrice: 100, discount: 10, discountKind: "pct" }, lines, none);
    expect(r).toMatchObject({ discount: 10, net: 90, profit: 30 });
    expect(r.margin).toBeCloseTo(33.33, 2);          // 30 / 90
    expect(r.listMargin).toBe(40);                     // what it was before the discount
  });
  it("a dollar discount works the same, and can't take the price below nothing", () => {
    expect(priceProduct({ sellPrice: 100, discount: 15, discountKind: "amt" }, lines, none)).toMatchObject({ net: 85, profit: 25 });
    expect(discountOff(100, 250, "amt")).toBe(100);
    expect(priceProduct({ sellPrice: 100, discount: 100, discountKind: "pct" }, lines, none).margin).toBeNull();   // nothing paid: no margin to speak of
  });
  it("waste is added to materials only; overhead to the direct cost; fees come off what's paid", () => {
    const r = priceProduct({ sellPrice: 100, wastePct: 10 }, lines, { overheadPct: 20, feePct: 3, targetMargin: 25 });
    expect(r.waste).toBe(4);                 // 10% of the $40 of material, not of the labor
    expect(r.direct).toBe(64);
    expect(r.overhead).toBeCloseTo(12.8, 6); // 20% of 64
    expect(r.cost).toBeCloseTo(76.8, 6);
    expect(r.fees).toBeCloseTo(3, 6);
    expect(r.profit).toBeCloseTo(100 - 3 - 76.8, 6);
    expect(r.margin).toBeCloseTo(20.2, 6);
    expect(r.belowTarget).toBe(true);
  });
  it("no sell price: the cost is known, the margin isn't", () => {
    expect(priceProduct({}, lines, none)).toMatchObject({ cost: 60, list: null, net: null, profit: null, margin: null });
  });
});

describe("what to charge", () => {
  it("the list price that lands exactly on the target, after the discount and fees", () => {
    const cost = 76.8, fee = 3, target = 25;
    for (const [d, kind] of [[0, "pct"], [10, "pct"], [15, "amt"]]) {
      const list = listPriceFor(cost, target, fee, d, kind);
      const r = priceProduct({ sellPrice: list, discount: d, discountKind: kind }, [{ cost: 64, input: { kind: "material" } }], { overheadPct: 20, feePct: fee, targetMargin: target });
      expect(r.margin).toBeCloseTo(target, 6);
    }
    expect(listPriceFor(60, 0, 0)).toBe(60);         // break even
    expect(listPriceFor(60, 98, 5)).toBeNull();      // fees + target past 100%: no price does it
  });
  it("the most discount that still makes the target", () => {
    const max = maxDiscountFor(100, 60, 25, 0);       // net needed 80, so 20% off
    expect(max).toBeCloseTo(20, 6);
    expect(priceProduct({ sellPrice: 100, discount: max }, lines, none).margin).toBeCloseTo(25, 6);
    expect(maxDiscountFor(70, 60, 25, 0)).toBe(0);   // already under target
  });
  it("settings stay in sensible bounds", () => {
    expect(cleanSettings({ overheadPct: -5, feePct: 80, targetMargin: "" })).toEqual({ overheadPct: 0, feePct: 50, targetMargin: 25 });
  });
});

describe("across the catalogue", () => {
  const row = (name, sell, cost, units) => ({ name, dept: "Shop", units, calc: priceProduct({ sellPrice: sell }, [{ cost, input: { kind: "material" } }], none) });
  it("the typical margin is the middle one, and the sales-weighted one counts what sells", () => {
    // margins 50%, 10%, 40%; the 10% one sells 98 of the 100 units
    const rows = [row("A", 100, 50, 1), row("B", 100, 90, 98), row("C", 100, 60, 1), { name: "D", calc: null }];
    const s = summarize(rows);
    expect(s.median).toBe(40);
    expect(s.weighted).toBeCloseTo((1 * 50 + 98 * 10 + 1 * 40) / 100, 6);   // 10.7%: what the shop really makes
    expect(s.below).toBe(1);
    expect(s.priced).toBe(3);
  });
  it("exports every product as a spreadsheet, quoting names with commas", () => {
    const csv = marginsCsv([row("Bracket, large", 100, 60, 3), { name: "Not costed", dept: "Sewing", units: 0, calc: null }]);
    const [head, a, b] = csv.split("\n");
    expect(head.split(",")[0]).toBe("Product");
    expect(a).toBe('"Bracket, large",Shop,3,100,,100,0,60,0,0,0,60,40,40,66.70,80');
    expect(b).toBe("Not costed,Sewing,0,,,,,,,,,,,,,");
  });
});
