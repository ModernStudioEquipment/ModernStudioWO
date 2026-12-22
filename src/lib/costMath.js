// What a product costs and what it makes, worked out one way everywhere (the
// margins screen, its list, its export). Pure: no database, no React.
//
// The model, in the order money moves:
//
//   list price                    what it's sold for
//   - discount                    % off, or $ off, on this product
//   = net price                   what the customer actually pays
//   - selling fees                card / platform fees, % of the net price
//   = net revenue                 what the shop keeps from the sale
//
//   materials (+ waste)           each material line, plus the waste allowance
//   labor                         each labor line (hours x rate)
//   other                         anything else with a unit price
//   = direct cost
//   + overhead                    shop overhead, % of the direct cost
//   = total cost
//
//   profit  = net revenue - total cost
//   margin  = profit / net price  (gross margin: a share of what's paid)
//   markup  = profit / total cost (the other way shops quote it)
//
// Settings are shop-wide: overheadPct, feePct, targetMargin (all percents).
// A product carries: sellPrice, discount, discountKind ("pct" | "amt"), wastePct.

const n = (v) => (v === "" || v == null || !Number.isFinite(Number(v)) ? 0 : Number(v));
const pct = (v) => n(v) / 100;

export const DEFAULT_SETTINGS = { overheadPct: 0, feePct: 0, targetMargin: 25 };
export const cleanSettings = (s) => ({
  overheadPct: Math.max(0, Math.min(500, n(s?.overheadPct))),
  feePct: Math.max(0, Math.min(50, n(s?.feePct))),
  targetMargin: s?.targetMargin == null || s.targetMargin === "" ? DEFAULT_SETTINGS.targetMargin : Math.max(0, Math.min(95, n(s.targetMargin))),
});

// The discount on a list price, in dollars. A discount can't take the price below nothing.
export function discountOff(list, discount, kind = "pct") {
  if (list == null) return 0;
  const d = kind === "amt" ? n(discount) : list * pct(discount);
  return Math.max(0, Math.min(list, d));
}

// lines: [{ cost, input: { kind } }] priced at the input's current price (useCosting.linesFor)
export function priceProduct(product = {}, lines = [], settings = DEFAULT_SETTINGS) {
  const s = cleanSettings(settings);
  const sum = (kind) => lines.filter((l) => (l.input?.kind || "other") === kind).reduce((t, l) => t + n(l.cost), 0);
  const materialsBase = sum("material");
  const waste = materialsBase * pct(product.wastePct);
  const materials = materialsBase + waste;
  const labor = sum("labor");
  const other = sum("other");
  const direct = materials + labor + other;
  const overhead = direct * pct(s.overheadPct);
  const cost = direct + overhead;

  const list = product.sellPrice == null || product.sellPrice === "" ? null : n(product.sellPrice);
  const kind = product.discountKind === "amt" ? "amt" : "pct";
  const discount = list == null ? 0 : discountOff(list, product.discount, kind);
  const net = list == null ? null : list - discount;
  const fees = net == null ? 0 : net * pct(s.feePct);
  const revenue = net == null ? null : net - fees;
  const profit = revenue == null ? null : revenue - cost;
  const margin = net == null || net <= 0 ? null : (profit / net) * 100;
  const markup = profit == null || cost <= 0 ? null : (profit / cost) * 100;
  // Margin at the list price, before the discount: what the discount costs, in points.
  const listMargin = list == null || list <= 0 ? null : (((list * (1 - pct(s.feePct))) - cost) / list) * 100;

  return {
    materialsBase, waste, materials, labor, other, direct, overhead, cost,
    list, discount, discountKind: kind, discountPct: list ? (discount / list) * 100 : 0,
    net, fees, revenue, profit, margin, markup, listMargin,
    // what to charge, and how far it can be discounted
    priceForTarget: listPriceFor(cost, s.targetMargin, s.feePct, product.discount, kind),
    breakEven: listPriceFor(cost, 0, s.feePct, product.discount, kind),
    maxDiscountPct: maxDiscountFor(list, cost, s.targetMargin, s.feePct),
    belowTarget: margin != null && margin < s.targetMargin,
    target: s.targetMargin,
  };
}

// The list price that lands on a margin of `target` after this product's
// discount and the selling fees. null when no price can (fees + target >= 100%).
//   net price N: (N(1 - f) - cost) / N = t  =>  N = cost / (1 - f - t)
//   % off:  list = N / (1 - d)        $ off:  list = N + d
export function listPriceFor(cost, target, feePct, discount = 0, kind = "pct") {
  const keep = 1 - pct(feePct) - pct(target);
  if (keep <= 0) return null;
  const net = n(cost) / keep;
  if (kind === "amt") return net + Math.max(0, n(discount));
  const d = Math.min(0.99, Math.max(0, pct(discount)));
  return net / (1 - d);
}
// The most a list price can be discounted (in %) and still make `target`.
export function maxDiscountFor(list, cost, target, feePct) {
  if (list == null || list <= 0) return null;
  const keep = 1 - pct(feePct) - pct(target);
  if (keep <= 0) return 0;
  const net = n(cost) / keep;
  return Math.max(0, Math.min(100, (1 - net / list) * 100));
}

// ---- across many products ------------------------------------------------------
// The typical margin (median), and one weighted by how many units each product
// has sold, so a product sold once doesn't count as much as one sold 500 times.
export function summarize(rows) {
  const priced = rows.filter((r) => r.calc?.margin != null);
  const ms = priced.map((r) => r.calc.margin).sort((a, b) => a - b);
  const median = !ms.length ? null : ms.length % 2 ? ms[(ms.length - 1) / 2] : (ms[ms.length / 2 - 1] + ms[ms.length / 2]) / 2;
  let rev = 0, prof = 0;
  for (const r of priced) {
    const u = Math.max(0, n(r.units));
    if (!u) continue;
    rev += u * r.calc.net;
    prof += u * r.calc.profit;
  }
  return {
    priced: priced.length,
    median,
    weighted: rev > 0 ? (prof / rev) * 100 : null,
    below: priced.filter((r) => r.calc.belowTarget).length,
    losing: priced.filter((r) => r.calc.profit < 0).length,
    noPrice: rows.filter((r) => r.calc && r.calc.list == null).length,
  };
}

// ---- export ---------------------------------------------------------------------
const cell = (v) => {
  const s = v == null ? "" : typeof v === "number" ? (Number.isInteger(v) ? String(v) : v.toFixed(2)) : String(v);
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function marginsCsv(rows) {
  const head = ["Product", "Department", "Units ordered", "List price", "Discount", "Net price", "Fees", "Materials", "Labor", "Other", "Overhead", "Total cost", "Profit", "Margin %", "Markup %", "Price for target"];
  const out = [head.join(",")];
  for (const r of rows) {
    const c = r.calc;
    out.push([
      r.name, r.dept, r.units || 0,
      c?.list, c ? (c.discount ? (c.discountKind === "amt" ? `$${c.discount.toFixed(2)}` : `${c.discountPct.toFixed(1)}%`) : "") : "",
      c?.net, c?.fees, c?.materials, c?.labor, c?.other, c?.overhead, c?.cost, c?.profit,
      c?.margin == null ? "" : Number(c.margin.toFixed(1)), c?.markup == null ? "" : Number(c.markup.toFixed(1)),
      c?.priceForTarget,
    ].map(cell).join(","));
  }
  return out.join("\n");
}
