// Local/offline adapter — single machine, backed by localStorage, seeded with
// sample data. Lets the app run and demo with no backend. Cross-tab updates go
// over BroadcastChannel so two tabs on one machine stay in sync (a stand-in for
// the realtime that Supabase provides for real multi-user use).

import { buildSeed } from "../seed.js";
import { cleanPhotos } from "../../floor/cncParts.js";
import { cleanFacts, cleanMachineFacts, programInfo } from "../../floor/cncPack.js";
import { cleanProgramText } from "../../floor/cncGcode.js";
import { noteStamp, addAmounts, amountShort } from "../../theme.js";

const KEY = "mse_orders_v1";
const WO_KEY = "mse_workorders_v1";
const channel =
  typeof BroadcastChannel !== "undefined"
    ? new BroadcastChannel("mse_orders")
    : null;

const uid = () =>
  typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `id-${Date.now()}-${Math.random().toString(36).slice(2)}`;

function read() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore corrupt storage */
  }
  const seeded = buildSeed();
  localStorage.setItem(KEY, JSON.stringify(seeded));
  return seeded;
}

function write(orders) {
  localStorage.setItem(KEY, JSON.stringify(orders));
  channel?.postMessage("changed");
}

// Small JSON helpers for the side stores (programs, machine facts).
function readLS(key, fallback) {
  try { return JSON.parse(localStorage.getItem(key)) ?? fallback; } catch { return fallback; }
}
function writeLS(key, value) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* ignore */ }
}

const REPAIRS_KEY = "mse_repairs_v1";
function readRepairs() {
  try { return JSON.parse(localStorage.getItem(REPAIRS_KEY)) || []; } catch { return []; }
}
function writeRepairs(list) {
  try { localStorage.setItem(REPAIRS_KEY, JSON.stringify(list)); } catch { /* ignore */ }
  channel?.postMessage("changed");
}

