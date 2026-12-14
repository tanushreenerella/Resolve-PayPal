import { expect, test } from "@playwright/test";

const fixtureKey = "rslv_ui_test_fixture_key_not_a_real_secret";

test("a synced app order is visible in Orders and can open a case on demand", async ({ page, request }) => {
  const response = await request.post("http://127.0.0.1:8011/commerce/orders/register", {
    headers: { Authorization: "Bearer " + fixtureKey },
    data: {
      source: "browser-catalog", order_reference: "WEB-ORDERS-4201", revision: 1,
      order_status: "paid", payment: { status: "completed", captured_amount: "28.00",
        refunded_amount: "0.00", paypal_order_id: "ORDERSUI4201", paypal_capture_id: "CAPTUREUI4201" },
      items: [{ product_id: "trail-kettle", name: "Trail Kettle", quantity: 1, unit_amount: "28.00" }],
    },
  });
  expect(response.status()).toBe(200);
  expect((await response.json()).case_id).toBeNull();

  await page.goto("/workspace/orders");
  await expect(page).toHaveURL(/\/login/);
  await page.getByLabel("Resolve access key").fill(fixtureKey);
  await page.getByRole("button", { name: "Sign in with access key" }).click();
  await expect(page.getByRole("heading", { name: "Resolution workspace" })).toBeVisible();
  await expect(page.getByRole("button", { name: /WEB-ORDERS-4201/ })).toHaveCount(0);

  await page.getByRole("link", { name: "Orders", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders", exact: true })).toBeVisible();
  await page.getByLabel("Search orders").fill("CAPTUREUI4201");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  await expect(page.getByText("1–1 of 1 orders")).toBeVisible();
  await page.getByRole("button", { name: /WEB-ORDERS-4201/ }).click();
  const details = page.getByRole("region", { name: "Order details" });
  await expect(details.getByText("Trail Kettle")).toBeVisible();
  await expect(details.getByText("CAPTUREUI4201")).toBeVisible();
  await details.getByRole("button", { name: "Create resolution case" }).click();
  const link = details.getByRole("link", { name: "Open case" });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page).toHaveURL(/\/workspace\?case=[0-9a-f-]{36}/);
  await expect(page.getByRole("heading", { name: "Connected order", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /WEB-ORDERS-4201/ })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Orders", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Orders", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: /WEB-ORDERS-4201/ })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

test("New Case can open a checkout-linked case without creating a duplicate", async ({ page, request }) => {
  const synced = await request.post("http://127.0.0.1:8011/commerce/orders/sync", {
    headers: { Authorization: "Bearer " + fixtureKey },
    data: {
      source: "case-picker-store", order_reference: "PICKER-ORDER-42", revision: 1,
      order_status: "paid", payment: { status: "completed", captured_amount: "32.00",
        refunded_amount: "0.00", paypal_order_id: "PICKERORDER42", paypal_capture_id: "PICKERCAPTURE42" },
    },
  });
  expect(synced.status()).toBe(200);
  expect((await synced.json()).case_id).toBeTruthy();

  await page.goto("/login");
  await page.getByLabel("Resolve access key").fill(fixtureKey);
  await page.getByRole("button", { name: "Sign in with access key" }).click();
  await expect(page.getByRole("heading", { name: "Resolution workspace" })).toBeVisible();
  const before = await page.request.get("/api/resolve/resolution-cases?limit=100").then(response => response.json());

  await page.getByRole("button", { name: "New case", exact: true }).first().click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Payment record").selectOption("existing");
  const order = dialog.locator('select[aria-label="Checkout order"]');
  await expect(order).toContainText("PICKER-ORDER-42");
  const orderOption = await order.locator("option").filter({ hasText: "PICKER-ORDER-42" }).getAttribute("value");
  await order.selectOption(orderOption!);
  await expect(dialog.getByLabel("PayPal order ID")).toHaveValue("PICKERORDER42");
  await expect(dialog.getByLabel("PayPal capture ID")).toHaveValue("PICKERCAPTURE42");
  await expect(dialog.getByLabel("Captured amount")).toHaveValue("$32.00");
  expect(await dialog.getByLabel("Case title").evaluate((input: HTMLInputElement) => input.required)).toBe(false);
  await dialog.getByRole("button", { name: "Create case", exact: true }).click();

  await expect(page.getByRole("heading", { name: "Connected order", exact: true })).toBeVisible();
  expect(page.url()).toContain("/workspace");
  const after = await page.request.get("/api/resolve/resolution-cases?limit=100").then(response => response.json());
  expect(after.total).toBe(before.total);
});
