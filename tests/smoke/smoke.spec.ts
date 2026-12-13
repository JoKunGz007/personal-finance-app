import { expect, test, type Page } from "@playwright/test";
import { formatThb } from "../../lib/money";
import { containerReachable, ownerId, psql, resetOwnerImportSurface } from "../helpers/local-owner";

// Smoke suite: the four things that must work for the app to be usable at all.
// Runs against the local Supabase stack with the synthetic owner from supabase/seed.sql.
// Run it with: pnpm test:smoke
//
// No account is created here, so the cleanup is given one id that never exists.
const NO_TEST_ACCOUNTS = ["00000000-0000-4000-8000-000000000000"];

// Locally a missing stack skips the suite. In CI it must fail instead: four skipped tests
// would leave the run green while nothing was tested.
const stackUp = containerReachable();
if (process.env.CI && !stackUp) throw new Error("CI: the local Supabase database container is not reachable.");
test.skip(!stackUp, "The local Supabase stack is not running; run `pnpm supabase:start`.");

// Every test starts from an owner with no cash payments, so the totals below are predictable.
test.beforeEach(() => {
  const cleaned = resetOwnerImportSurface(ownerId(), NO_TEST_ACCOUNTS);
  expect(cleaned.ok, `cleanup failed: ${cleaned.output}`).toBe(true);
});

test.afterAll(() => {
  const cleaned = resetOwnerImportSurface(ownerId(), NO_TEST_ACCOUNTS);
  expect(cleaned.ok, `teardown failed: ${cleaned.output}`).toBe(true);
});

// The "Dev sign-in" button only exists in a build made with NEXT_PUBLIC_ALLOW_DEV_OWNER_SESSION=1.
// It signs in the synthetic owner with a one-time code, the same strength as the real sign-in.
async function signIn(page: Page) {
  await page.goto("/ledger");
  await page.getByRole("button", { name: "Dev sign-in" }).click();
  await expect(page.locator(".session-state")).toContainText("aal2", { timeout: 30_000 });
}

// The ledger loads by itself; its button reads "Reload" once the rows have arrived.
async function waitForLedger(page: Page) {
  await expect(page.locator("section.ledger-band").getByRole("button", { name: "Reload" }))
    .toBeVisible({ timeout: 30_000 });
}

function withdrawalsTotal(page: Page) {
  return page.locator(".ledger-strip div", { has: page.locator("dt", { hasText: "Withdrawals" }) }).locator("dd");
}

async function recordCashPayment(page: Page, amount: string) {
  const cash = page.locator("section.cash-bench");
  // The form stays open after a payment, so the opening button is only there the first time.
  const openForm = cash.getByRole("button", { name: "Record a payment" });
  if (await openForm.isVisible()) await openForm.click();
  await cash.getByLabel("Amount (THB)").fill(amount);
  await cash.getByLabel("Date", { exact: true }).fill("2026-01-09");
  await cash.getByLabel("Counterparty (optional)").fill("Smoke test stall");
  await cash.getByRole("button", { name: "Record this payment" }).click();
  await expect(cash.getByText(/cannot be deleted/)).toBeVisible({ timeout: 15_000 });
}

test("the ledger page loads and asks a visitor to sign in", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveURL(/\/ledger$/u);
  await expect(page.locator("section.ledger-band").getByText("Sign in to read the ledger.")).toBeVisible();
});

test("the server refuses ledger data to someone who is not signed in", async ({ request }) => {
  const response = await request.get("/api/v1/cash");
  expect(response.status()).toBe(401);
});

test("a recorded cash payment shows up as a row in the ledger", async ({ page }) => {
  await signIn(page);
  await waitForLedger(page);
  await recordCashPayment(page, "250.00");

  const row = page.locator("section.ledger-band tr.cash-row");
  await expect(row).toHaveCount(1, { timeout: 30_000 });
  await expect(row.locator('td[data-label="Movement"]')).toHaveText(formatThb("-25000"));
  // And it really was saved, not only drawn on the page.
  expect(psql(`select count(*) from public.cash_entries where owner_id = '${ownerId()}';`).output.trim()).toBe("1");
});

test("the withdrawals total goes down by exactly the payment", async ({ page }) => {
  await signIn(page);
  await waitForLedger(page);
  await expect(withdrawalsTotal(page)).toHaveText(formatThb("0"));

  await recordCashPayment(page, "250.00");
  await expect(withdrawalsTotal(page)).toHaveText(formatThb("-25000"), { timeout: 30_000 });

  await recordCashPayment(page, "99.50");
  await expect(withdrawalsTotal(page)).toHaveText(formatThb("-34950"), { timeout: 30_000 });
});
