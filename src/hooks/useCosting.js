import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { db } from "../lib/db.js";
import { priceProduct, cleanSettings, DEFAULT_SETTINGS } from "../lib/costMath.js";

// Until migration 0070 is run, discounts, waste and the shop settings are kept
// on this computer (and the screen says so), keyed by product id.
const LOCAL = "mse_costing_local_v1";
const readLocal = () => { try { return JSON.parse(localStorage.getItem(LOCAL) || "{}"); } catch { return {}; } };
const writeLocal = (v) => { try { localStorage.setItem(LOCAL, JSON.stringify(v)); } catch { /* private window */ } };

// Costing / margins. Holds the input library (raw materials, labor rates), the
// costed products, and their recipe lines.
//
// The important bit: a recipe line stores only a QUANTITY. Cost is derived from
// the input's current unit price every time it's read — so changing the price of
// a raw material immediately re-prices every product that uses it, with nothing
// cached to go stale.
export function useCosting(enabled) {
  const [data, setData] = useState({ inputs: [], products: [], lines: [], settings: null, pricingReady: true });
  const [local, setLocal] = useState(readLocal);   // { settings, products: { id: { discount, discountKind, wastePct } } }
  const [catalog, setCatalog] = useState([]); // every product ever ordered
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const debounceRef = useRef(null);

  const refetch = useCallback(async () => {
    try {
      const [costing, cat] = await Promise.all([
        db.getCosting?.(),
        db.getProductCatalog?.(),
      ]);
      setData({ inputs: [], products: [], lines: [], settings: null, pricingReady: true, ...(costing || {}) });
      setCatalog(cat || []);
      setError(null);
    } catch (e) {
      setError(e.message || String(e));
    }
  }, []);

  useEffect(() => {
    if (!enabled) return;
    let active = true;
    (async () => {
      setLoading(true);
      await refetch();
      if (active) setLoading(false);
    })();
    const schedule = () => {
      clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => refetch(), 150);
    };
    const unsub = db.subscribe(schedule);
    return () => {
      active = false;
      clearTimeout(debounceRef.current);
      unsub?.();
    };
  }, [enabled, refetch]);

  const inputsById = useMemo(() => {
    const m = new Map();
    data.inputs.forEach((i) => m.set(i.id, i));
    return m;
  }, [data.inputs]);

  // Recipe lines for a product, each priced from its input's CURRENT price.
  const linesFor = useCallback(
    (productId) =>
      data.lines
        .filter((l) => l.productId === productId)
        .map((l) => {
          const input = inputsById.get(l.inputId) || null;
          return { ...l, input, cost: (Number(l.qty) || 0) * (input?.unitPrice || 0) };
        })
        .sort((a, b) => (a.position || 0) - (b.position || 0)),
    [data.lines, inputsById]
  );

  // The shop-wide settings every product is priced with.
  const settings = useMemo(
    () => cleanSettings(data.pricingReady ? data.settings || DEFAULT_SETTINGS : local.settings || DEFAULT_SETTINGS),
    [data.pricingReady, data.settings, local.settings]
  );
  // A product with its discount and waste (from the database, or kept locally before 0070).
  const withPricing = useCallback(
    (product) => (data.pricingReady ? product : { ...product, ...(local.products?.[product.id] || {}) }),
    [data.pricingReady, local.products]
  );

  // Everything about one product's cost and margin: see lib/costMath.js.
  const costOf = useCallback(
    (product) => {
      const p = withPricing(product);
      const lines = linesFor(product.id);
      const r = priceProduct(p, lines, settings);
      return { ...r, lines, sell: r.list, product: p };
    },
    [linesFor, settings, withPricing]
  );

  const keepLocal = (fn) => setLocal((cur) => { const next = fn(cur); writeLocal(next); return next; });
  async function setPricing(id, pricing) {
    if (data.pricingReady) {
      try { await db.setProductPricing(id, pricing); await refetch(); return true; }
      catch (e) { if (!e?.needsMigration) throw e; setData((d) => ({ ...d, pricingReady: false })); }
    }
    keepLocal((cur) => ({ ...cur, products: { ...(cur.products || {}), [id]: { ...(cur.products?.[id] || {}), ...pricing } } }));
    return false;
  }
  async function saveSettings(next) {
    const clean = cleanSettings(next);
    if (data.pricingReady) {
      try { await db.saveCostingSettings(clean); await refetch(); return true; }
      catch (e) { if (!e?.needsMigration) throw e; setData((d) => ({ ...d, pricingReady: false })); }
    }
    keepLocal((cur) => ({ ...cur, settings: clean }));
    return false;
  }

  // How many costed products use a given input — shown when editing its price so
  // you can see the blast radius before changing it.
  const usageOf = useCallback(
    (inputId) => new Set(data.lines.filter((l) => l.inputId === inputId).map((l) => l.productId)).size,
    [data.lines]
  );

  const act = (fn) => async (...args) => {
    const out = await fn(...args);
    await refetch();
    return out;
  };

  return {
    ...data,
    catalog,
    loading,
    error,
    refetch,
    inputsById,
    linesFor,
    costOf,
    usageOf,
    settings,
    pricingReady: data.pricingReady,
    setPricing,
    saveSettings,
    saveInput: act((p) => db.saveCostInput({ ...p, unitPrice: Math.max(0, Number(p.unitPrice) || 0) })),
    deleteInput: act((id) => db.deleteCostInput(id)),
    ensureProduct: act((name) => db.ensureProductCost(name)),
    // (a price, a quantity or a material's price is never below nothing)
    setSellPrice: act((id, v) => db.setProductSellPrice(id, v === "" || v == null ? null : Math.max(0, Number(v)))),
    saveLine: act((l) => db.saveCostLine({ ...l, qty: Math.max(0, Number(l.qty) || 0) })),
    deleteLine: act((id) => db.deleteCostLine(id)),
  };
}
