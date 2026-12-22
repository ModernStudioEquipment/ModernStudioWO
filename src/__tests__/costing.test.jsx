import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act, cleanup } from "@testing-library/react";
import React from "react";
import Costing from "../components/Costing.jsx";
import { useCosting } from "../hooks/useCosting.js";
import { db } from "../lib/db.js";

// The margins screen, on the demo's own storage: cost a product, price it,
// give it a discount, and watch the margin follow.
function Harness() {
  const costing = useCosting(true);
  return <Costing costing={costing} productNames={[{ name: "Bracket", dept: "Shop", units: 12 }, { name: "Cart", dept: "Shop", units: 3 }]} onClose={() => {}} />;
}

beforeEach(() => { localStorage.clear(); sessionStorage.clear(); });

async function setUp() {
  const steel = await db.saveCostInput({ kind: "material", name: "Steel", unit: "ft", unitPrice: 4 });
  const weld = await db.saveCostInput({ kind: "labor", name: "Welding", unit: "hr", unitPrice: 40 });
  const id = await db.ensureProductCost("Bracket");
  await db.saveCostLine({ productId: id, inputId: steel, qty: 10, position: 1 });   // $40
  await db.saveCostLine({ productId: id, inputId: weld, qty: 0.5, position: 2 });   // $20
  await db.setProductSellPrice(id, 100);
  return id;
}
const breakdown = () => screen.getByTestId("breakdown").textContent;
const openBracket = async () => fireEvent.click(await screen.findByRole("button", { name: /^Bracket/ }));

