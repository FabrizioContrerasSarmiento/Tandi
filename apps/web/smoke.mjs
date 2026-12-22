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
  await page.locator(".campaign").evaluate((img) => img.decode());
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
  const upload = async (page) => {
    const buffer = await page.evaluate(
      () => document.createElement("canvas").toDataURL().split(",")[1],
    );
    await page.locator("input[type=file]").setInputFiles({
      name: "sample.png",
      mimeType: "image/png",
      buffer: Buffer.from(buffer, "base64"),
    });
    await page.getByAltText("Preview").waitFor();
  };
  await upload(buyer);
  await button(buyer, "Publish request");
  await buyer.getByText("Request published.").waitFor();
  await buyer
    .locator("article")
    .filter({ hasText: item })
    .getByText("View request")
    .click();

  await buyer.getByText("Waiting for the first offer.").waitFor();
  await button(seller, "My profile");
  await button(seller, "Edit profile");
  await fill(seller, "bio", "Tandi seller");
  await upload(seller);
  await button(seller, "Save profile");
  await seller.getByText("Profile saved.").waitFor();
  await button(seller, "My profile");
  await seller.locator(".person img").evaluate((img) => img.decode());
  await button(seller, "Close");
  await button(seller, "Explore requests");
  await seller.getByRole("searchbox").fill(item);
  await button(seller, "Save search");
  await seller.getByText("Search saved.").waitFor();
  await button(seller, "Saved searches");
  await seller.locator("dialog button").filter({ hasText: item }).click();
  const card = seller.locator("article").filter({ hasText: item });
  await card.getByLabel("Save favorite").click();
  await button(seller, "My activity");
  await button(seller, "Favorites");
  await card.getByLabel("Remove favorite").waitFor();
  await seller
    .locator("article")
    .filter({ hasText: item })
    .getByRole("button", { name: "View request" })
    .click();
  await seller.getByText("Requested by Buyer").waitFor();
  await seller.getByAltText("Product photo 1").evaluate((img) => img.decode());
  await upload(seller);
  await fill(seller, "price", "550.15");
  await fill(seller, "terms", "Pickup tomorrow");
  await button(seller, "Submit offer");
  await seller.getByText("Offer sent.").waitFor();
  await buyer
    .locator("dialog")
    .getByRole("button", { name: "Refresh" })
    .click();
  await buyer.locator(".quote .gallery img").evaluate((img) => img.decode());
  await button(buyer, "Make counteroffer");
  await fill(buyer, "amount", "475");
  await button(buyer, "Send counteroffer");
  await buyer.getByText("Counteroffer sent.").waitFor();
  await button(seller, "Notifications, 1 unread");
  await seller
    .locator(".thread")
    .filter({ hasText: "New counteroffer" })
    .click();
  await button(seller, "Agree to price");
  await seller.getByText(/Price updated/).waitFor();
  await button(seller, "Close");
  await buyer
    .locator("dialog")
    .getByRole("button", { name: "Refresh" })
    .click();
  await buyer.locator(".quote strong").filter({ hasText: "$475" }).waitFor();
  await button(buyer, "Review offer");
  await button(buyer, "Accept offer");
  await buyer.getByText("Private messages").waitFor();
  await button(buyer, "Cash");
  await buyer.getByText(/Pay the seller directly/).waitFor();
  await fill(buyer, "body", "Tomorrow works for me");
  await button(buyer, "Send message");
  await buyer.getByText("Tomorrow works for me").waitFor();
  assert.equal(await buyer.locator("textarea[name=body]").inputValue(), "");
  await button(seller, "Messages, 1 unread");
  await seller.locator(".thread").filter({ hasText: item }).click();
  await seller.getByText("Tomorrow works for me").waitFor();
  assert(
    await seller.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  );
  await fill(seller, "body", "Confirmed");
  await button(seller, "Send and close");
  await seller.getByText("Message sent.").waitFor();
  await seller.locator("dialog").waitFor({ state: "detached" });
  await buyer.getByText("Confirmed", { exact: true }).waitFor();

  await seller.getByRole("button", { name: "Messages, 0 unread" }).waitFor();
  await button(seller, "Messages, 0 unread");
  await seller.locator(".thread").filter({ hasText: item }).click();
  await button(seller, "View order");
  seller.on("dialog", (d) => d.accept());
  await button(seller, "Confirm payment received");
  await seller.getByText("Payment confirmed").waitFor();
  await fill(seller, "tracking", "Picked up");
  await button(seller, "Share delivery update");
  buyer.on("dialog", (d) => d.accept());
  await button(buyer, "Confirm delivery");
  await buyer.locator("select[name=stars]").selectOption("5");
  await fill(buyer, "comment", "Great service");
  await button(buyer, "Publish review");
  await buyer.getByText("Review published", { exact: true }).waitFor();
  await button(buyer, "Seller");
  await buyer.getByText("Great service").waitFor();
  await button(seller, "Close");
  await button(seller, "Sign out");
  await seller.getByRole("button", { name: "Sign in", exact: true }).waitFor();
  assert.deepEqual(errors, []);
  console.log(
    "PASS: profiles, favorites, searches, counteroffer, notifications, order, chat, manual payment, delivery and review",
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
