import { expect, test, type Page } from "@playwright/test";

// Mystery Opponent (F14) on the home page. Puzzle #1, 2027-01-01: the 2005 Suns.
const DAY_ONE = new Date("2027-01-01T12:00:00");

async function guess(page: Page, query: string, name: RegExp) {
  await page.locator(".search-box input").fill(query);
  await page.getByRole("option", { name }).first().click();
  await page.getByRole("button", { name: "Guess", exact: true }).click();
}

const overflow = (page: Page) =>
  page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: DAY_ONE });
  await page.goto("/");
});

for (const width of [360, 1280]) {
  test(`a miss gives clues and a hint, and the right team wins, at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await expect(page.getByRole("img", { name: "Mystery jersey" })).toBeVisible();
    await guess(page, "96 bulls", /Chicago Bulls/);

    const row = page.locator(".mystery-guesses li").first();
    await expect(row).toContainText("'96 Bulls");
    await expect(row).toContainText("Later");
    await expect(page.locator(".mystery-hints .is-open")).toHaveCount(1);
    await expect(page.getByText("7 guesses left")).toBeVisible();
    await expect(page.locator(".search-box input")).toBeFocused();
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    // A guessed team can't be guessed again.
    await page.locator(".search-box input").fill("96 bulls");
    await expect(page.getByRole("option")).toHaveCount(0);

    await guess(page, "suns 2005", /Phoenix Suns/);
    await expect(page.getByRole("heading", { name: "2004–05 Phoenix Suns" })).toBeFocused();
    await expect(page.getByText("You got it in 2.")).toBeVisible();
    await expect(page.getByRole("img", { name: "2004–05 Phoenix Suns jersey" })).toBeVisible();
    await expect(page.locator(".mystery-finish pre")).toContainText("Mystery Opponent #1 · 2/8");
    expect(await overflow(page)).toBeLessThanOrEqual(0);

    await page.reload();
    await expect(page.getByText("You got it in 2.")).toBeVisible();
  });
}

test("eight misses show the answer, by keyboard, and a refresh keeps every guess", async ({ page }) => {
  for (let season = 1986; season < 1993; season++) {
    await page.locator(".search-box input").fill(`${season} celtics`);
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(page.locator(".mystery-guesses li")).toHaveCount(season - 1985);
  }
  await expect(page.locator(".mystery-hints .is-open")).toHaveCount(7);
  await expect(page.getByRole("img", { name: "Mystery jersey in the hidden team's colors" })).toBeVisible();
  await page.reload();
  await expect(page.getByText("1 guess left")).toBeVisible();
  await guess(page, "1993 celtics", /Boston Celtics/);
  await expect(page.getByText("Out of guesses. It was the")).toBeVisible();
  await expect(page.locator(".mystery-finish pre")).toContainText("X/8");
});

test("the next team arrives at midnight", async ({ page }) => {
  await guess(page, "suns 2005", /Phoenix Suns/);
  await expect(page.getByText("You got it in 1.")).toBeVisible();
  await page.clock.fastForward("12:00:05");
  await expect(page.getByText("8 guesses left")).toBeVisible();
});

test("the home page leads to the any-two-teams page", async ({ page }) => {
  await page.getByRole("link", { name: "Pick two teams" }).click();
  await expect(page).toHaveURL(/\/matchup$/);
  await expect(page.getByRole("button", { name: "Who wins?" })).toBeVisible();
});
