import { expect, test } from "@playwright/test";
import type { Page } from "@playwright/test";

async function login(page: Page, role: "household" | "admin") {
  await page.goto("/login");
  await page.getByLabel("Email address").fill(`${role}@example.com`);
  await page
    .getByLabel("Password", { exact: true })
    .fill("Browser testing passphrase 2026!");
  await page.getByRole("button", { name: "Sign in to workspace", exact: true }).click();
  await expect(page).toHaveURL(/\/workspace$/);
}

test("household registration, correction, admin verification and private public tracking", async ({
  page,
  browser,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await login(page, "household");
  await page
    .getByRole("link", { name: "Household records", exact: true })
    .click();
  await page.getByRole("link", { name: "Register household" }).click();
  await page.getByLabel("Household head's full name").fill("Browser Household");
  await page.getByLabel("Household head's CNIC").fill("12345-7654321-1");
  await page.getByLabel("Contact number").fill("0300 5551234");
  await page.getByLabel("Province / territory").fill("Sindh");
  await page.getByLabel("District", { exact: true }).fill("Dadu");
  await page
    .getByLabel("Village / locality and address")
    .fill("Village test, Dadu district");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Total household members").fill("5");
  await page.getByLabel("Children under 5").fill("2");
  await page.getByLabel("Adults aged 60 or older").fill("1");
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByLabel("Date of flood incident").fill("2026-01-01");
  await page.getByLabel("Structural damage to the home").check();
  await page
    .getByLabel("Describe the flood damage")
    .fill("Floodwater damaged the walls and roof of the home.");
  await page.getByLabel("food", { exact: true }).check();
  await page.getByLabel("water", { exact: true }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Submit for verification" }).click();
  await expect(
    page.getByRole("heading", { name: "Browser Household", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("30 / 100", { exact: true })).toBeVisible();
  const detailUrl = page.url();
  const reference = await page.locator("code").innerText();
  const adminContext = await browser.newContext({ baseURL: "http://127.0.0.1:5174" });
  const admin = await adminContext.newPage();
  await login(admin, "admin");
  await admin.goto(detailUrl);
  await admin
    .getByLabel("Review note")
    .fill("Starting verification of the submitted household.");
  await admin.getByRole("button", { name: "Start / reopen review" }).click();
  await expect(admin.getByLabel("Decision")).toBeVisible();
  await admin.getByLabel("Decision").selectOption("needs_changes");
  await admin
    .getByLabel("Review note")
    .fill("Please provide the updated village address.");
  await admin
    .getByRole("button", { name: "Save verification decision" })
    .click();
  await expect(
    admin.getByText("Please provide the updated village address.", {
      exact: true,
    }),
  ).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Edit household", exact: true }).click();
  await page
    .getByLabel("Village / locality and address")
    .fill("Updated village address in Dadu district");
  for (let index = 0; index < 3; index++)
    await page.getByRole("button", { name: "Continue" }).click();
  await page.getByRole("button", { name: "Submit for verification" }).click();
  await expect(
    page.getByRole("heading", { name: "Browser Household", exact: true }),
  ).toBeVisible();
  await admin.reload();
  await admin
    .getByLabel("Review note")
    .fill("Rechecking the corrected household address.");
  await admin.getByRole("button", { name: "Start / reopen review" }).click();
  await expect(admin.getByLabel("Decision")).toBeVisible();
  await admin.getByLabel("Decision").selectOption("verified");
  await admin
    .getByLabel("Review note")
    .fill("Household details checked and verified by administrator.");
  await admin
    .getByRole("button", { name: "Save verification decision" })
    .click();
  await expect(
    admin.getByText("Your household registration has been verified.", {
      exact: false,
    }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto("/#track");
  await page.getByLabel("Private tracking reference").fill(reference);
  await page
    .getByRole("button", { name: "Track request", exact: true })
    .click();
  await expect(
    page
      .locator("#track")
      .getByText("Your household registration has been verified.", {
        exact: false,
      }),
  ).toBeVisible();
  await expect(page.locator("#track")).not.toContainText("Browser Household");
  expect(errors).toEqual([]);
  await adminContext.close();
});

test("administrator publication and mobile public camp finder", async ({
  page,
}) => {
  await login(page, "admin");
  await page
    .getByRole("link", { name: "Portal publishing", exact: true })
    .click();
  await page.getByLabel("Content type").selectOption("camps");
  await page.getByRole("button", { name: "Create update" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Camp name").fill("Browser relief camp");
  await dialog.getByLabel("Province / territory").fill("Sindh");
  await dialog.getByLabel("District", { exact: true }).fill("Dadu");
  await dialog
    .getByLabel("Camp address")
    .fill("District community centre, Dadu");
  await dialog.getByLabel("Latitude").fill("26.73");
  await dialog.getByLabel("Longitude").fill("67.78");
  await dialog.getByLabel("Public camp contact").fill("0300 5551234");
  await dialog.getByLabel("water", { exact: true }).check();
  await dialog.getByLabel("Capacity (people)").fill("100");
  await dialog.getByLabel("Current occupancy").fill("25");
  await dialog
    .getByLabel("Information source / issuing organization")
    .fill("Browser test coordinator");
  await dialog.getByLabel("Publish on the public portal").check();
  await dialog.getByRole("button", { name: "Save information" }).click();
  await expect(dialog).not.toBeVisible();
  await page.goto("/");
  await page.setViewportSize({ width: 390, height: 844 });
  await page
    .getByRole("button", { name: "Relief camp finder", exact: true })
    .click();
  await page.getByLabel("District", { exact: true }).fill("Dadu");
  await page.getByRole("button", { name: "Find information" }).click();
  await expect(
    page.getByRole("heading", { name: "Browser relief camp" }),
  ).toBeVisible();
  await expect(
    page.getByText("75 reported places available", { exact: false }),
  ).toBeVisible();
  await expect(
    page.getByRole("link", { name: "View camp location", exact: false }),
  ).toHaveAttribute("href", /openstreetmap\.org/);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: "test-results/public-portal-mobile.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.screenshot({
    path: "test-results/public-portal-desktop.png",
    fullPage: true,
  });
  await page.goto("/workspace/portal");
  await page.getByLabel("Content type").selectOption("camps");
  await page.getByRole("button", { name: "Edit information" }).click();
  await dialog.getByLabel("Publish on the public portal").uncheck();
  await dialog.getByRole("button", { name: "Save information" }).click();
  await expect(dialog).not.toBeVisible();
  await page.goto("/");
  await page
    .getByRole("button", { name: "Relief camp finder", exact: true })
    .click();
  await expect(
    page.getByText("No published information matches these filters"),
  ).toBeVisible();
});
