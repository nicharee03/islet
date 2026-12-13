import { expect, test } from "@playwright/test";
import { signUp, uniqueEmail } from "./helpers";

// Gmail and Claude are outside the test stack, so the email endpoints are mocked in the
// browser. Accepting still creates a real Item, so the Board shows it.
test("check email, accept a Suggestion, and see the Item on the Board", async ({
  page,
}) => {
  await signUp(page, uniqueEmail());
  await page.getByLabel("Name").fill("Job Search 2027");
  await page.getByRole("button", { name: "Create Tracker" }).click();
  await page.waitForURL(/\/trackers\/\d+$/);
  const trackerId = Number(/trackers\/(\d+)/.exec(page.url())?.[1]);

  let pending = [
    {
      id: 1,
      tracker: trackerId,
      subject: "Thanks for applying to Acme",
      sender: "jobs@acme.example",
      email_date: "2026-12-01T09:30:00Z",
      kind: "new_item",
      title: "Acme - Backend engineer",
      values: {},
    },
  ];
  let checked = false;
  await page.route("**/api/email/trackers/*/check/", (route) => {
    checked = true;
    return route.fulfill({
      json: { suggested: 1, failed: 0, remaining: 0, needs_reconnect: false },
    });
  });
  await page.route("**/api/email/trackers/*/suggestions/", (route) =>
    route.fulfill({ json: checked ? pending : [] }),
  );
  await page.route("**/api/email/suggestions/*/accept/", async (route) => {
    const edits = route.request().postDataJSON();
    const csrf = (await page.context().cookies()).find(
      (c) => c.name === "csrftoken",
    )?.value;
    const created = await page.request.post("/api/items/", {
      data: { tracker: trackerId, ...edits },
      headers: { "X-CSRFToken": csrf ?? "" },
    });
    pending = [];
    await route.fulfill({
      status: created.status(),
      json: await created.json(),
    });
  });

  await page.getByRole("button", { name: "Check email" }).click();
  await expect(page.getByText("1 new Suggestion.")).toBeVisible();
  const card = page.getByRole("form", {
    name: "Suggestion: New Item: Acme - Backend engineer",
  });
  await card.getByRole("button", { name: "Accept" }).click();

  await expect(card).toHaveCount(0);
  await expect(page.getByText("0 pending")).toBeVisible();
  await expect(
    page
      .getByRole("list", { name: "Wishlist" })
      .getByRole("link", { name: "Acme - Backend engineer" }),
  ).toBeVisible();
});