describe("the margins screen", () => {
  it("a discount on a product comes off what the customer pays, and the margin follows", async () => {
    const id = await setUp();
    render(<Harness />);
    await openBracket();
    await screen.findByTestId("breakdown");
    expect(breakdown()).toMatch(/Price\$100\.00/);
    expect(breakdown()).toMatch(/Profit\$40\.00/);
    expect(breakdown()).toMatch(/Margin 40\.0%/);

    fireEvent.change(screen.getByLabelText("Discount"), { target: { value: "10" } });
    await act(async () => { fireEvent.blur(screen.getByLabelText("Discount")); });
    await waitFor(() => expect(breakdown()).toMatch(/Discount \(10\.0%\)- \$10\.00/));
    expect(breakdown()).toMatch(/Customer pays\$90\.00/);
    expect(breakdown()).toMatch(/Margin 33\.3%/);
    expect(document.body.textContent).toMatch(/The discount takes the margin from 40\.0% to 33\.3%/);
    expect(screen.getByText(/Saved/)).toBeTruthy();
    expect((await db.getCosting()).products.find((x) => x.id === id)).toMatchObject({ discount: 10, discountKind: "pct" });

    // the same as dollars off
    fireEvent.change(screen.getByLabelText("Discount"), { target: { value: "15" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Discount in dollars" })); });
    await waitFor(() => expect(breakdown()).toMatch(/Customer pays\$85\.00/));
  });

  it("a negative price is refused, and a quantity changed elsewhere shows its new value", async () => {
    const id = await setUp();
    render(<Harness />);
    await openBracket();
    await screen.findByTestId("breakdown");
    fireEvent.change(screen.getByLabelText("Price"), { target: { value: "-20" } });
    await act(async () => { fireEvent.blur(screen.getByLabelText("Price")); });
    await waitFor(async () => expect((await db.getCosting()).products.find((x) => x.id === id).sellPrice).toBe(0));
    const line = (await db.getCosting()).lines.find((l) => l.qty === 10);
    // someone else changes it, in another tab (which tells this one, as the demo does)
    await act(async () => {
      await db.saveCostLine({ ...line, qty: 12 });
      const other = new BroadcastChannel("mse_orders");
      other.postMessage("changed");
      other.close();
    });
    await waitFor(() => expect(screen.getByLabelText("How much Steel per product").value).toBe("12"));
  });

  it("the shop settings change every margin, and pricing help says what to charge", async () => {
    await setUp();
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: /Settings/ }));
    fireEvent.change(screen.getByLabelText("Target margin"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Shop overhead"), { target: { value: "10" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Save settings/ })); });
    expect(await screen.findByText("Saved for everyone")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Products/ }));
    await openBracket();
    await screen.findByTestId("breakdown");
    expect(breakdown()).toMatch(/Shop overhead \(10%\)- \$6\.00/);
    expect(breakdown()).toMatch(/Margin 34\.0%/);                                // (100 - 66) / 100
    expect(document.body.textContent).toMatch(/To make your 50% target, price it at \$132\.00/);   // 66 / (1 - 0.5)
  });

  it("the summary on top: typical margin, under target, and how many are costed", async () => {
    await setUp();
    render(<Harness />);
    expect(await screen.findByText("Typical margin")).toBeTruthy();
    await waitFor(() => expect(screen.getByText(/Margin by sales: 40\.0%/)).toBeTruthy());
    expect(screen.getByText("Under your 25% target")).toBeTruthy();
    expect(document.body.textContent).toMatch(/Costed1 of 2/);
  });

  it("a refresh comes back to the same product", async () => {
    await setUp();
    render(<Harness />);
    await openBracket();
    await screen.findByTestId("breakdown");
    cleanup();                       // the page goes away, as on a refresh
    render(<Harness />);
    expect(await screen.findByTestId("breakdown")).toBeTruthy();
    expect(screen.getByRole("button", { name: /All products/ })).toBeTruthy();
  });

  it("three numbered steps, ticked as they're done, and one tap uses the price that hits the target", async () => {
    const sew = await db.saveCostInput({ kind: "labor", name: "Sewing", unit: "Hr", unitPrice: 4.5 });
    const id = await db.ensureProductCost("**Light-Weight** Cover");
    await db.saveCostLine({ productId: id, inputId: sew, qty: 1, position: 1 });
    function Two() {
      const costing = useCosting(true);
      return <Costing costing={costing} productNames={[{ name: "**Light-Weight** Cover", dept: "Sewing", units: 4 }]} onClose={() => {}} />;
    }
    render(<Two />);
    fireEvent.click(await screen.findByRole("button", { name: /^Light-Weight Cover/ }));   // shown without the stars
    const step = (n) => screen.getByRole("region", { name: new RegExp(`^Step ${n}`) });
    await waitFor(() => expect(step(1)).toBeTruthy());
    expect(step(1).querySelector("svg")).toBeTruthy();                   // 1 is done: it has a tick, not a number
    expect(step(2).textContent).toMatch(/^2Price it/);                   // 2 isn't yet
    expect(step(3).textContent).toMatch(/Give it a price in step 2/);
    expect(step(2).textContent).toMatch(/To make your 25% target, price it at \$6\.00/);   // 4.50 / 0.75
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Use \$6\.00/ })); });
    await waitFor(() => expect(screen.getByTestId("breakdown").textContent).toMatch(/Profit\$1\.50/));
    expect((await db.getCosting()).products.find((x) => x.id === id).sellPrice).toBe(6);
    expect(screen.queryByRole("button", { name: /Use \$/ })).toBeNull();   // on target now: no suggestion
  });

  it("a new material, labor rate or cost can be made right on a product, and it's added to it", async () => {
    const id = await setUp();
    render(<Harness />);
    await openBracket();
    await screen.findByTestId("breakdown");
    fireEvent.click(screen.getByRole("button", { name: /New other/ }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toMatch(/New cost for Bracket/);
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Shipping box" } });
    fireEvent.change(screen.getByLabelText("Price per unit"), { target: { value: "3.25" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /^Save$/ })); });
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(screen.getByLabelText("How much Shipping box per product")).toBeTruthy());
    const data = await db.getCosting();
    const box = data.inputs.find((i) => i.name === "Shipping box");
    expect(box).toMatchObject({ kind: "other", unitPrice: 3.25 });                          // kept for other products too
    expect(data.lines.filter((l) => l.productId === id).map((l) => l.inputId)).toContain(box.id);   // and on this one
    await waitFor(() => expect(breakdown()).toMatch(/Other- \$3\.25/));
  });
});
