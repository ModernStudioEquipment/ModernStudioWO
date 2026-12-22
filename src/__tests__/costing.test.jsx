import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, act } from "@testing-library/react";
import React from "react";
import Costing from "../components/Costing.jsx";
import { useCosting } from "../hooks/useCosting.js";
import { db } from "../lib/db.js";

// The margins screen, on the demo's own storage: cost a product, price it,
// give it a discount, and watch the margin follow.
function Harness() {
  const costing = useCosting(true);
  return <Costing costing={costing} productNames={[{ name: "Bracket", dept: "Shop", units: 12 }]} onClose={() => {}} />;
}

beforeEach(() => localStorage.clear());

async function setUp() {
  const steel = await db.saveCostInput({ kind: "material", name: "Steel", unit: "ft", unitPrice: 4 });
  const weld = await db.saveCostInput({ kind: "labor", name: "Welding", unit: "hr", unitPrice: 40 });
  const id = await db.ensureProductCost("Bracket");
  await db.saveCostLine({ productId: id, inputId: steel, qty: 10, position: 1 });   // $40
  await db.saveCostLine({ productId: id, inputId: weld, qty: 0.5, position: 2 });   // $20
  await db.setProductSellPrice(id, 100);
  return id;
}

describe("the margins screen", () => {
  it("a discount on a product comes off what the customer pays, and the margin follows", async () => {
    const id = await setUp();
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: /Products/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Bracket/ }));
    const breakdown = await screen.findByTestId("breakdown");
    expect(breakdown.textContent).toMatch(/Customer pays\$100\.00/);
    expect(breakdown.textContent).toMatch(/Profit\$40\.00/);
    expect(breakdown.textContent).toMatch(/Margin 40\.0%/);

    fireEvent.change(screen.getByLabelText("Discount"), { target: { value: "10" } });
    await act(async () => { fireEvent.blur(screen.getByLabelText("Discount")); });
    await waitFor(() => expect(screen.getByTestId("breakdown").textContent).toMatch(/Discount \(10\.0%\)- \$10\.00/));
    expect(screen.getByTestId("breakdown").textContent).toMatch(/Customer pays\$90\.00/);
    expect(screen.getByTestId("breakdown").textContent).toMatch(/Margin 33\.3%/);
    expect(screen.getByText(/This discount takes the margin from 40\.0% to 33\.3%/)).toBeTruthy();
    expect(screen.getByText(/Saved/)).toBeTruthy();
    // kept with the product
    const p = (await db.getCosting()).products.find((x) => x.id === id);
    expect(p).toMatchObject({ discount: 10, discountKind: "pct" });

    // the same as dollars off
    fireEvent.change(screen.getByLabelText("Discount"), { target: { value: "15" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Discount in dollars" })); });
    await waitFor(() => expect(screen.getByTestId("breakdown").textContent).toMatch(/Customer pays\$85\.00/));
  });

  it("the shop settings change every margin, and the target says what to charge", async () => {
    await setUp();
    render(<Harness />);
    fireEvent.click(await screen.findByRole("button", { name: /Pricing settings/ }));
    fireEvent.change(screen.getByLabelText("Target margin"), { target: { value: "50" } });
    fireEvent.change(screen.getByLabelText("Shop overhead"), { target: { value: "10" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: /Save settings/ })); });
    expect(await screen.findByText("Saved for everyone")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Products/ }));
    fireEvent.click(await screen.findByRole("button", { name: /Bracket/ }));
    const b = await screen.findByTestId("breakdown");
    expect(b.textContent).toMatch(/Shop overhead \(10% of direct cost\)- \$6\.00/);
    expect(b.textContent).toMatch(/Margin 34\.0%/);                         // (100 - 66) / 100
    expect(screen.getByText(/list it at/).textContent).toMatch(/\$132\.00/);  // 66 / (1 - 0.5)
  });

  it("the overview is honest about averages: typical and by sales", async () => {
    await setUp();
    render(<Harness />);
    expect(await screen.findByText("Typical margin")).toBeTruthy();
    expect(screen.getByText("Margin by sales")).toBeTruthy();
    await waitFor(() => expect(screen.getAllByText("40.0%").length).toBeGreaterThanOrEqual(2));
  });
});
