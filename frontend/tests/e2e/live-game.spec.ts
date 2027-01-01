import { expect, test, type Page } from "@playwright/test";

const MATCHUP = "/1998-bulls-vs-2017-warriors";
const skip = (page: Page) => page.getByRole("button", { name: "Skip to the result" });

test("picking a matchup plays its game before the model's numbers", async ({ page }) => {
  await page.goto("/matchup");
  await page.getByRole("button", { name: "Who wins?" }).click();
  await expect(page.locator(".live-board__clock")).toContainText("Q1");
  await expect(page.locator(".winner-card")).toHaveCount(0);

  // Shots land on the court while the clock runs.
  await expect(page.locator(".live-mark").nth(3)).toBeAttached({ timeout: 10_000 });

  await page.getByRole("button", { name: "Next quarter" }).click();
  await expect(page.locator(".live-board__clock")).toContainText("Q2");
  await skip(page).click();

  await expect(page.locator(".live-board__clock")).toHaveText("Final");
  await expect(page.locator(".live-final__score")).toBeFocused();
  await expect(page.locator(".live-final__score")).toContainText(/win \d+–\d+\./);
  await expect(page.locator(".winner-card__prob")).toContainText("%");

  // Every field goal attempt in the line score is a mark on the court.
  const lines = (await page.locator(".live-board__line").allInnerTexts()).map((text) => /FG (\d+)\/(\d+)/.exec(text)!);
  const sum = (i: number) => lines.reduce((total, line) => total + Number(line[i]), 0);
  await expect(page.locator(".live-mark")).toHaveCount(sum(2));
  await expect(page.locator(".live-mark--made")).toHaveCount(sum(1));

  // A reload goes straight to the numbers.
  await page.reload();
  await expect(page.locator(".winner-card__prob")).toContainText("%");
  await expect(skip(page)).toHaveCount(0);
});

test("a direct link shows the numbers, and every simulated game is a new one", async ({ page }) => {
  await page.goto(MATCHUP);
  await expect(page.locator(".winner-card__prob")).toContainText("64.4%");
  await expect(page.locator(".live-board")).toHaveCount(0);

  await page.getByRole("button", { name: "Simulate this game" }).click();
  await expect(page.locator(".winner-card__prob")).toContainText("64.4%");
  await skip(page).click();
  const first = await page.locator(".live-quarters").innerText();
  await page.getByRole("button", { name: "Simulate again" }).click();
  await expect(page.locator(".live-board__clock")).toContainText("Q1");
  await skip(page).click();
  expect(await page.locator(".live-quarters").innerText()).not.toBe(first);
});

test("a whole quarter takes about 25 seconds, and fits a 360px phone", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 360, height: 740 });
  await page.goto(MATCHUP);
  await page.getByRole("button", { name: "Simulate this game" }).click();
  const started = Date.now();
  await expect(page.locator(".live-board__clock")).toHaveText("End Q1", { timeout: 40_000 });
  expect(Date.now() - started).toBeGreaterThan(23_000);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
});

test.describe("reduced motion", () => {
  test.use({ reducedMotion: "reduce" });

  test("the game goes straight to its final", async ({ page }) => {
    await page.goto("/matchup");
    await page.getByRole("button", { name: "Who wins?" }).click();
    await expect(page.locator(".winner-card__prob")).toContainText("%");
    await page.getByRole("button", { name: "Simulate this game" }).click();
    await expect(page.locator(".live-board__clock")).toHaveText("Final");
  });
});

test("giving a team home court after the final keeps the numbers up and readies a new game at those odds", async ({ page }) => {
  await page.goto("/matchup");
  const search = page.locator(".search-box input");
  await search.fill("98 bulls");
  await page.getByRole("option", { name: /Chicago Bulls/ }).first().click();
  await search.fill("2017 warriors");
  await page.getByRole("option", { name: /Golden State Warriors/ }).first().click();
  // The venue waits for the game, like the rest of the numbers.
  const venue = page.getByRole("group", { name: "Where is the game?" });
  await expect(page.locator(".live-board")).toBeVisible();
  await expect(venue).toHaveCount(0);
  await page.getByRole("button", { name: "Skip to the result" }).click();

  await venue.getByRole("button", { name: "2017 Warriors home" }).click();
  await expect(page.locator(".winner-card__prob")).toContainText("72.5%");
  await expect(page.locator(".live-board")).toHaveCount(0);
  await page.getByRole("button", { name: "Simulate this game" }).click();
  await page.getByRole("button", { name: "Skip to the result" }).click();
  await expect(page.locator(".live-board__clock")).toHaveText("Final");
  await expect(page.locator(".winner-card__prob")).toContainText("72.5%");
});
