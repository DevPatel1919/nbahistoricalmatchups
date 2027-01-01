import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { searchTeams } from "../../src/lib/search";
import type { IndexTeam } from "../../src/types";

const { teams } = JSON.parse(readFileSync("public/data/index.json", "utf8")) as { teams: IndexTeam[] };
const keys = (query: string) => searchTeams(teams, query).map((t) => t.key);

describe("team search", () => {
  it.each([
    "2017 warriors", "warriors 2017", "Warriors, 2017", "17 warriors", "warriors '17", "2017warriors",
    "warriors2017", "2016-17 warriors", "warriors 2016/2017", "16-17 warriors", "2017 golden state warriors",
    "golden 2017 state", "2017-warriors", "gsw 2017", "the 2017 warriors", "2017 wariors", "2017 warroirs",
  ])("%s finds only the 2017 Warriors", (query) => {
    expect(keys(query)).toEqual(["2017-warriors"]);
  });

  it("lists every season of every team by name alone, newest first", () => {
    for (const name of new Set(teams.map((t) => t.name))) {
      const seasons = teams.filter((t) => t.name === name).map((t) => t.season).sort((a, b) => b - a);
      const found = searchTeams(teams, name);
      expect(found.map((t) => t.name), name).toEqual(seasons.map(() => name));
      expect(found.map((t) => t.season), name).toEqual(seasons);
    }
  });

  it("keeps showing the team while a year or name is half typed", () => {
    for (const text of ["2017 warriors", "warriors 2017"]) {
      for (let n = 1; n <= text.length; n++) {
        expect(keys(text.slice(0, n)).length, text.slice(0, n)).toBeGreaterThan(0);
      }
    }
    expect(keys("warriors 201")).toEqual([2019, 2018, 2017, 2016, 2015, 2014, 2013, 2012, 2011, 2010].map((y) => `${y}-warriors`));
    expect(keys("warriors 20")[0]).toBe("2020-warriors");
  });

  it.each([
    ["cavs 2016", "2016-cavaliers"], ["sixers 01", "2001-76ers"], ["76ers 2001", "2001-76ers"],
    ["2001 76ers", "2001-76ers"], ["trailblazers 2000", "2000-trail-blazers"], ["1999-00 lakers", "2000-lakers"],
    ["sonics 96", "1996-supersonics"], ["okc 2012", "2012-thunder"],
  ])("%s finds %s", (query, key) => {
    expect(keys(query)).toEqual([key]);
  });

  it("covers both teams of a city, and the Clippers' change from Los Angeles to LA", () => {
    expect(keys("la")).toHaveLength(82);
    expect(keys("los angeles clippers")).toHaveLength(41);
    expect(keys("la clippers")).toEqual(keys("clippers"));
  });

  it("finds nothing for blanks, nonsense, and seasons a team did not play", () => {
    for (const query of ["", "  ", "-", "zzzz", "1990 raptors", "2015-17 warriors"]) expect(keys(query), query).toEqual([]);
  });
});
