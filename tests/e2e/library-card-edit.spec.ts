// risk: the CardList island is the only thing that makes a saved row interactive.
//       If it fails to hydrate, /library still renders correctly server-side and
//       the search (an Astro form, no JS) still works — so every Edit and Delete
//       on the screen is dead while the screen looks healthy. That is the shape
//       of the `node:util` regression in card-count.ts: nothing in the suite
//       clicked Edit, so nothing noticed. This spec clicks it.
//
// src/components/client-islands.test.ts guards the same class of bug statically
// (and does run in CI, which this suite does not); this one asserts the symptom
// the user actually reported.

import { test, expect } from "@playwright/test";
import { seedDueCard } from "./helpers";

test.describe("library — a saved row is editable in place", () => {
  let marker: string | null = null;

  test.afterEach(async ({ page }) => {
    if (!marker) return;
    page.once("dialog", (dialog) => void dialog.accept());
    await page.goto("/library");
    const row = page.getByRole("listitem").filter({ hasText: marker });
    if ((await row.count()) > 0) {
      await row.getByRole("button", { name: "Delete" }).click();
      await expect(page.getByText(marker)).toHaveCount(0);
    }
    marker = null;
  });

  test("Edit opens the row's form and the edited front persists across a reload", async ({ page }) => {
    const front = `E2E edit card ${Date.now()}`;
    marker = front;
    await seedDueCard(page, front, "edit answer");

    const row = page.getByRole("listitem").filter({ hasText: front });

    // The symptom: a dead island leaves this click inert, so no Save appears.
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(row.getByRole("button", { name: "Save" })).toBeVisible();

    // And the form must actually work, not merely open. The edit textareas are
    // scoped to this row, so "Front" needs no exact: true here — but the search
    // box ("Search front or back…") is outside the row either way.
    const edited = `${front} edited`;
    marker = edited;
    await row.getByRole("textbox", { name: "Front", exact: true }).fill(edited);
    await row.getByRole("button", { name: "Save" }).click();

    // Save navigates back to /library; the edited row is proof the PUT landed.
    await expect(page.getByRole("listitem").filter({ hasText: edited })).toBeVisible();
    await page.reload();
    await expect(page.getByRole("listitem").filter({ hasText: edited })).toBeVisible();
  });

  // risk: Cancel is the only way out of the row's edit form — the row has no other
  //       escape, and Save navigates. If cancelEdit() stops clearing `editing`, the
  //       form stays open and the click reads as dead UI, exactly the symptom the
  //       Edit-button regression above produced. Nothing asserted the way out until
  //       this test: the spec above only ever leaves edit mode through Save.
  test("Cancel closes the row's edit form and brings the card's two faces back", async ({ page }) => {
    const front = `E2E cancel card ${Date.now()}`;
    marker = front;
    await seedDueCard(page, front, "cancel answer");

    const row = page.getByRole("listitem").filter({ hasText: front });
    await row.getByRole("button", { name: "Edit" }).click();
    await expect(row.getByRole("button", { name: "Cancel" })).toBeVisible();
    await row.getByRole("button", { name: "Cancel" }).click();

    // The business outcome: the form is gone and the row is a card again — not
    // merely that the error notice cleared.
    await expect(row.getByRole("button", { name: "Save" })).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Cancel" })).toHaveCount(0);
    await expect(row.getByRole("textbox", { name: "Front", exact: true })).toHaveCount(0);
    await expect(row.getByRole("button", { name: "Edit" })).toBeVisible();
  });
});