function readWO() {
  try {
    const raw = localStorage.getItem(WO_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return [];
}

function writeWO(list) {
  localStorage.setItem(WO_KEY, JSON.stringify(list));
  channel?.postMessage("changed");
}

// Low-stock notices (Inventory tab).
const SN_KEY = "mse_stock_notices_v1";
function readSN() {
  try {
    const raw = localStorage.getItem(SN_KEY);
    if (raw) return JSON.parse(raw);
  } catch {
    /* ignore */
  }
  return [];
}
function writeSN(list) {
  localStorage.setItem(SN_KEY, JSON.stringify(list));
  channel?.postMessage("changed");
}

// Costing library: one localStorage bucket per collection.
function readCost(which) {
  try { return JSON.parse(localStorage.getItem(`mse_cost_${which}_v1`)) || []; } catch { return []; }
}
function writeCost(which, list) {
  try { localStorage.setItem(`mse_cost_${which}_v1`, JSON.stringify(list)); } catch { /* ignore */ }
  channel?.postMessage("changed");
}

// Product photo library (name -> url): a photo set for a product is remembered
// for every order with that product.
const PHOTO_KEY = "mse_product_photos_v1";
function readPhotos() {
  try { return JSON.parse(localStorage.getItem(PHOTO_KEY) || "{}"); } catch { return {}; }
}
function writePhotos(map) {
  localStorage.setItem(PHOTO_KEY, JSON.stringify(map));
  channel?.postMessage("changed");
}

// Highest numeric orderNo across the given records, + 1 (regular orders start
// at 1001). Work-order numbers (>= 100000) are excluded so the two sequences
// stay independent.
function nextNoFrom(records) {
  const nums = records
    .map((o) => parseInt(o.orderNo, 10))
    .filter((n) => !Number.isNaN(n) && n < WO_BASE);
  return nums.length ? Math.max(...nums) + 1 : 1001;
}

// Work orders get their own sequence starting at WO 100000, so the number alone
// tells you it's a work order (not a Shopify/phone order).
const WO_BASE = 100000;
function nextWoNoFrom(records) {
  const nums = records
    .map((o) => parseInt(o.orderNo, 10))
    .filter((n) => !Number.isNaN(n) && n >= WO_BASE);
  return nums.length ? Math.max(...nums) + 1 : WO_BASE;
}

// Note authorship, mirroring the Supabase adapter (0056). Local mode has no
// login, so there's no name to record — the timestamps still work, which is
// what demo mode needs to show the shape of the feature.
function applyNoteStamp(rec, prev, next, keys) {
  const stamp = noteStamp(prev, next, null);
  if (!stamp) return;
  if (stamp.by !== undefined) rec[keys.by] = stamp.by;
  if (stamp.at !== undefined) rec[keys.at] = stamp.at;
  if (stamp.editedBy !== undefined) rec[keys.editedBy] = stamp.editedBy;
  if (stamp.editedAt !== undefined) rec[keys.editedAt] = stamp.editedAt;
}
const ORDER_NOTE_KEYS = { by: "notesBy", at: "notesAt", editedBy: "notesEditedBy", editedAt: "notesEditedAt" };
const NOTE_KEYS = { by: "noteBy", at: "noteAt", editedBy: "noteEditedBy", editedAt: "noteEditedAt" };

// Apply fn to a single item (found by id) inside the stored orders, persist.
function mutateItem(itemId, fn) {
  const orders = read();
  for (const o of orders) {
    const it = o.items.find((i) => i.id === itemId);
    if (it) {
      // Snapshot before/after to log history the same way the DB trigger does.
      const before = { stage: it.stage, dept: it.dept, inProgress: !!it.inProgress };
      fn(it, o);
      it.events = it.events || [];
      const at = new Date().toISOString();
      if (it.stage !== before.stage) it.events.push({ id: uid(), kind: "moved", from: before.stage, to: it.stage, at });
      if (!!it.inProgress !== before.inProgress) it.events.push({ id: uid(), kind: "in_progress", from: null, to: String(!!it.inProgress), at });
      if (it.dept !== before.dept) it.events.push({ id: uid(), kind: "dept", from: before.dept, to: it.dept, at });
      break;
    }
  }
  write(orders);
}

function mutateMaterial(materialId, fn) {
  const orders = read();
  outer: for (const o of orders) {
    for (const it of o.items) {
      const m = it.materials.find((mm) => mm.id === materialId);
      if (m) {
        fn(m, it, o);
        break outer;
      }
    }
  }
  write(orders);
}

export const localAdapter = {
  needsAuth: false,

  async getOrders() {
    const orders = read();
    const photos = readPhotos();
    // Note log (0057) lives inline on each record in local mode.
    orders.forEach((o) => {
      o.noteLog = o.noteLog || [];
      (o.items || []).forEach((it) => {
        it.noteLog = it.noteLog || [];
        (it.materials || []).forEach((m) => { m.noteLog = m.noteLog || []; });
      });
    });
    orders.forEach((o) => o.items.forEach((it) => { if (!it.imageUrl && photos[it.name]) it.imageUrl = photos[it.name]; }));
    return orders;
  },

  // Shared manual order of the Orders tab (key "orders_manual") and the per-
  // department floor queues (keys "floor_shop" / "floor_cnc" / ...). Local mode
  // is single-machine, so these live in localStorage, one entry per key;
  // cross-tab sync rides the same BroadcastChannel.
  async getArrangement(key = "orders_manual") {
    try { return JSON.parse(localStorage.getItem(`mse_arr_${key}_v1`)) || []; } catch { return []; }
  },
  async setArrangement(ids, key = "orders_manual") {
    try { localStorage.setItem(`mse_arr_${key}_v1`, JSON.stringify(ids || [])); } catch { /* ignore */ }
    channel?.postMessage("changed");
  },

  // ---- Per-job floor notes (single-machine, localStorage) ----
  // Append-only, same as the hosted adapter: { itemId: [{ id, body, author, at }] }.
  // Local mode: close it in this browser, nobody to email.
  async closeFeedback(id, note) {
    let list = [];
    try { list = JSON.parse(localStorage.getItem("mse_feedback_v1")) || []; } catch { list = []; }
    const r = list.find((x) => x.id === id);
    if (r) { r.fixedAt = new Date().toISOString(); r.fixedNote = note; r.fixedBy = "Demo"; }
    try { localStorage.setItem("mse_feedback_v1", JSON.stringify(list)); } catch { /* ignore */ }
    return { ok: true, by: "Demo", emailed: false, why: "Local mode — nothing was emailed." };
  },

  async listFeedback() {
    let list = [];
    try { list = JSON.parse(localStorage.getItem("mse_feedback_v1")) || []; } catch { list = []; }
    return list.slice().reverse().map((r) => ({ ...r, fixedAt: r.fixedAt || null, author: r.author || null }));
  },

  // Local mode has nowhere to send it, so it goes in this browser and says so.
  async sendFeedback({ kind, body, urgent, context }) {
    const text = String(body || "").trim();
    if (!text) return { ok: false, error: "Nothing to send." };
    let list = [];
    try { list = JSON.parse(localStorage.getItem("mse_feedback_v1")) || []; } catch { list = []; }
    list.push({ id: uid(), kind, body: text, urgent: !!urgent, context: context || {}, at: new Date().toISOString() });
    try { localStorage.setItem("mse_feedback_v1", JSON.stringify(list)); } catch { /* ignore */ }
    return { ok: true, local: true };
  },

  // No wall monitors in local mode — nothing to be out of step with.
  async arrangementVisibleToFloor() {
    return true;
  },

  // No server here, so no mail. Skipped rather than failed: local mode isn't
  // broken, it just has nothing to send with.
  async notifyFloorNote() {
    return { ok: false, skipped: true };
  },

  async getFloorNotes() {
    let raw = {};
    try { raw = JSON.parse(localStorage.getItem("mse_floor_notes_v1")) || {}; } catch { raw = {}; }
    const m = {};
    // Older local data was one string per job; read it as a single note.
    Object.entries(raw).forEach(([id, v]) => {
      if (typeof v === "string") m[id] = v.trim() ? [{ id: `legacy-${id}`, body: v, author: null, at: null }] : [];
      else if (Array.isArray(v)) m[id] = v;
    });
    return m;
  },
  async addFloorNote(itemId, body) {
    const text = String(body || "").trim();
    if (!text) return null;
    const m = await this.getFloorNotes();
    const entry = { id: uid(), body: text, author: null, at: new Date().toISOString() };
    m[itemId] = [...(m[itemId] || []), entry];
    try { localStorage.setItem("mse_floor_notes_v1", JSON.stringify(m)); } catch { /* ignore */ }
    channel?.postMessage("changed");
    return entry;
  },

  // ---- CNC machine assignment (single-machine, localStorage) ----
  async getCncMachines() {
    try { return JSON.parse(localStorage.getItem("mse_cnc_machine_v1")) || {}; } catch { return {}; }
  },
  async setCncMachine(itemId, machine) {
    const m = await this.getCncMachines();
    if (machine) m[itemId] = machine; else delete m[itemId];
    try { localStorage.setItem("mse_cnc_machine_v1", JSON.stringify(m)); } catch { /* ignore */ }
    channel?.postMessage("changed");
  },

  // ---- CNC parts library (single-machine, localStorage) ----
  async getCncParts() {
    try { return JSON.parse(localStorage.getItem("mse_cnc_parts_v1")) || []; } catch { return []; }
  },
  async saveCncPart(p) {
    const list = await this.getCncParts();
    // A real unique id, not the clock: an import makes several parts in the
    // same millisecond, and clock ids made them overwrite each other.
    const id = p.id || uid();
    const rec = {
      id, sku: (p.sku || "").trim(), name: (p.name || "").trim(),
      steps: (p.steps || []).filter((s) => s && s.trim()),
      blueprintUrl: p.blueprintUrl || null, material: (p.material || "").trim(), notes: (p.notes || "").trim(),
      productNo: (p.productNo || "").trim(), programNo: (p.programNo || "").trim(),
      photos: cleanPhotos(p.photos), machine: p.machine || "", facts: cleanFacts(p.facts),
    };
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) list[i] = rec; else list.push(rec);
    try { localStorage.setItem("mse_cnc_parts_v1", JSON.stringify(list)); } catch { /* ignore */ }
    channel?.postMessage("changed");
    return id;
  },
  async deleteCncPart(id) {
    const list = (await this.getCncParts()).filter((x) => x.id !== id);
    try { localStorage.setItem("mse_cnc_parts_v1", JSON.stringify(list)); } catch { /* ignore */ }
    writeLS("mse_cnc_programs_v1", readLS("mse_cnc_programs_v1", []).filter((x) => x.partId !== id));
    channel?.postMessage("changed");
  },

  // ---- CNC program files + machine facts ----
  async getCncPrograms(partId) {
    return readLS("mse_cnc_programs_v1", []).filter((x) => x.partId === partId).sort((a, b) => b.createdAt - a.createdAt)
      .map((x) => ({ ...x, ai: x.info?.ai || null, review: x.info?.review || null, proof: x.info?.proof || null }));
  },
  async setCncProgramReview(id, review) {
    const list = readLS("mse_cnc_programs_v1", []);
    const r = list.find((x) => x.id === id);
    if (r) r.info = { ...(r.info || {}), review };
    writeLS("mse_cnc_programs_v1", list);
  },
  async addCncProgram({ partId, name, content: raw, note, ai }) {
    const content = cleanProgramText(raw).text;   // (a null character can't be stored)
    const list = readLS("mse_cnc_programs_v1", []);
    const id = uid();
    // +index so two files added in the same millisecond still sort in upload order
    list.push({ id, partId, name: name || "", content: content || "", note: note || "", info: { ...programInfo(content), ...(ai ? { ai } : null) }, status: "unproven", provenBy: "", provenAt: null, createdAt: Date.now() + list.length * 1e-3 });
    writeLS("mse_cnc_programs_v1", list);
    return id;
  },
  async getCncProgramIndex() {
    return readLS("mse_cnc_programs_v1", [])
      .map(({ content: _c, ...rest }) => ({ ...rest, info: rest.info || {} }))
      .sort((a, b) => b.createdAt - a.createdAt);
  },
  async cncProgramsReady() { return true; },
  async setCncProgramProven(id, proven, by, record = null) {
    const list = readLS("mse_cnc_programs_v1", []);
    const r = list.find((x) => x.id === id);
    if (r) Object.assign(r, proven ? { status: "proven", provenBy: by || "", provenAt: Date.now() } : { status: "unproven", provenBy: "", provenAt: null });
    if (r) { const info = { ...(r.info || {}) }; if (proven && record) info.proof = record; else if (!proven) delete info.proof; r.info = info; }
    writeLS("mse_cnc_programs_v1", list);
  },
  async deleteCncProgram(id) {
    writeLS("mse_cnc_programs_v1", readLS("mse_cnc_programs_v1", []).filter((x) => x.id !== id));
  },
  async getMachineFacts() {
    const raw = readLS("mse_cnc_machine_facts_v1", {});
    const out = {};
    for (const k of Object.keys(raw)) out[k] = cleanMachineFacts(raw[k]);
    return out;
  },
  async saveMachineFacts(machine, facts) {
    const all = readLS("mse_cnc_machine_facts_v1", {});
    all[machine] = cleanMachineFacts(facts);
    writeLS("mse_cnc_machine_facts_v1", all);
  },
  // ---- the CNC assistant's conversations ----
  async getCncChat(partId) {
    return readLS("mse_cnc_chat_v1", []).filter((x) => x.role !== "memory" && (x.partId || null) === (partId || null)).sort((a, b) => a.at - b.at);
  },
  async getCncMemory(partId) {
    return readLS("mse_cnc_chat_v1", []).filter((x) => x.role === "memory" && (!x.partId || x.partId === partId)).sort((a, b) => a.at - b.at);
  },
  async addCncChat({ partId, role, body, photos = [], author = "", meta = {} }) {
    const list = readLS("mse_cnc_chat_v1", []);
    const row = { id: uid(), partId: partId || null, role, body: body || "", photos, author: author || "", meta, at: Date.now() + list.length * 1e-3 };
    list.push(row);
    writeLS("mse_cnc_chat_v1", list);
    return row;
  },
  async deleteCncChat(id) {
    writeLS("mse_cnc_chat_v1", readLS("mse_cnc_chat_v1", []).filter((x) => x.id !== id));
  },

  async uploadBlueprint(_partId, file) {
    return await new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.readAsDataURL(file);
    });
  },

  subscribe(cb) {
    const onMsg = () => cb();
    channel?.addEventListener("message", onMsg);
    return () => channel?.removeEventListener("message", onMsg);
  },

  // Next order number — shared across orders AND custom work orders, so every
  // ticket in the shop has a unique sequential number.
  async nextOrderNo() {
    return String(nextNoFrom(read()));
  },

  async nextWorkOrderNo() {
    return String(nextWoNoFrom(readWO()));
  },

  // Shop purchases: their own sequence starting at 800000 (never borrows a
  // customer order / invoice / sales-order number).
  async nextPurchaseNo() {
    const nums = read().map((o) => parseInt(o.orderNo, 10)).filter((n) => !Number.isNaN(n) && n >= 800000);
    return String(nums.length ? Math.max(...nums) + 1 : 800000);
  },

  async createOrder({ orderNo, customer, contact, priority, source, willCall, fulfillmentMethod, dueDate, dueTime, items }) {
    const orders = read();
    orders.push({
      id: uid(),
      orderNo,
      customer,
      contact,
      receivedAt: Date.now(),
      priority: priority || "Normal",
      source: source || "phone",
      willCall: Boolean(willCall),
      fulfillmentMethod: fulfillmentMethod || null,
      dueDate: dueDate || null,
      dueTime: dueTime || null,
      completionDate: null,
      shipTo: null,
      shipVia: null,
      invoiced: false,
      invoiceNumber: null,
      fulfillment: null,
      fulfilledAt: null,
      location: null,
      trackingNumber: null,
      pickedUpAt: null,
      pickedUpBy: null,
      cancelledAt: null,
      cancelReason: null,
      items: items.map((it) => ({
        id: uid(),
        name: it.name,
        qty: String(it.qty ?? "").trim() || "1",
        dept: it.dept || "Shop",
        color: it.color || null,
        imageUrl: it.imageUrl || null,
        note: it.note || null,
        stage: "new",
        needsMaterial: false,
        materials: [],
        events: [{ id: uid(), kind: "created", from: null, to: "new", at: new Date().toISOString() }],
      })),
    });
    write(orders);
  },

  async createPurchase({ orderNo, dept, materials }) {
    const orders = read();
    orders.push({
      id: uid(),
      orderNo,
      customer: "Shop purchase",
      contact: "—",
      receivedAt: Date.now(),
      priority: "Normal",
      source: "purchase",
      willCall: false,
      dueDate: null,
      fulfillment: null,
      fulfilledAt: null,
      location: null,
      trackingNumber: null,
      pickedUpAt: null,
      pickedUpBy: null,
      cancelledAt: null,
      cancelReason: null,
      items: [{
        id: uid(),
        name: "Shop purchase",
        qty: "1",
        dept: dept || "Shop",
        color: null,
        imageUrl: null,
        note: null,
        stage: "awaiting",
        needsMaterial: true,
        materials: (materials || []).map((m) => ({
          id: uid(),
          name: m.name,
          amount: m.amount || null,
          ordered: false,
          received: false,
          orderedBy: null,
          vendor: null,
          contact: null,
          poNumber: null,
          orderedAt: null,
          expectedAt: null,
          note: m.note || null,
          forInventory: !!m.forInventory,
        })),
        events: [{ id: uid(), kind: "created", from: null, to: "awaiting", at: new Date().toISOString() }],
      }],
    });
    write(orders);
  },

  async triageItem(itemId, decision) {
    mutateItem(itemId, (it) => {
      it.stage = decision === "instock" ? "picklist" : "workorder";
      it.needsMaterial = false;
      it.materials = [];
    });
  },

  async addMaterials(itemId, rows) {
    mutateItem(itemId, (it) => {
      it.stage = "awaiting";
      it.needsMaterial = true;
      it.materials = rows.map((r) => ({
        id: uid(),
        name: r.name,
        amount: r.amount,
        ordered: false,
        received: false,
        orderedBy: null,
        vendor: null,
        contact: null,
        poNumber: null,
        orderedAt: null,
        expectedAt: null,
        note: null,
        forInventory: false,
      }));
    });
  },

  async getItemEvents(itemId) {
    for (const o of read()) {
      const it = o.items.find((x) => x.id === itemId);
      if (it) return it.events || [];
    }
    return [];
  },

  async finishItem(itemId) {
    mutateItem(itemId, (it) => {
      it.stage = "done";
    });
  },

  async updateItem(itemId, patch) {
    mutateItem(itemId, (it) => {
      if (patch.name !== undefined) it.name = patch.name;
      if (patch.qty !== undefined) it.qty = String(patch.qty ?? "").trim() || it.qty;
      if (patch.color !== undefined) it.color = patch.color || null;
      if (patch.dept !== undefined) it.dept = patch.dept;
      if (patch.completedBy !== undefined) it.completedBy = patch.completedBy || null;
      if (patch.imageUrl !== undefined) it.imageUrl = patch.imageUrl || null;
      if (patch.note !== undefined) {
        applyNoteStamp(it, it.note, patch.note, NOTE_KEYS);
        it.note = patch.note || null;
      }
      if (patch.inProgress !== undefined) it.inProgress = !!patch.inProgress;
    });
  },

  // Demo mode: no Storage — read the dropped file as a data URL and stash it.
  // Local mode has no object storage — a data URL is enough to see it work.
  // Local mode keeps its uploads as data URLs in memory only, so there is no
  // durable history to read back. Returning nothing simply hides Revert.
  async listPhotoHistory() { return []; },

  async uploadWorkOrderPhoto(woId, file) {
    return await new Promise((res) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.readAsDataURL(file);
    });
  },

  async uploadItemPhoto(itemId, file) {
    const url = await new Promise((res) => { const r = new FileReader(); r.onload = () => res(r.result); r.readAsDataURL(file); });
    let name = null;
    mutateItem(itemId, (it) => { it.imageUrl = url; name = it.name; });
    if (name) { const m = readPhotos(); m[name] = url; writePhotos(m); } // remember for the product
    return url;
  },

  // Undo a pick: send a finished item back to the pick list.
  async unpickItem(itemId) {
    mutateItem(itemId, (it) => { it.stage = "picklist"; });
  },

  // Move an item to any stage; clears the material flag so it leaves Purchasing.
  async moveItem(itemId, stage) {
    mutateItem(itemId, (it) => { it.stage = stage; it.needsMaterial = false; });
  },

  async markOrdered(materialId, details = {}) {
    mutateMaterial(materialId, (m) => {
      m.ordered = true;
      // NB: `amount` is the REQUESTED quantity and must survive being ordered —
      // what was actually bought goes in orderedQty. A brace-less `if` on it used
      // to sit here and swallowed the next line, so orderedBy was only written
      // when amount happened to be passed, which it never is: every local-mode
      // purchase silently lost who bought it.
      m.orderedBy = details.orderedBy || null;
      m.vendor = details.vendor || null;
      m.contact = details.contact || null;
      m.poNumber = details.poNumber || null;
      m.orderedQty = details.orderedQty ?? null;
      m.progress = null; m.progressAt = null; m.progressBy = null;
      m.orderedAt = details.orderedAt || new Date().toISOString();
      m.expectedAt = details.expectedAt || null;
      m.note = details.note || null;
    });
  },

  async setForInventory(materialId, forInventory) {
    mutateMaterial(materialId, (m) => { m.forInventory = !!forInventory; });
  },

  // First print wins — see the Supabase adapter and migration 0054. Written only
  // when it's still empty, so every later sheet from this order keeps that date.
  async markWorkOrderPrinted(orderId) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (!o) return null;
    if (!o.woPrintedAt) {
      o.woPrintedAt = new Date().toISOString();
      write(orders);
    }
    return o.woPrintedAt;
  },

  async setMaterialProgress(materialId, progress, meta = {}) {
    const { by = null, note, keepStamp = false } = meta || {};
    mutateMaterial(materialId, (m) => {
      m.progress = progress || null;
      // keepStamp: re-opening a flag to read or edit its note must not restamp
      // when it was requested, or "asked 3 days ago" silently becomes "just now".
      if (!(progress && keepStamp)) {
        m.progressAt = progress ? Date.now() : null;
        m.progressBy = progress ? by : null;
      }
      if (note !== undefined) {
        applyNoteStamp(m, m.note, note, NOTE_KEYS);
        m.note = note;
      }
    });
  },

  // See the Supabase adapter: purchase details without claiming it was bought.
  async updateMaterialFields(materialId, fields = {}) {
    mutateMaterial(materialId, (m) => {
      ["vendor", "contact", "poNumber", "expectedAt", "orderedQty"].forEach((k) => {
        if (fields[k] !== undefined && String(fields[k]).trim() !== "") m[k] = fields[k];
      });
    });
  },

  async unmarkOrdered(materialId) {
    // Keep vendor / PO / who so an accidental toggle doesn't lose the info.
    mutateMaterial(materialId, (m) => {
      m.ordered = false;
    });
  },

  // "Receive" / "have it": mark received; if the item was waiting and all of
  // its materials are now in, advance it into Work Order.
  async receiveMaterial(materialId, opts = {}) {
    mutateMaterial(materialId, (m, it) => {
      // Same rule as the hosted adapter: add this delivery to what had already
      // arrived, and only call the line received when that covers what was
      // ordered. A short one stays on the Purchasing list.
      const soFar = addAmounts(m.receivedQty, opts.qtyReceived);
      m.receivedQty = soFar || opts.qtyReceived || m.receivedQty || null;
      const short = soFar ? amountShort(m.orderedQty || m.amount, soFar) : null;
      m.received = !short;
      m.receivedAt = new Date().toISOString();
      // A second delivery's note must not erase the first one's.
      m.receivedNote = [m.receivedNote, opts.note].map((t) => String(t || "").trim()).filter(Boolean).join(" · ") || null;
      // Item leaves Purchasing once ALL its materials are in, moving to the
      // stage chosen in the receive popup (default Work Order).
      if (it.materials.every((x) => x.received)) {
        it.stage = opts.stage || "workorder";
        it.needsMaterial = false;
      }
    });
  },

  async setPriority(orderId, priority) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) o.priority = priority;
    write(orders);
  },

  async setDueDate(orderId, dueDate, dueTime) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) { o.dueDate = dueDate || null; o.dueTime = dueTime || null; }
    write(orders);
  },

  async setCompletionDate(orderId, completionDate) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) o.completionDate = completionDate || null;
    write(orders);
  },

  async setInvoiced(orderId, invoiced, invoiceNumber) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) { o.invoiced = !!invoiced; o.invoiceNumber = invoiceNumber || null; }
    write(orders);
  },

  async setFulfillmentMethod(orderId, method) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) o.fulfillmentMethod = method || null;
    write(orders);
  },

  // Append-only: a note is locked once made. Adding to it means adding another.
  async addNote(subjectType, subjectId, body, meta = {}) {
    const text = String(body || "").trim();
    if (!text) return null;
    const entry = {
      id: uid(), body: text,
      author: meta.author !== undefined ? meta.author : null,
      at: meta.at !== undefined ? meta.at : new Date().toISOString(),
    };
    const orders = read();
    const push = (rec, mirrorKey) => { rec.noteLog = rec.noteLog || []; rec.noteLog.push(entry); rec[mirrorKey] = text; };
    outer: for (const o of orders) {
      if (subjectType === "order" && o.id === subjectId) { push(o, "notes"); break; }
      for (const it of o.items || []) {
        if (subjectType === "item" && it.id === subjectId) { push(it, "note"); break outer; }
        for (const m of it.materials || []) {
          if (subjectType === "material" && m.id === subjectId) { push(m, "note"); break outer; }
        }
      }
    }
    write(orders);
    return entry;
  },

  async setOrderNotes(orderId, notes) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) {
      applyNoteStamp(o, o.notes, notes, ORDER_NOTE_KEYS);
      o.notes = notes || null;
    }
    write(orders);
  },

  async setLocation(orderId, location) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) o.location = location || null;
    write(orders);
  },

  // Pull a partially-fulfilled order back off Will Call / Shipping. Clears the
  // order-level fulfillment; keeps fulfilledQty intact. With a stage, the
  // not-fully-out items move there; without one, the order returns to Orders.
  async reopenOrder(orderId, stage = null) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) {
      o.fulfillment = null;
      o.fulfilledAt = null;
      o.location = null;
      if (stage) {
        const numQty = (q) => Math.max(parseInt(q, 10) || 1, 1);
        (o.items || []).forEach((it) => { if ((it.fulfilledQty || 0) < numQty(it.qty)) it.stage = stage; });
      }
    }
    write(orders);
  },

  // Close out a completed order: method is 'willcall' or 'shipping', plus a
  // free-text location. Moves it into the matching top tab.
  async fulfillOrder(orderId, method, location) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) {
      o.fulfillment = method;
      o.location = location;
      o.fulfilledAt = new Date().toISOString();
    }
    write(orders);
  },

  // Shipping stage 2: record the carrier tracking number (it's out the door).
  async markShipped(orderId, { tracking, carrier, notes } = {}) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) { o.trackingNumber = tracking; o.carrier = carrier || null; o.shipNotes = notes || null; }
    write(orders);
  },

  async recordFulfillment(orderId, { kind, person, carrier, tracking, note, lines }) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (!o) return;
    o.fulfillments = o.fulfillments || [];
    o.fulfillments.push({ id: uid(), kind, person: person || null, carrier: carrier || null, trackingNumber: tracking || null, note: note || null, lines: lines || [], at: new Date().toISOString() });
    (lines || []).forEach((ln) => { const it = o.items.find((i) => i.id === ln.itemId); if (it) it.fulfilledQty = (it.fulfilledQty || 0) + (parseInt(ln.qty, 10) || 0); });
    const allOut = o.items.every((it) => (it.fulfilledQty || 0) >= Math.max(parseInt(it.qty, 10) || 1, 1));
    if (allOut) {
      o.items.forEach((it) => { it.stage = "done"; }); // route to Completed even if recorded from the order view
      o.fulfilledAt = o.fulfilledAt || new Date().toISOString();
      if (kind === "pickup") { o.pickedUpAt = new Date().toISOString(); o.pickedUpBy = person || null; o.fulfillment = "willcall"; }
      else { o.trackingNumber = tracking || o.trackingNumber || "shipped"; o.shippedAt = new Date().toISOString(); o.fulfillment = "shipping"; }
    }
    write(orders);
  },

  // Will Call pickup: record who collected it and when.
  async markPickedUp(orderId, by) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) { o.pickedUpAt = new Date().toISOString(); o.pickedUpBy = by || null; }
    write(orders);
  },

  // Cancel an order — mark it cancelled (with a reason) but keep the record.
  async cancelOrder(orderId, reason) {
    const orders = read();
    const o = orders.find((x) => x.id === orderId);
    if (o) { o.cancelledAt = new Date().toISOString(); o.cancelReason = reason || null; }
    write(orders);
  },

  // Hard delete (no longer used by the UI; kept for admin/cleanup).
  async deleteOrder(orderId) {
    write(read().filter((o) => o.id !== orderId));
  },

  // ---- custom work orders (Work Order tab) ----
  async getWorkOrders() {
    const list = readWO();
    // Backfill order numbers for any legacy records that predate numbering.
    const missing = list.filter((w) => !w.orderNo);
    if (missing.length) {
      let n = nextWoNoFrom(list);
      missing.sort((a, b) => a.createdAt - b.createdAt).forEach((w) => { w.orderNo = String(n++); });
      writeWO(list);
    }
    return list;
  },

  async createWorkOrder({ type, title, fields, orderNo, station }) {
    const list = readWO();
    const id = uid();
    const no = orderNo || String(nextWoNoFrom(list));
    list.unshift({ id, orderNo: no, type, title: title || "", fields: fields || {}, station: station || "", done: false, createdAt: Date.now() });
    writeWO(list);
    return id;
  },

  async markWorkOrderDone(id, done = true) {
    const list = readWO();
    const w = list.find((x) => x.id === id);
    if (w) w.done = !!done;
    writeWO(list);
  },

  async updateWorkOrder(id, { title, fields, type, station }) {
    const list = readWO();
    const w = list.find((x) => x.id === id);
    if (w) {
      if (title !== undefined) w.title = title;
      if (fields !== undefined) w.fields = fields;
      if (type !== undefined) w.type = type;   // the department that makes it
      if (station !== undefined) w.station = station || "";  // which bench/person in it
    }
    writeWO(list);
  },

  // ---- repair tickets (Repairs tab) ----
  async getRepairs() {
    return readRepairs().sort((a, b) => b.createdAt - a.createdAt);
  },
  async createRepair({ fields, status }) {
    const list = readRepairs();
    const id = uid();
    list.push({ id, status: status || "open", fields: fields || {}, createdAt: Date.now(), updatedAt: Date.now() });
    writeRepairs(list);
    return id;
  },
  async updateRepair(id, { fields, status }) {
    const list = readRepairs();
    const r = list.find((x) => x.id === id);
    if (r) {
      if (fields !== undefined) r.fields = fields || {};
      if (status !== undefined) r.status = status;
      r.updatedAt = Date.now();
    }
    writeRepairs(list);
  },
  async deleteRepair(id) {
    writeRepairs(readRepairs().filter((x) => x.id !== id));
  },
  subscribeRepairs(cb) {
    return this.subscribe(cb);
  },

  // ---- low-stock notices (Inventory tab) ----
  async getStockNotices() {
    return readSN().sort((a, b) => b.createdAt - a.createdAt);
  },

  async createStockNotice({ name, qtyOnHand, dept, reportedBy, note }) {
    const list = readSN();
    list.push({
      id: uid(),
      name: String(name || "").trim(),
      qtyOnHand: qtyOnHand || "",
      dept: dept || "Shop",
      reportedBy: reportedBy || "",
      note: note || "",
      status: "open",
      workOrderNo: null,
      handledBy: null,
      handledAt: null,
      createdAt: Date.now(),
    });
    writeSN(list);
  },

  async setStockNoticeHandled(id, handled = true, { by, workOrderNo } = {}) {
    const list = readSN();
    const n = list.find((x) => x.id === id);
    if (n) {
      n.status = handled ? "handled" : "open";
      n.handledAt = handled ? Date.now() : null;
      n.handledBy = handled ? by || null : null;
      if (handled && workOrderNo) n.workOrderNo = String(workOrderNo);
    }
    writeSN(list);
  },

  async deleteStockNotice(id) {
    writeSN(readSN().filter((x) => x.id !== id));
  },

  // ---- costing / margins ----
  async getProductCatalog() {
    const tally = new Map();
    const units = new Map();
    read().forEach((o) => (o.items || []).forEach((it) => {
      const n = (it.name || "").trim();
      if (!n) return;
      if (!tally.has(n)) tally.set(n, {});
      const t = tally.get(n);
      if (it.dept) t[it.dept] = (t[it.dept] || 0) + 1;
      const q = parseFloat(String(it.qty ?? "1"));
      units.set(n, (units.get(n) || 0) + (Number.isFinite(q) && q > 0 ? q : 1));
    }));
    return [...tally.entries()].map(([name, t]) => ({
      name,
      dept: Object.entries(t).sort((a, b) => b[1] - a[1])[0]?.[0] || "Shop",
      units: units.get(name) || 0,
    }));
  },

  async getCosting() {
    return {
      inputs: readCost("inputs"),
      products: readCost("products"),
      lines: readCost("lines"),
      settings: readLS("mse_cost_settings_v1", null),
      pricingReady: true,
    };
  },
  async setProductPricing(id, { discount, discountKind, wastePct }) {
    const num = (v) => (v === "" || v == null ? null : Number(v));
    const list = readCost("products");
    const p = list.find((x) => x.id === id);
    if (p) Object.assign(p, { discount: num(discount), discountKind: discountKind === "amt" ? "amt" : "pct", wastePct: num(wastePct) });
    writeCost("products", list);
  },
  async saveCostingSettings(s) {
    writeLS("mse_cost_settings_v1", { overheadPct: Number(s.overheadPct) || 0, feePct: Number(s.feePct) || 0, targetMargin: Number(s.targetMargin) || 0 });
  },

  async saveCostInput(p) {
    const list = readCost("inputs");
    const id = p.id || uid();
    const row = {
      id, kind: p.kind || "material", name: (p.name || "").trim(), unit: p.unit || "each",
      unitPrice: Number(p.unitPrice) || 0, vendor: p.vendor || "", sku: p.sku || "", note: p.note || "",
      priceUpdatedAt: p.id && !p.priceChanged
        ? (list.find((x) => x.id === p.id) || {}).priceUpdatedAt || Date.now()
        : Date.now(),
    };
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) list[i] = row; else list.push(row);
    writeCost("inputs", list);
    return id;
  },

  async deleteCostInput(id) {
    writeCost("inputs", readCost("inputs").filter((x) => x.id !== id));
  },

  async ensureProductCost(name) {
    const clean = (name || "").trim();
    const list = readCost("products");
    const found = list.find((x) => x.name === clean);
    if (found) return found.id;
    const id = uid();
    list.push({ id, name: clean, sku: "", sellPrice: null, note: "" });
    writeCost("products", list);
    return id;
  },

  async setProductSellPrice(id, sellPrice) {
    const list = readCost("products");
    const p = list.find((x) => x.id === id);
    if (p) p.sellPrice = sellPrice === "" || sellPrice == null ? null : Number(sellPrice);
    writeCost("products", list);
  },

  async saveCostLine(l) {
    const list = readCost("lines");
    const id = l.id || uid();
    const row = { id, productId: l.productId, inputId: l.inputId || null, qty: Number(l.qty) || 0, note: l.note || "", position: l.position || 0 };
    const i = list.findIndex((x) => x.id === id);
    if (i >= 0) list[i] = row; else list.push(row);
    writeCost("lines", list);
    return id;
  },

  async deleteCostLine(id) {
    writeCost("lines", readCost("lines").filter((x) => x.id !== id));
  },
};
