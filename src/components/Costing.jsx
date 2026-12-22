import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Plus, Trash2, Search, Package, Wrench, DollarSign, Check, Download, Settings2, AlertTriangle, ChevronRight, X } from "lucide-react";
import { C, stamp } from "../theme.js";
import { Btn, DeptIcon } from "./ui.jsx";
import { summarize, marginsCsv } from "../lib/costMath.js";
import { recall, remember } from "../floor/remember.js";

// Costing & margins: what each product costs to make, and what it makes.
//
// Three pages, and that's all: Products (a short summary, then every product),
// Materials & labor (the prices everything is built from), and Settings (the
// shop's target margin, overhead and card fees). A product opens to one page
// with its price, discount and waste at the top, where the money goes below,
// and what it takes to make. All the arithmetic is in lib/costMath.js.
//
// Where you are (page, product, department, sort) is kept for this browser tab,
// so a refresh puts you back on the same product.

const usd = (n) =>
  n == null || isNaN(n) ? "Not set" : `${n < 0 ? "-" : ""}$${Math.abs(Number(n)).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const pctText = (m, dp = 1) => (m == null || isNaN(m) ? "None" : `${m.toFixed(dp)}%`);
// Shopify names can carry markdown stars ("**Light-Weight** Black ..."): shown without them.
const cleanName = (s) => String(s || "").replace(/\*\*/g, "").replace(/\s+/g, " ").trim();
const clamp0 = (v) => (v === "" || v == null ? "" : Math.max(0, Number(v)));

const KINDS = [
  { key: "material", label: "Material", Icon: Package },
  { key: "labor", label: "Labor", Icon: Wrench },
  { key: "other", label: "Other", Icon: DollarSign },
];
// Departments double as the sections: a product belongs to whoever makes it.
const SECTIONS = [
  { dept: "Shop", label: "Metal" },
  { dept: "Sewing", label: "Sewing" },
  { dept: "CNC", label: "CNC" },
  { dept: "Saw", label: "Saw" },
];
const SORTS = [
  { value: "margin_asc", label: "Lowest margin first" },
  { value: "margin_desc", label: "Highest margin first" },
  { value: "units_desc", label: "Best sellers first" },
  { value: "name", label: "Name, A to Z" },
];
const PAGES = [["products", "Products"], ["inputs", "Materials & labor"], ["settings", "Settings"]];

// Red loses money, amber is under the shop's target, green makes it.
const tone = (m, target) => (m == null ? "none" : m < 0 ? "bad" : m < target ? "warn" : "good");
const TONE = {
  bad: { c: C.rush, bg: C.rushBg },
  warn: { c: C.high, bg: C.highBg },
  good: { c: C.green, bg: C.greenBg },
  none: { c: C.gray, bg: C.grayBg },
};
function MarginPill({ m, target, big = false }) {
  const t = TONE[tone(m, target)];
  return (
    <span style={{ display: "inline-block", minWidth: big ? 0 : 58, textAlign: "center", padding: big ? "6px 14px" : "3px 9px", borderRadius: 999, background: t.bg, color: t.c, fontFamily: "ui-monospace,monospace", fontWeight: 800, fontSize: big ? 26 : 13 }}>
      {m == null ? (big ? "No price" : "None") : `${m.toFixed(big ? 1 : 0)}%`}
    </span>
  );
}

export default function Costing({ costing, productNames = [], onClose }) {
  const target = costing.settings?.targetMargin ?? 25;
  const [page, setPageRaw] = useState(() => recall("mse_cost_page", PAGES.map((p) => p[0]), "products"));
  const [selected, setSelectedRaw] = useState(() => recall("mse_cost_product") || null);
  const [section, setSectionRaw] = useState(() => recall("mse_cost_section", SECTIONS.map((s) => s.dept)) || null);
  const [sort, setSortRaw] = useState(() => recall("mse_cost_sort", SORTS.map((s) => s.value), "margin_asc"));
  const [onlyUnder, setOnlyUnder] = useState(false);
  const [q, setQ] = useState("");
  const setPage = (v) => { remember("mse_cost_page", v); setPageRaw(v); };
  const setSelected = (v) => { remember("mse_cost_product", v || ""); setSelectedRaw(v || null); };
  const setSection = (v) => { remember("mse_cost_section", v || ""); setSectionRaw(v || null); };
  const setSort = (v) => { remember("mse_cost_sort", v); setSortRaw(v); };

  // Every product, with its department, units ordered and (if costed) its numbers.
  const rows = useMemo(() => {
    const byName = new Map();
    productNames.forEach((p) => byName.set(p.name, { name: p.name, dept: p.dept || "Shop", units: p.units || 0, costed: null }));
    costing.products.forEach((p) => {
      const prev = byName.get(p.name);
      byName.set(p.name, { name: p.name, dept: prev?.dept || "Shop", units: prev?.units || 0, costed: p });
    });
    return [...byName.values()].map((r) => ({ ...r, calc: r.costed ? costing.costOf(r.costed) : null }));
  }, [productNames, costing]);
  const selectedRow = selected ? rows.find((r) => r.name === selected) || null : null;

  // Escape steps back: from a product to the list, from the list out.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "Escape" || document.querySelector("[data-cost-dialog]")) return;
      if (selected) setSelected(null); else onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 80, background: C.concrete, overflowY: "auto" }}>
      <div style={{ background: C.fill, color: "#fff", position: "sticky", top: 0, zIndex: 2 }}>
        <div className="flex items-center gap-2 px-4 py-2.5 flex-wrap" style={{ maxWidth: 1100, margin: "0 auto" }}>
          <button onClick={onClose} className="inline-flex items-center gap-1.5" style={{ background: "transparent", border: "none", color: "#fff", cursor: "pointer", fontWeight: 700, fontSize: 13, padding: "4px 6px 4px 0" }}>
            <ArrowLeft size={17} />Board
          </button>
          <span style={{ fontWeight: 800, fontSize: 15, marginRight: "auto" }}>Costing &amp; margins</span>
          <nav className="flex items-center gap-1" aria-label="Costing pages">
            {PAGES.map(([k, lbl]) => (
              <button key={k} onClick={() => { setPage(k); setSelected(null); }} aria-current={page === k && !selectedRow ? "page" : undefined}
                className="px-3 py-1.5 rounded-full" style={{ fontSize: 13, fontWeight: 700, border: "none", cursor: "pointer", background: page === k ? "rgba(255,255,255,0.18)" : "transparent", color: page === k ? "#fff" : "rgba(255,255,255,0.72)" }}>
                {k === "settings" ? <><Settings2 size={13} style={{ display: "inline", verticalAlign: -2, marginRight: 4 }} />{lbl}</>
                  : k === "inputs" ? <>Materials<span className="hidden sm:inline"> &amp; labor</span></> : lbl}
              </button>
            ))}
            <button onClick={() => exportCsv(rows)} title="Download every product's numbers as a spreadsheet" aria-label="Export to a spreadsheet"
              className="px-2.5 py-1.5 rounded-full" style={{ border: "none", cursor: "pointer", background: "transparent", color: "rgba(255,255,255,0.72)" }}>
              <Download size={15} />
            </button>
          </nav>
        </div>
      </div>

      <div className="px-4 py-4" style={{ maxWidth: 1100, margin: "0 auto" }}>
        {costing.error && <Note kind="bad">Couldn't load the costs: {costing.error}</Note>}
        {!costing.pricingReady && (
          <Note kind="warn">Discounts, waste and settings are kept on <b>this computer only</b> until the database update (0070) is run. Everything else is shared as usual.</Note>
        )}
        {costing.loading ? (
          <div style={{ padding: "40px 0", textAlign: "center", color: C.gray, fontSize: 14 }}>Loading costs…</div>
        ) : page === "settings" ? (
          <PricingSettings costing={costing} />
        ) : page === "inputs" ? (
          <InputLibrary costing={costing} />
        ) : selectedRow ? (
          <ProductPage key={selectedRow.name} row={selectedRow} costing={costing} target={target} onBack={() => setSelected(null)} />
        ) : (
          <ProductList rows={rows} target={target} q={q} setQ={setQ} sort={sort} setSort={setSort}
            section={section} setSection={setSection} onlyUnder={onlyUnder} setOnlyUnder={setOnlyUnder} onPick={setSelected} />
        )}
      </div>
    </div>
  );
}

function Note({ kind = "warn", children }) {
  const t = kind === "bad" ? TONE.bad : TONE.warn;
  return (
    <div className="mb-3 flex items-start gap-2" style={{ border: `1px solid ${t.c}`, background: t.bg, borderRadius: 8, padding: "8px 12px", fontSize: 13, color: C.inkSoft }}>
      <AlertTriangle size={15} color={t.c} style={{ flexShrink: 0, marginTop: 2 }} /><span>{children}</span>
    </div>
  );
}
const card = { background: C.surface, border: `1px solid ${C.line}`, borderRadius: 12 };
const label = { fontSize: 11, fontWeight: 800, letterSpacing: 0.5, textTransform: "uppercase", color: C.gray };

// ---- the list, with a short summary on top -----------------------------------
function ProductList({ rows, target, q, setQ, sort, setSort, section, setSection, onlyUnder, setOnlyUnder, onPick }) {
  const sum = useMemo(() => summarize(rows), [rows]);
  const costed = rows.filter((r) => r.calc).length;
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    let list = rows;
    if (section) list = list.filter((r) => r.dept === section);
    if (onlyUnder) list = list.filter((r) => r.calc?.margin != null && r.calc.margin < target);
    if (t) list = list.filter((r) => r.name.toLowerCase().includes(t));
    const m = (r) => (r.calc?.margin != null ? r.calc.margin : null);
    return [...list].sort((a, b) => {
      if (sort === "name") return a.name.localeCompare(b.name);
      if (sort === "units_desc") return (b.units || 0) - (a.units || 0) || a.name.localeCompare(b.name);
      const am = m(a), bm = m(b);
      // Products with no margin yet always sink: a blank isn't a good or a bad one.
      if (am == null && bm == null) return (b.calc ? 1 : 0) - (a.calc ? 1 : 0) || a.name.localeCompare(b.name);
      if (am == null) return 1;
      if (bm == null) return -1;
      return sort === "margin_asc" ? am - bm : bm - am;
    });
  }, [rows, q, sort, section, onlyUnder, target]);
  const CAP = 300;   // drawing ~1,800 rows at once is slow; the count always tells the truth

  return (
    <>
      <div className="grid gap-3 mb-4" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))" }}>
        <Stat label="Typical margin" value={<MarginPill m={sum.median} target={target} big />} sub={!sum.priced ? "Price a product to see it" : sum.weighted != null ? `Margin by sales: ${pctText(sum.weighted)}` : `The middle of ${sum.priced} priced product${sum.priced === 1 ? "" : "s"}`} />
        <button onClick={() => setOnlyUnder(!onlyUnder)} className="text-left" style={{ ...card, padding: "14px 16px", cursor: "pointer", outline: onlyUnder ? `2px solid ${C.high}` : "none", color: C.ink }} aria-pressed={onlyUnder}>
          <div style={label}>Under your {target}% target</div>
          <div style={{ fontFamily: "ui-monospace,monospace", fontSize: 30, fontWeight: 800, color: sum.losing ? C.rush : sum.below ? C.high : C.green, lineHeight: 1.2 }}>{sum.below}</div>
          <div style={{ fontSize: 12.5, color: C.gray }}>{sum.losing ? `${sum.losing} losing money · ` : ""}{onlyUnder ? "showing only these" : "tap to show only these"}</div>
        </button>
        <Stat label="Costed" value={<span style={{ fontFamily: "ui-monospace,monospace", fontSize: 30, fontWeight: 800 }}>{costed}<span style={{ fontSize: 15, color: C.gray }}> of {rows.length}</span></span>}
          sub={sum.noPrice ? `${sum.noPrice} costed but need a price` : "products"} />
      </div>

      <div className="flex items-center gap-2 mb-2 flex-wrap">
        <div className="flex items-center gap-2 px-3" style={{ ...card, borderRadius: 999, flex: "1 1 240px" }}>
          <Search size={15} color={C.gray} />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search products" aria-label="Search products" className="flex-1 py-2 outline-none" style={{ background: "transparent", border: "none", fontSize: 14, color: C.ink }} />
          {q && <button onClick={() => setQ("")} aria-label="Clear the search" style={{ background: "none", border: "none", cursor: "pointer", color: C.gray, display: "inline-flex" }}><X size={14} /></button>}
        </div>
        <select value={sort} onChange={(e) => setSort(e.target.value)} aria-label="Sort products" className="px-3 py-2 outline-none"
          style={{ ...card, borderRadius: 999, fontSize: 13, fontWeight: 700, color: C.inkSoft, cursor: "pointer" }}>
          {SORTS.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
        </select>
      </div>
      <div className="flex items-center gap-1.5 mb-3 flex-wrap">
        <Chip on={!section} onClick={() => setSection(null)}>All</Chip>
        {SECTIONS.map(({ dept, label: l }) => (
          <Chip key={dept} on={section === dept} onClick={() => setSection(section === dept ? null : dept)}><DeptIcon d={dept} size={12} />{l}</Chip>
        ))}
        <span className="ml-auto" style={{ fontSize: 12.5, color: C.gray }}>{shown.length} product{shown.length === 1 ? "" : "s"}</span>
      </div>

      {!shown.length ? (
        <div style={{ ...card, padding: 24, textAlign: "center", color: C.gray, fontSize: 14 }}>{rows.length ? "Nothing matches." : "No products yet. They appear here as they're ordered."}</div>
      ) : (
        <div style={{ ...card, overflow: "hidden" }}>
          {shown.slice(0, CAP).map((r, i) => (
            <button key={r.name} onClick={() => onPick(r.name)} className="w-full flex items-center gap-3 px-4 py-3 text-left"
              style={{ background: "transparent", border: "none", borderTop: i ? `1px solid ${C.line}` : "none", cursor: "pointer", color: C.ink }}>
              <span style={{ color: C.gray, flexShrink: 0 }}><DeptIcon d={r.dept} size={14} /></span>
              <span className="min-w-0 flex-1">
                <span style={{ display: "block", fontSize: 14, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{cleanName(r.name)}</span>
                <span style={{ fontSize: 12, color: C.gray }}>
                  {r.calc ? <>Costs {usd(r.calc.cost)} · {r.calc.net == null ? "no price yet" : <>sells for {usd(r.calc.net)}{r.calc.discount > 0 ? ` after ${r.calc.discountKind === "amt" ? usd(r.calc.discount) : `${r.calc.discountPct.toFixed(0)}%`} off` : ""}</>}</> : "Not costed yet"}
                  {r.units ? ` · ${Math.round(r.units)} ordered` : ""}
                </span>
              </span>
              {r.calc ? <MarginPill m={r.calc.margin} target={target} /> : null}
              <ChevronRight size={16} color={C.gray} style={{ flexShrink: 0 }} />
            </button>
          ))}
        </div>
      )}
      {shown.length > CAP && <div style={{ fontSize: 12.5, color: C.gray, marginTop: 8 }}>Showing the first {CAP}. Search or pick a department to find the rest.</div>}
    </>
  );
}
function Stat({ label: l, value, sub }) {
  return (
    <div style={{ ...card, padding: "14px 16px" }}>
      <div style={label}>{l}</div>
      <div style={{ margin: "4px 0 2px" }}>{value}</div>
      <div style={{ fontSize: 12.5, color: C.gray }}>{sub}</div>
    </div>
  );
}
function Chip({ on, onClick, children }) {
  return (
    <button onClick={onClick} aria-pressed={on} className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full"
      style={{ fontSize: 12.5, fontWeight: 700, cursor: "pointer", background: on ? C.fill : C.surface, color: on ? "#fff" : C.inkSoft, border: on ? "1px solid transparent" : `1px solid ${C.line}` }}>
      {children}
    </button>
  );
}

// ---- one product ----------------------------------------------------------------
const SLICE = { materials: "#4EA3FF", waste: "#F472B6", labor: "#A78BFA", other: "#F5CE3A", overhead: "#FF8A5C", fees: "#94A3B8", profit: "#22C55E" };

function ProductPage({ row, costing, target, onBack }) {
  const product = row.costed;
  const c = row.calc;
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(null);   // the kind of new material / labor / cost being made here
  const [err, setErr] = useState("");
  const [saved, setSaved] = useState("");   // "shared" | "local", shown briefly after a change is kept
  const [sell, setSell] = useState(product?.sellPrice ?? "");
  const [disc, setDisc] = useState(c?.product?.discount ?? "");
  const [discKind, setDiscKind] = useState(c?.product?.discountKind || "pct");
  const [waste, setWaste] = useState(c?.product?.wastePct ?? "");
  useEffect(() => { setSell(product?.sellPrice ?? ""); }, [product?.id, product?.sellPrice]);
  useEffect(() => { if (!saved) return undefined; const t = setTimeout(() => setSaved(""), 2200); return () => clearTimeout(t); }, [saved]);

  // Every save says it worked, or why it didn't.
  const run = async (fn) => {
    setErr("");
    try { return await fn(); } catch (e) { setErr(`Couldn't save: ${e?.message || "try again"}`); return null; }
  };
  const same = (a, b) => String(a ?? "") === String(b ?? "");
  const keepSell = () => run(async () => {
    const v = clamp0(sell);
    if (String(v) !== String(sell)) setSell(v);
    if (!product || same(v, product.sellPrice)) return;
    await costing.setSellPrice(product.id, v);
    setSaved("shared");
  });
  const keepPricing = (patch = {}) => run(async () => {
    if (!product) return;
    const next = { discount: clamp0(disc), discountKind: discKind, wastePct: clamp0(waste), ...patch };
    const was = c?.product || {};
    if (same(next.discount, was.discount) && next.discountKind === (was.discountKind || "pct") && same(next.wastePct, was.wastePct)) return;
    setDisc(next.discount); setWaste(next.wastePct);
    const shared = await costing.setPricing(product.id, next);
    setSaved(shared ? "shared" : "local");
  });
  const start = () => run(async () => { setBusy(true); try { await costing.ensureProduct(row.name); } finally { setBusy(false); } });
  const addLine = (inputId) => run(async () => {
    const id = product?.id || (await costing.ensureProduct(row.name));
    await costing.saveLine({ productId: id, inputId, qty: 1, position: (c?.lines.length || 0) + 1 });
  });

  const hasLines = c ? c.lines.length > 0 : false;
  const hasPrice = c ? c.list != null : false;
  const useSuggested = () => {
    if (c?.priceForTarget == null) return;
    const v = Math.ceil(c.priceForTarget * 100) / 100;
    setSell(v);
    run(async () => { await costing.setSellPrice(product.id, v); setSaved("shared"); });
  };

  return (
    <>
      <button onClick={onBack} className="inline-flex items-center gap-1.5 mb-3" style={{ background: "none", border: "none", color: C.blue, fontWeight: 700, fontSize: 13, cursor: "pointer", padding: 0 }}>
        <ArrowLeft size={14} />All products
      </button>

      {/* ---- the product, and where it stands ---- */}
      <div className="px-5 py-4 mb-4 flex items-center gap-4 flex-wrap" style={card}>
        <span style={{ color: C.gray }}><DeptIcon d={row.dept} size={18} /></span>
        <div className="min-w-0" style={{ flex: "1 1 220px" }}>
          <div style={{ fontSize: 19, fontWeight: 800, lineHeight: 1.25 }}>{cleanName(row.name)}</div>
          <div style={{ fontSize: 13, color: C.gray }}>{row.dept === "Shop" ? "Metal" : row.dept}{row.units ? ` · ${Math.round(row.units)} ordered so far` : ""}</div>
        </div>
        {product && (
          <div className="flex items-center gap-5 flex-wrap">
            <Big label="Costs to make" value={usd(c.cost)} />
            {hasPrice ? (
              <>
                <Big label="Profit each" value={usd(c.profit)} color={c.profit < 0 ? C.rush : C.ink} />
                <div><div style={label}>Margin</div><MarginPill m={c.margin} target={target} big /></div>
              </>
            ) : (
              <span style={{ fontSize: 13, fontWeight: 800, color: C.high, background: C.highBg, borderRadius: 999, padding: "6px 12px" }}>Needs a price</span>
            )}
          </div>
        )}
      </div>

      {!product ? (
        <div className="px-5 py-8 text-center" style={card}>
          <div style={{ fontSize: 15, fontWeight: 800, marginBottom: 4 }}>Not costed yet</div>
          <div style={{ fontSize: 14, color: C.gray, marginBottom: 14 }}>You'll add what it takes to make one, then its price, and its margin appears.</div>
          <Btn kind="dark" onClick={start} disabled={busy}><Plus size={13} />{busy ? "Starting…" : "Start costing it"}</Btn>
          {err && <div style={{ color: C.rush, fontWeight: 700, fontSize: 13, marginTop: 10 }}>{err}</div>}
        </div>
      ) : (
        <div className="grid gap-4">
          {/* ---- 1. what it takes to make one ---- */}
          <Step n={1} done={hasLines} title="What it takes to make one" hint="Add each material it uses and the labor time, for one product."
            right={hasLines ? <span style={{ fontSize: 13, color: C.gray }}>Costs to make <b style={{ color: C.ink, fontFamily: "ui-monospace,monospace" }}>{usd(c.cost)}</b></span> : null}>
            {c.lines.map((l, i) => (
              <div key={l.id} className="flex items-center gap-2 py-2.5 flex-wrap" style={{ borderTop: i ? `1px solid ${C.line}` : "none" }}>
                <span className="min-w-0" style={{ flex: "1 1 180px", fontSize: 14 }}>
                  {l.input ? <b style={{ fontWeight: 700 }}>{l.input.name}</b> : <span style={{ color: C.rush }}>A deleted material</span>}
                  {l.input && <span style={{ display: "block", color: C.gray, fontSize: 12.5 }}>{usd(l.input.unitPrice)} per {l.input.unit} · {KINDS.find((k) => k.key === l.input.kind)?.label || "Other"}</span>}
                </span>
                <QtyInput line={l} onSave={(qty) => run(() => costing.saveLine({ ...l, qty }))} />
                <span style={{ width: 34, fontSize: 12.5, color: C.gray }}>{l.input?.unit || ""}</span>
                <span style={{ width: 80, textAlign: "right", fontFamily: "ui-monospace,monospace", fontWeight: 700, fontSize: 14 }}>{usd(l.cost)}</span>
                <button onClick={() => run(() => costing.deleteLine(l.id))} aria-label={`Remove ${l.input?.name || "this line"}`} title="Remove" style={{ color: C.gray, background: "none", border: "none", cursor: "pointer", padding: 4 }}>
                  <Trash2 size={15} />
                </button>
              </div>
            ))}
            {/* what's added on top of the list, so the total adds up in front of you */}
            {hasLines && (c.waste > 0 || c.overhead > 0) && (
              <div style={{ borderTop: `1px solid ${C.line}`, paddingTop: 8, marginTop: 2, fontSize: 13.5 }}>
                {[["Materials and labor", c.materialsBase + c.labor + c.other, ""],
                  ...(c.waste > 0 ? [["Material waste", c.waste, `(${Number(c.product?.wastePct || 0)}%, set in step 2)`]] : []),
                  ...(c.overhead > 0 ? [["Shop overhead", c.overhead, `(${costing.settings.overheadPct}%, set in Settings)`]] : [])].map(([n, v, note]) => (
                  <div key={n} className="flex items-baseline gap-2 py-0.5" style={{ color: C.gray }}>
                    <span className="flex-1">{n} <span style={{ fontSize: 12 }}>{note}</span></span>
                    <span style={{ fontFamily: "ui-monospace,monospace" }}>{n === "Materials and labor" ? usd(v) : `+ ${usd(v)}`}</span>
                  </div>
                ))}
                <div className="flex items-baseline gap-2 py-1" style={{ fontWeight: 800 }}>
                  <span className="flex-1">Costs to make one</span>
                  <span style={{ fontFamily: "ui-monospace,monospace" }}>{usd(c.cost)}</span>
                </div>
              </div>
            )}
            <div className="flex items-center gap-3 flex-wrap" style={{ marginTop: hasLines ? 10 : 0 }}>
              {costing.inputs.length ? (
                <select value="" onChange={(e) => { const v = e.target.value; if (!v) return; if (v.startsWith("new:")) setCreating(v.slice(4)); else addLine(v); }} aria-label="Add a material or labor"
                  className="px-3 py-2 outline-none" style={{ border: `1px dashed ${C.blue}`, background: C.blueBg, borderRadius: 999, fontSize: 13.5, fontWeight: 700, color: C.blue, cursor: "pointer", maxWidth: "100%" }}>
                  <option value="">+ Add one you already have</option>
                  {KINDS.map(({ key, label: l }) => {
                    const list = costing.inputs.filter((i) => i.kind === key);
                    return list.length ? <optgroup key={key} label={l}>{list.map((i) => <option key={i.id} value={i.id}>{i.name} · {usd(i.unitPrice)} per {i.unit}</option>)}</optgroup> : null;
                  })}
                  <optgroup label="Or make a new one">
                    <option value="new:material">New material…</option>
                    <option value="new:labor">New labor rate…</option>
                    <option value="new:other">New other cost (packaging, shipping, a part bought in)…</option>
                  </optgroup>
                </select>
              ) : null}
              {/* a new one, made right here and put straight on this product */}
              <span className="inline-flex gap-1.5 flex-wrap">
                {KINDS.map(({ key, label: l, Icon }) => (
                  <button key={key} type="button" onClick={() => setCreating(key)} className="inline-flex items-center gap-1 px-3 py-2 rounded-full"
                    style={{ fontSize: 13, fontWeight: 700, cursor: "pointer", background: C.surface, color: C.inkSoft, border: `1px solid ${C.line}` }}>
                    <Plus size={13} /><Icon size={13} />New {l.toLowerCase()}
                  </button>
                ))}
              </span>
              {creating && (
                <InputEditor input={{ kind: creating, unit: creating === "labor" ? "hr" : "each", unitPrice: "" }} costing={costing}
                  forProduct={cleanName(row.name)} onSaved={(id) => id && addLine(id)} onClose={() => setCreating(null)} />
              )}
            </div>
          </Step>

          {/* ---- 2. price it ---- */}
          <Step n={2} done={hasPrice} title="Price it" hint="What you sell one for. Add a discount if it often sells for less, and waste for offcuts and scrap.">
            <div className="flex flex-wrap gap-4 items-end">
              <Field label="Price">
                <Box prefix="$"><Num value={sell} onChange={setSell} onBlur={keepSell} aria="Price" placeholder="0.00" width={100} /></Box>
              </Field>
              <Field label="Discount">
                <div className="flex items-stretch">
                  <Box square><Num value={disc} onChange={setDisc} onBlur={() => keepPricing()} aria="Discount" placeholder="0" width={64} /></Box>
                  <div className="flex" style={{ border: `1px solid ${C.line}`, borderLeft: "none", borderRadius: "0 10px 10px 0", overflow: "hidden" }}>
                    {["pct", "amt"].map((k) => (
                      <button key={k} type="button" onClick={() => { setDiscKind(k); keepPricing({ discountKind: k }); }} aria-pressed={discKind === k} aria-label={k === "pct" ? "Discount in percent" : "Discount in dollars"}
                        style={{ padding: "0 12px", fontSize: 14, fontWeight: 800, border: "none", cursor: "pointer", background: discKind === k ? C.fill : C.surface, color: discKind === k ? "#fff" : C.inkSoft }}>
                        {k === "pct" ? "%" : "$"}
                      </button>
                    ))}
                  </div>
                </div>
              </Field>
              <Field label="Material waste">
                <Box suffix="%"><Num value={waste} onChange={setWaste} onBlur={() => keepPricing()} aria="Material waste percent" placeholder="0" width={56} /></Box>
              </Field>
              <div style={{ fontSize: 12.5, minHeight: 18, paddingBottom: 12 }} aria-live="polite">
                {err ? <span style={{ color: C.rush, fontWeight: 700 }}>{err}</span>
                  : saved === "shared" ? <span style={{ color: C.green, fontWeight: 700 }}><Check size={13} style={{ display: "inline", verticalAlign: -2 }} /> Saved</span>
                  : saved === "local" ? <span style={{ color: C.high, fontWeight: 700 }}>Kept on this computer for now</span> : null}
              </div>
            </div>
            {hasLines && c.priceForTarget != null && (!hasPrice || c.belowTarget) && (
              <div className="mt-3 flex items-center gap-3 flex-wrap" style={{ background: C.blueBg, borderRadius: 10, padding: "10px 12px" }}>
                <span style={{ fontSize: 14, color: C.inkSoft, flex: "1 1 220px" }}>
                  {hasPrice ? "Under your target. " : ""}To make your <b>{target}%</b> target{c.discount > 0 ? " after the discount" : ""}, price it at <b>{usd(Math.ceil(c.priceForTarget * 100) / 100)}</b>.
                </span>
                <Btn kind="dark" onClick={useSuggested}><Check size={13} />Use {usd(Math.ceil(c.priceForTarget * 100) / 100)}</Btn>
              </div>
            )}
          </Step>

          {/* ---- 3. what it makes ---- */}
          <Step n={3} done={hasPrice && hasLines} title="What it makes" hint={hasPrice ? "From the price down to the profit on each one." : "Give it a price in step 2 to see this."}>
            {hasPrice ? (
              <div className="grid gap-5" style={{ gridTemplateColumns: "repeat(auto-fit, minmax(280px, 1fr))" }}>
                <Breakdown c={c} settings={costing.settings} />
                <div>
                  <div style={{ ...label, marginBottom: 8 }}>Good to know</div>
                  <Advice c={c} target={target} />
                </div>
              </div>
            ) : (
              <div style={{ fontSize: 14, color: C.gray }}>It costs <b style={{ color: C.ink }}>{usd(c.cost)}</b> to make. Once it has a price, this shows the profit and margin.</div>
            )}
          </Step>
        </div>
      )}
    </>
  );
}

