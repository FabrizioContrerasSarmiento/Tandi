import { chromium } from "playwright";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

const origin = process.env.TEST_ORIGIN || "http://localhost:3000";
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM_PATH,
});
const run = randomUUID().slice(0, 8);
const item = "Test " + run;
const button = (p, name) =>
  p.getByRole("button", { name, exact: true }).first().click();
const fill = (p, name, value) =>
  p
    .locator('input[name="' + name + '"],textarea[name="' + name + '"]')
    .fill(value);
const errors = [];
async function account(name, width) {
  const page = await browser.newPage({ viewport: { width, height: 900 } });
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("response", (r) => {
    if (r.status() >= 400) errors.push(r.url() + " " + r.status());
  });
  await page.goto(origin);
  await page.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  await page.waitForLoadState("networkidle");
  assert(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  if (process.env.SCREEN_DIR)
    await page.screenshot({
      path: process.env.SCREEN_DIR + "/" + name + ".png",
    });
  await button(page, "Sign in");
  await button(page, "New to Tandi? Create account");
  await fill(page, "name", name);
  await fill(page, "email", name + run + "@example.com");
  await fill(page, "password", randomUUID());
  await button(page, "Create account");
  await page.getByRole("button", { name: "Sign out" }).waitFor();
  return page;
}
try {
  const buyer = await account("Buyer", 1400);
  const seller = await account("Seller", 375);
  await button(buyer, "Post a request");
  await fill(buyer, "title", item);
  await fill(buyer, "budget", "500.15");
  await fill(buyer, "location", "CABA");
  await fill(buyer, "description", "16 GB RAM");
  await button(buyer, "Publish request");
  await buyer.getByText("Waiting for the first offer.").waitFor();
  await button(seller, "Explore requests");
  await seller.getByRole("searchbox").fill(item);
  await seller
    .locator("article")
    .filter({ hasText: item })
    .getByRole("button")
    .click();
  await fill(seller, "price", "451.20");
  await fill(seller, "terms", "Pickup tomorrow");
  await button(seller, "Submit offer");
  await seller.getByText("Offer saved to My activity.").waitFor();
  await buyer
    .locator("dialog")
    .getByRole("button", { name: "Refresh" })
    .click();
  await button(buyer, "Review offer");
  await button(buyer, "Accept offer");
  await buyer.getByText("Private messages").waitFor();
  await fill(buyer, "body", "Tomorrow works for me");
  await button(buyer, "Send message");
  await buyer.getByText("Tomorrow works for me").waitFor();
  await seller.reload();
  await button(seller, "My activity");
  await button(seller, "My offers");
  await button(seller, "View order");
  await seller.getByText("Tomorrow works for me").waitFor();
  assert(
    await seller.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await button(seller, "Close");
  await button(seller, "Sign out");
  await seller.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: desktop + mobile, two sessions, request → offer → order → private message → logout",
  );
} catch (e) {
  console.error(errors);
  for (const ctx of browser.contexts())
    for (const p of ctx.pages())
      console.error((await p.locator("body").innerText()).slice(-650));
  throw e;
} finally {
  await browser.close();
}
