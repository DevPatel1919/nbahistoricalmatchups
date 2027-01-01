import { expect, test } from "@playwright/test";

// Acceptance checks from docs/frontend-handoff.md, "Step 3: acceptance checks".

test("search a team, pick a second, and see a probability", async ({ page }) => {
  await page.goto("/matchup");

  const searchInput = page.locator(".search-box input");
  await searchInput.fill("98 bulls");
  await page.getByRole("option", { name: /Chicago Bulls/ }).first().click();

  await searchInput.fill("2017 warriors");
  await page.getByRole("option", { name: /Golden State Warriors/ }).first().click();

  await expect(page).toHaveURL(/\/1998-bulls-vs-2017-warriors$/);
  await page.getByRole("button", { name: "Skip to the result" }).click();
  await expect(page.locator(".winner-card__prob")).toContainText("%");
});

test("a share URL loads the same numbers directly", async ({ page }) => {
  await page.goto("/1998-bulls-vs-2017-warriors");

  await expect(page.locator(".winner-card__prob")).toContainText("64.4%");
  await expect(page.locator(".winner-card__margin")).toContainText("wins by about 5 pts");
  await expect(page.locator(".stat-comparison")).toContainText("62-20");
  await expect(page.locator(".stat-comparison")).toContainText("67-15");

  // Reloading the exact same URL must show the exact same numbers.
  await page.reload();
  await expect(page.locator(".winner-card__prob")).toContainText("64.4%");
  await expect(page.locator(".winner-card__margin")).toContainText("wins by about 5 pts");
});

test("the reverse-order URL redirects to the canonical URL", async ({ page }) => {
  await page.goto("/2017-warriors-vs-1998-bulls");
  await expect(page).toHaveURL(/\/1998-bulls-vs-2017-warriors$/);
  await expect(page.locator(".winner-card__prob")).toContainText("64.4%");
});

test("the home board shows a pair, shuffles it, and answers it", async ({ page }) => {
  await page.goto("/matchup");
  const board = page.locator(".matchup-board__teams");
  await expect(board).toContainText("1996 Chicago");
  await expect(board).toContainText("2017 Golden State");
  const before = await board.innerText();
  await page.getByRole("button", { name: "Shuffle" }).click();
  await expect(board).not.toHaveText(before);

  await page.getByRole("button", { name: "Who wins?" }).click();
  await expect(page).toHaveURL(/-vs-/);
  await page.getByRole("button", { name: "Skip to the result" }).click();
  await expect(page.locator(".winner-card__prob")).toContainText("%");
});

test("a first pick waits for an opponent and can be cleared", async ({ page }) => {
  await page.goto("/matchup");
  await page.locator(".search-box input").fill("98 bulls");
  await page.getByRole("option", { name: /Chicago Bulls/ }).first().click();
  await expect(page.locator(".matchup-board__teams")).toContainText("Pick an opponent");
  await expect(page.getByRole("button", { name: "Who wins?" })).toBeDisabled();
  await page.getByRole("button", { name: "Clear", exact: true }).click();
  await expect(page.getByRole("button", { name: "Who wins?" })).toBeEnabled();
});

test("a non-playoff team shows the missed-playoffs badge", async ({ page }) => {
  await page.goto("/1998-76ers-vs-2017-warriors");
  await expect(page.locator(".team-side__badge")).toContainText("Missed the playoffs");
});

test("A vs B equals B vs A (neutral-site symmetry)", async ({ page }) => {
  // .winner-card__prob counts up on mount, so assert against the known settled
  // value with an auto-retrying matcher on EACH page independently, rather than
  // capturing raw textContent (which can race the in-flight count-up animation
  // and read a mid-animation frame).
  await page.goto("/1998-bulls-vs-2017-warriors");
  await expect(page.locator(".winner-card__prob")).toContainText("64.4%");
  await expect(page.locator(".winner-card__margin")).toContainText("wins by about 5 pts");

  await page.goto("/2017-warriors-vs-1998-bulls");
  await expect(page.locator(".winner-card__prob")).toContainText("64.4%");
  await expect(page.locator(".winner-card__margin")).toContainText("wins by about 5 pts");
});

test("/about renders without a bare accuracy figure", async ({ page }) => {
  await page.goto("/about");
  await expect(page.getByRole("heading", { name: /about court of all time/i })).toBeVisible();
  const text = await page.locator("body").innerText();
  expect(text).not.toMatch(/\b7\d(\.\d+)?%\s*(accura|accur)/i);
});

// F11: the 1985-86 to 1996-97 seasons are searchable and get matchup pages,
// and URLs shared before F11 still load.
test("an older team-season is searchable and gets a matchup page", async ({ page }) => {
  await page.goto("/matchup");
  const searchInput = page.locator(".search-box input");
  await searchInput.fill("96 bulls");
  await page.getByRole("option", { name: /Chicago Bulls 1996/ }).first().click();
  await searchInput.fill("2017 warriors");
  await page.getByRole("option", { name: /Golden State Warriors/ }).first().click();

  await expect(page).toHaveURL(/\/1996-bulls-vs-2017-warriors$/);
  await page.getByRole("button", { name: "Skip to the result" }).click();
  await expect(page.locator(".winner-card__prob")).toContainText("%");
  await expect(page.locator(".stat-comparison")).toContainText("72-10");
});

test("matchup URLs shared before F11 still load", async ({ page }) => {
  for (const [url, name] of [
    ["/2005-supersonics-vs-1999-grizzlies", "SuperSonics"],
    ["/1990-bullets-vs-2022-warriors", "Bullets"],
    ["/2022-clippers-vs-2022-lakers", "Clippers"],
  ]) {
    await page.goto(url);
    await expect(page.locator(".winner-card__prob")).toContainText("%");
    await expect(page.locator(".winner-card")).toContainText(name);
  }
});

test("home court moves the odds, stays in the URL, and can go back to neutral", async ({ page }) => {
  await page.goto("/1998-bulls-vs-2017-warriors");
  const prob = page.locator(".winner-card__prob");
  await expect(prob).toContainText("64.4%");

  await page.getByRole("button", { name: "2017 Warriors home" }).click();
  await expect(page).toHaveURL(/\?home=2017-warriors$/);
  await expect(prob).toContainText("72.5%");
  await expect(page.locator(".winner-card__margin")).toContainText("wins by about 8 pts");
  await expect(page.locator(".series-odds__label")).toContainText("2017 Warriors host 4 of the 7 games");

  await page.goto("/1998-bulls-vs-2017-warriors?home=1998-bulls");
  await expect(prob).toContainText("56.2%");

  await page.getByRole("button", { name: "Neutral court" }).click();
  await expect(page).toHaveURL(/\/1998-bulls-vs-2017-warriors$/);
  await expect(prob).toContainText("64.4%");
});

test("a team name alone lists every season in a list that scrolls", async ({ page }) => {
  await page.goto("/matchup");
  const input = page.locator(".search-box input");
  await input.fill("warriors");
  const options = page.getByRole("option");
  await expect(options).toHaveCount(41);
  await expect(options.first()).toContainText("2026");

  const list = page.getByRole("listbox");
  expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
  // Arrowing up from the top wraps to the oldest season and brings it into view.
  await input.press("ArrowUp");
  await expect(options.last()).toHaveAttribute("aria-selected", "true");
  await expect(options.last()).toBeInViewport();

  await input.fill("zzzz");
  await expect(page.getByText("No team matches that.")).toBeVisible();
});