// One step of costing a product: a number (a tick once it's done), what to do, and the work.
function Step({ n, done, title, hint, right = null, children }) {
  return (
    <section style={{ ...card, padding: "16px 20px" }} aria-label={`Step ${n}: ${title}`}>
      <div className="flex items-start gap-3 mb-3">
        <span aria-hidden="true" style={{ flexShrink: 0, width: 30, height: 30, borderRadius: 999, display: "inline-flex", alignItems: "center", justifyContent: "center", fontWeight: 800, fontSize: 14,
          background: done ? C.green : C.fill, color: "#fff" }}>{done ? <Check size={16} /> : n}</span>
        <div className="min-w-0 flex-1">
          <div style={{ fontSize: 16, fontWeight: 800, lineHeight: 1.3 }}>{title}</div>
          <div style={{ fontSize: 13, color: C.gray, marginTop: 1 }}>{hint}</div>
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}
function Big({ label: l, value, color }) {
  return <div><div style={label}>{l}</div><div style={{ fontFamily: "ui-monospace,monospace", fontSize: 19, fontWeight: 800, color: color || C.ink }}>{value}</div></div>;
}
function Field({ label: l, children }) {
  return <div><div style={{ ...label, marginBottom: 5 }}>{l}</div>{children}</div>;
}
function Box({ children, prefix, suffix, square = false }) {
  return (
    <div className="flex items-center" style={{ border: `1px solid ${C.line}`, borderRadius: square ? "10px 0 0 10px" : 10, background: C.surface, height: 42 }}>
      {prefix && <span style={{ paddingLeft: 10, fontSize: 15, color: C.gray }}>{prefix}</span>}
      {children}
      {suffix && <span style={{ paddingRight: 10, fontSize: 15, color: C.gray }}>{suffix}</span>}
    </div>
  );
}
function Num({ value, onChange, onBlur, aria, placeholder, width }) {
  return (
    <input type="number" inputMode="decimal" step="any" min="0" value={value} onChange={(e) => onChange(e.target.value)} onBlur={onBlur}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      placeholder={placeholder} aria-label={aria} className="px-2 outline-none text-right"
      style={{ border: "none", width, fontSize: 16, fontWeight: 700, background: "transparent", color: C.ink, height: "100%" }} />
  );
}
// How many of a material or hours of labor one product takes. Follows the saved
// value when it changes elsewhere, and only saves a real change.
function QtyInput({ line, onSave }) {
  const [v, setV] = useState(line.qty);
  useEffect(() => { setV(line.qty); }, [line.qty]);
  const keep = () => { const q = clamp0(v); if (q === "" || Number(q) === Number(line.qty)) { setV(line.qty); return; } setV(q); onSave(q); };
  return (
    <input type="number" inputMode="decimal" step="any" min="0" value={v} onChange={(e) => setV(e.target.value)} onBlur={keep}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      aria-label={`How much ${line.input?.name || ""} per product`} title="How much per product" className="px-2 py-1.5 outline-none text-right"
      style={{ border: `1px solid ${C.line}`, borderRadius: 8, width: 84, fontSize: 14, background: C.surface, color: C.ink }} />
  );
}

// Price down to profit, one line at a time, so every number can be traced.
// The bar above shows how the price splits: costs, fees and what's left.
function Breakdown({ c, settings }) {
  const parts = [
    ["Materials", c.materialsBase, SLICE.materials], ["Waste", c.waste, SLICE.waste], ["Labor", c.labor, SLICE.labor],
    ["Other", c.other, SLICE.other], ["Overhead", c.overhead, SLICE.overhead], ["Fees", c.fees, SLICE.fees],
    ["Profit", Math.max(0, c.profit || 0), SLICE.profit],
  ].filter((p) => p[1] > 0);
  const whole = parts.reduce((t, p) => t + p[1], 0);
  // (each line that's in the bar has a dot of its colour, so the bar reads like a key)
  const row = (name, value, { minus = false, total = false, note = "", color, dot } = {}) => (
    <div key={name} className="flex items-baseline gap-2 py-1.5" style={{ borderTop: total ? `1px solid ${C.line}` : "none", fontWeight: total ? 800 : 500, fontSize: 14 }}>
      <span style={{ width: 9, height: 9, borderRadius: 3, flexShrink: 0, alignSelf: "center", background: dot || "transparent" }} />
      <span className="flex-1 min-w-0">{name}{note && <span style={{ color: C.gray, fontWeight: 500, fontSize: 12 }}> {note}</span>}</span>
      <span style={{ fontFamily: "ui-monospace,monospace", color: color || (minus ? C.gray : C.ink) }}>
        {value == null ? "Not set" : `${minus && value ? "- " : ""}${usd(minus ? Math.abs(value) : value)}`}
      </span>
    </div>
  );
  return (
    <div data-testid="breakdown">
      {whole > 0 && (
        <div className="flex mb-3" style={{ height: 10, borderRadius: 999, overflow: "hidden", background: C.grayBg }} aria-hidden="true">
          {parts.map(([n, v, col]) => <span key={n} title={`${n}: ${usd(v)}`} style={{ width: `${(v / whole) * 100}%`, background: col }} />)}
        </div>
      )}
      {row("Price", c.list)}
      {c.discount > 0 && row("Discount", c.discount, { minus: true, note: c.discountKind === "amt" ? "" : `(${c.discountPct.toFixed(1)}%)` })}
      {c.discount > 0 && row("Customer pays", c.net, { total: true })}
      {settings.feePct > 0 && row("Card and platform fees", c.fees, { minus: true, note: `(${settings.feePct}%)`, dot: SLICE.fees })}
      {(c.materialsBase > 0 || (!c.labor && !c.other)) && row("Materials", c.materialsBase, { minus: true, dot: SLICE.materials })}
      {c.waste > 0 && row("Material waste", c.waste, { minus: true, note: `(${Number(c.product?.wastePct || 0)}%)`, dot: SLICE.waste })}
      {c.labor > 0 && row("Labor", c.labor, { minus: true, dot: SLICE.labor })}
      {c.other > 0 && row("Other", c.other, { minus: true, dot: SLICE.other })}
      {settings.overheadPct > 0 && row("Shop overhead", c.overhead, { minus: true, note: `(${settings.overheadPct}%)`, dot: SLICE.overhead })}
      {row("Profit", c.profit, { total: true, color: c.profit == null ? C.gray : c.profit < 0 ? C.rush : C.green, dot: c.profit > 0 ? SLICE.profit : undefined })}
      <div className="flex gap-4 pt-1 flex-wrap" style={{ fontSize: 12.5, color: C.gray }}>
        <span>Margin <b style={{ color: TONE[tone(c.margin, settings.targetMargin)].c }}>{pctText(c.margin)}</b></span>
        <span>Markup on cost <b style={{ color: C.inkSoft }}>{pctText(c.markup)}</b></span>
      </div>
    </div>
  );
}

// Plain sentences: what to charge, where it breaks even, how much discount it can take.
function Advice({ c, target }) {
  if (c.list == null) {
    return (
      <div style={{ fontSize: 14, lineHeight: 1.5, color: C.inkSoft }}>
        {c.priceForTarget != null && c.cost > 0
          ? <>Give it a price. To make your <b>{target}%</b> target it needs about <b>{usd(c.priceForTarget)}</b>{c.discount > 0 ? " before its discount" : ""}.</>
          : "Add what it takes to make it and give it a price to see its margin."}
      </div>
    );
  }
  const items = [];
  if (c.priceForTarget == null) items.push(["warn", <>Fees and your target add up to 100% or more, so no price reaches the target.</>]);
  else if (c.belowTarget) items.push(["warn", <>To make your <b>{target}%</b> target, price it at <b>{usd(c.priceForTarget)}</b>: <b>{usd(c.priceForTarget - c.list)}</b> more than now.</>]);
  else items.push(["good", <>It makes your <b>{target}%</b> target. The lowest price that still does is <b>{usd(c.priceForTarget)}</b>.</>]);
  items.push([c.profit < 0 ? "bad" : "none", <>It breaks even at <b>{usd(c.breakEven)}</b>{c.profit < 0 ? ": it's losing money now." : "."}</>]);
  if (c.discount > 0 && c.listMargin != null && c.margin != null) items.push(["none", <>The discount takes the margin from <b>{c.listMargin.toFixed(1)}%</b> to <b>{c.margin.toFixed(1)}%</b>.</>]);
  if (c.maxDiscountPct >= 1) items.push(["none", <>It can take up to <b>{c.maxDiscountPct.toFixed(0)}%</b> off ({usd((c.list * c.maxDiscountPct) / 100)}) and still make the target.</>]);
  else if (c.maxDiscountPct != null && c.belowTarget) items.push(["none", <>There's no room for a discount: even at full price it's under the target.</>]);
  else if (c.maxDiscountPct != null) items.push(["none", <>It's right at the target, so any discount takes it under.</>]);
  return (
    <div className="grid gap-2">
      {items.map(([t, text], i) => (
        <div key={i} style={{ fontSize: 14, lineHeight: 1.45, color: C.inkSoft, borderLeft: `3px solid ${t === "none" ? C.line : TONE[t].c}`, paddingLeft: 10 }}>{text}</div>
      ))}
    </div>
  );
}

// ---- settings --------------------------------------------------------------------
function PricingSettings({ costing }) {
  const [f, setF] = useState(() => ({ ...costing.settings }));
  const [state, setState] = useState("");
  useEffect(() => { setF({ ...costing.settings }); }, [costing.settings.overheadPct, costing.settings.feePct, costing.settings.targetMargin]); // eslint-disable-line react-hooks/exhaustive-deps
  const dirty = ["overheadPct", "feePct", "targetMargin"].some((k) => Number(f[k]) !== Number(costing.settings[k]));
  const save = async () => {
    setState("saving");
    try { setState((await costing.saveSettings(f)) ? "shared" : "local"); }
    catch (e) { setState(`error:${e?.message || "Couldn't save"}`); }
  };
  const box = (key, title, help) => (
    <div className="py-4" style={{ borderTop: `1px solid ${C.line}` }}>
      <div className="flex items-center gap-3 flex-wrap">
        <div style={{ flex: "1 1 240px" }}>
          <div style={{ fontSize: 15, fontWeight: 800, color: C.ink }}>{title}</div>
          <div style={{ fontSize: 13, color: C.gray, marginTop: 2 }}>{help}</div>
        </div>
        <Box suffix="%"><Num value={f[key]} onChange={(v) => { setF((x) => ({ ...x, [key]: v })); setState(""); }} aria={title} placeholder="0" width={70} /></Box>
      </div>
    </div>
  );
  return (
    <div style={{ ...card, padding: "18px 20px", maxWidth: 640 }}>
      <div style={{ fontSize: 17, fontWeight: 800, marginBottom: 2 }}>Settings</div>
      <div style={{ fontSize: 13, color: C.gray, marginBottom: 6 }}>These apply to every product. Change one and every margin updates.</div>
      {box("targetMargin", "Target margin", "What the shop aims to make on each sale. Under it shows amber, losing money shows red.")}
      {box("overheadPct", "Shop overhead", "Rent, power, tooling and insurance, added on top of each product's materials and labor.")}
      {box("feePct", "Card and platform fees", "What the card processor or selling site takes from each sale (Shopify Payments is about 2.9%).")}
      <div className="flex items-center gap-3 flex-wrap pt-2">
        <Btn kind="dark" onClick={save} disabled={!dirty || state === "saving"}><Check size={14} />{state === "saving" ? "Saving…" : "Save settings"}</Btn>
        {state === "shared" && <span style={{ fontSize: 13, color: C.green, fontWeight: 700 }}>Saved for everyone</span>}
        {state === "local" && <span style={{ fontSize: 13, color: C.high, fontWeight: 700 }}>Kept on this computer until the database update is run</span>}
        {state.startsWith("error:") && <span style={{ fontSize: 13, color: C.rush, fontWeight: 700 }}>{state.slice(6)}</span>}
      </div>
    </div>
  );
}

function exportCsv(rows) {
  const blob = new Blob([marginsCsv(rows)], { type: "text/csv" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `margins-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ---- materials & labor ------------------------------------------------------------
function InputLibrary({ costing }) {
  const [editing, setEditing] = useState(null);
  return (
    <>
      <div className="flex items-center gap-3 mb-3 flex-wrap">
        <div style={{ fontSize: 13.5, color: C.gray, flex: "1 1 260px" }}>One price for each material and labor rate. Change it here and every product that uses it updates.</div>
        <Btn kind="dark" onClick={() => setEditing({ kind: "material", unit: "each", unitPrice: "" })}><Plus size={13} />Add one</Btn>
      </div>
      {!costing.inputs.length && <div style={{ ...card, padding: 24, textAlign: "center", color: C.gray, fontSize: 14 }}>Nothing yet. Add the materials, thread and labor rates the shop pays for.</div>}
      {KINDS.map(({ key, label: l, Icon }) => {
        const list = costing.inputs.filter((i) => i.kind === key);
        if (!list.length) return null;
        return (
          <div key={key} className="mb-4">
            <div className="flex items-center gap-1.5 mb-2" style={label}><Icon size={13} />{l}</div>
            <div style={{ ...card, overflow: "hidden" }}>
              {list.map((i, n) => {
                const used = costing.usageOf(i.id);
                return (
                  <button key={i.id} onClick={() => setEditing(i)} className="w-full flex items-center gap-3 px-4 py-3 text-left"
                    style={{ background: "transparent", border: "none", borderTop: n ? `1px solid ${C.line}` : "none", cursor: "pointer", color: C.ink }}>
                    <span className="min-w-0 flex-1">
                      <span style={{ fontSize: 14, fontWeight: 600 }}>{i.name}</span>
                      {i.vendor && <span style={{ fontSize: 12.5, color: C.gray }}> · {i.vendor}</span>}
                      <span style={{ display: "block", fontSize: 12, color: C.gray }}>
                        {used ? `Used in ${used} product${used === 1 ? "" : "s"}` : "Not used yet"}{i.priceUpdatedAt ? ` · price set ${stamp(i.priceUpdatedAt)}` : ""}
                      </span>
                    </span>
                    <span style={{ fontFamily: "ui-monospace,monospace", fontWeight: 800, fontSize: 15 }}>{usd(i.unitPrice)}</span>
                    <span style={{ fontSize: 12.5, color: C.gray, minWidth: 44 }}>per {i.unit}</span>
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      {editing && <InputEditor input={editing} costing={costing} onClose={() => setEditing(null)} />}
    </>
  );
}

// onSaved(id): when it's made from a product, it's put on that product too (forProduct names it).
function InputEditor({ input, costing, onClose, onSaved = null, forProduct = "" }) {
  const [f, setF] = useState({
    kind: input.kind || "material", name: input.name || "", unit: input.unit || "each",
    unitPrice: input.unitPrice ?? "", vendor: input.vendor || "", sku: input.sku || "", note: input.note || "",
  });
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const set = (k, v) => setF((p) => ({ ...p, [k]: v }));
  const used = input.id ? costing.usageOf(input.id) : 0;
  const priceChanged = input.id ? Number(f.unitPrice || 0) !== Number(input.unitPrice || 0) : true;
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const save = async () => {
    if (!f.name.trim() || saving) return;
    setSaving(true); setErr("");
    try {
      const id = await costing.saveInput({ ...input, ...f, unitPrice: clamp0(f.unitPrice) || 0, priceChanged });
      onClose();
      if (onSaved) await onSaved(id);
    }
    catch (e) { setErr(`Couldn't save: ${e?.message || "try again"}`); }
    finally { setSaving(false); }
  };
  const remove = async () => {
    const msg = used
      ? `Delete ${f.name || "this"}? ${used} product${used === 1 ? " uses" : "s use"} it, and ${used === 1 ? "its cost goes" : "their costs go"} down by what it adds. This can't be undone.`
      : `Delete ${f.name || "this"}? This can't be undone.`;
    if (!window.confirm(msg)) return;
    try { await costing.deleteInput(input.id); onClose(); } catch (e) { setErr(`Couldn't delete: ${e?.message || "try again"}`); }
  };

  const inp = { border: `1px solid ${C.line}`, background: C.surface, fontSize: 14, borderRadius: 8, color: C.ink };
  return (
    <div data-cost-dialog onClick={onClose} style={{ position: "fixed", inset: 0, background: "rgba(20,28,38,0.45)", display: "flex", alignItems: "flex-start", justifyContent: "center", overflowY: "auto", zIndex: 90, padding: "24px 12px" }}>
      <div role="dialog" aria-label={input.id ? "Edit price" : "Add a price"} onClick={(e) => e.stopPropagation()} style={{ width: 480, maxWidth: "96vw", background: C.concrete, borderRadius: 12, overflow: "hidden" }}>
        <div className="flex items-center gap-2 px-4 py-3 font-bold" style={{ background: C.fill, color: "#fff" }}>
          <span className="flex-1">{input.id ? "Edit" : "New"} {f.kind === "labor" ? "labor rate" : f.kind === "other" ? "cost" : "material"}{forProduct ? <span style={{ fontWeight: 500, opacity: 0.8 }}> for {forProduct}</span> : null}</span>
          <button onClick={onClose} aria-label="Close" style={{ background: "none", border: "none", color: "#fff", cursor: "pointer", display: "inline-flex" }}><X size={16} /></button>
        </div>
        <div className="p-4">
          <div className="flex mb-3" style={{ border: `1px solid ${C.line}`, borderRadius: 999, overflow: "hidden", width: "fit-content" }}>
            {KINDS.map(({ key, label: l, Icon }) => (
              <button key={key} onClick={() => set("kind", key)} className="flex items-center gap-1.5 px-3 py-2" aria-pressed={f.kind === key}
                style={{ border: "none", cursor: "pointer", background: f.kind === key ? C.fill : C.surface, color: f.kind === key ? "#fff" : C.inkSoft }}>
                <Icon size={13} /><span style={{ fontSize: 12.5, fontWeight: 700 }}>{l}</span>
              </button>
            ))}
          </div>
          <div className="mb-3">
            <div style={{ ...label, marginBottom: 4 }}>Name</div>
            <input autoFocus value={f.name} onChange={(e) => set("name", e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder={f.kind === "labor" ? "e.g. Sewing labor" : "e.g. Black thread"} aria-label="Name" className="w-full px-3 py-2 outline-none" style={inp} />
          </div>
          <div className="flex gap-3 mb-3 flex-wrap">
            <div style={{ flex: "1 1 110px" }}>
              <div style={{ ...label, marginBottom: 4 }}>Price</div>
              <input type="number" inputMode="decimal" step="any" min="0" value={f.unitPrice} onChange={(e) => set("unitPrice", e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="0.00" aria-label="Price per unit" className="w-full px-3 py-2 outline-none" style={inp} />
            </div>
            <div style={{ flex: "1 1 90px" }}>
              <div style={{ ...label, marginBottom: 4 }}>Per</div>
              <input value={f.unit} onChange={(e) => set("unit", e.target.value)} placeholder={f.kind === "labor" ? "hr" : "ft, yd, each"} aria-label="Per" className="w-full px-3 py-2 outline-none" style={inp} />
            </div>
            <div style={{ flex: "1 1 140px" }}>
              <div style={{ ...label, marginBottom: 4 }}>Vendor</div>
              <input value={f.vendor} onChange={(e) => set("vendor", e.target.value)} placeholder="Where it's bought" aria-label="Vendor" className="w-full px-3 py-2 outline-none" style={inp} />
            </div>
          </div>
          {input.id && priceChanged && used > 0 && (
            <div className="mb-3" style={{ border: `1px solid ${C.high}`, background: C.highBg, borderRadius: 8, padding: "8px 10px", fontSize: 13, color: C.inkSoft }}>
              This changes the cost of <b>{used} product{used === 1 ? "" : "s"}</b>.
            </div>
          )}
          {forProduct && !input.id && (
            <div className="mb-3" style={{ fontSize: 12.5, color: C.gray }}>It's added to this product as 1 {f.unit || "each"} (change how many after), and kept with the other prices so other products can use it too.</div>
          )}
          <div className="mb-4">
            <div style={{ ...label, marginBottom: 4 }}>Notes</div>
            <textarea value={f.note} onChange={(e) => set("note", e.target.value)} rows={2} aria-label="Notes" className="w-full px-3 py-2 outline-none" style={{ ...inp, resize: "vertical" }} />
          </div>
          {err && <div className="mb-3" style={{ color: C.rush, fontWeight: 700, fontSize: 13 }}>{err}</div>}
          <div className="flex gap-2">
            <Btn kind="dark" onClick={save} disabled={!f.name.trim() || saving}><Check size={14} />{saving ? "Saving…" : "Save"}</Btn>
            <Btn onClick={onClose}>Cancel</Btn>
            {input.id && <span className="ml-auto"><Btn onClick={remove}><Trash2 size={13} />Delete</Btn></span>}
          </div>
        </div>
      </div>
    </div>
  );
}
