import { BAR_KIND_COLOR } from "@/lib/arr-poster-status";
import {
  compareScryer,
  scryerFooter,
  scryerIsMissing,
  scryerPosterStatus,
  toScryerItem,
} from "@/lib/scryer-normalize";
import type { ScryerTitle } from "@/services/scryer-api";

const title = (over: Partial<ScryerTitle> = {}) =>
  toScryerItem({
    id: "t1",
    name: "The Paper Lighthouse",
    sortTitle: "paper lighthouse",
    year: 2025,
    createdAt: "2026-05-01T10:00:00Z",
    monitored: true,
    contentStatus: "Released",
    posterUrl: "/images/media/abc/w250",
    sizeBytes: null,
    episodesOnDisk: null,
    episodesExpected: null,
    ...over,
  });

const series = (onDisk: number, expected: number, monitored = true) =>
  title({ monitored, contentStatus: "Continuing", episodesOnDisk: onDisk, episodesExpected: expected });

describe("toScryerItem", () => {
  it("projects into the library grid shape", () => {
    expect(title({ sortTitle: null, year: null })).toMatchObject({
      title: "The Paper Lighthouse",
      sortTitle: "The Paper Lighthouse",
      year: 0,
      added: Date.parse("2026-05-01T10:00:00Z"),
      images: [{ coverType: "poster", url: "/images/media/abc/w250", remoteUrl: "" }],
    });
  });
});

describe("scryerIsMissing", () => {
  it("counts a monitored, released movie with no file", () => {
    expect(scryerIsMissing(title())).toBe(true);
    expect(scryerIsMissing(title({ sizeBytes: 1 }))).toBe(false);
    expect(scryerIsMissing(title({ monitored: false }))).toBe(false);
    expect(scryerIsMissing(title({ contentStatus: "In Cinemas" }))).toBe(false);
  });

  it("does not call a series with nothing expected complete", () => {
    expect(scryerPosterStatus(series(0, 0)).barColor).toBe(BAR_KIND_COLOR.primary);
  });

  it("counts a series short of its expected episodes", () => {
    expect(scryerIsMissing(series(3, 4))).toBe(true);
    expect(scryerIsMissing(series(4, 4))).toBe(false);
    expect(scryerIsMissing(series(0, 0))).toBe(false);
    expect(scryerIsMissing(series(3, 4, false))).toBe(false);
  });
});

describe("poster footer and status", () => {
  it("shows episode progress for series only", () => {
    expect(scryerFooter(series(3, 4))).toBe("2025 · 3/4");
    expect(scryerFooter(title())).toBe("2025");
    expect(scryerPosterStatus(series(3, 4))).toMatchObject({
      barColor: BAR_KIND_COLOR.danger,
      progress: 75,
    });
  });

  it("colours movies by file, release and monitoring", () => {
    const color = (over: Partial<ScryerTitle>) => scryerPosterStatus(title(over)).barColor;
    expect(color({ sizeBytes: 1 })).toBe(BAR_KIND_COLOR.success);
    expect(color({ contentStatus: "In Cinemas" })).toBe(BAR_KIND_COLOR.primary);
    expect(color({})).toBe(BAR_KIND_COLOR.danger);
    expect(color({ monitored: false })).toBe(BAR_KIND_COLOR.warning);
  });
});

describe("compareScryer", () => {
  const a = title({ sortTitle: "alpha", year: 2000, sizeBytes: 1, createdAt: "2026-01-01T00:00:00Z" });
  const b = title({ sortTitle: "beta", year: 2020, sizeBytes: 9, createdAt: "2026-02-01T00:00:00Z" });

  it.each([
    ["added-desc", b],
    ["added-asc", a],
    ["title-asc", a],
    ["title-desc", b],
    ["year-desc", b],
    ["year-asc", a],
    ["size-desc", b],
    ["size-asc", a],
  ] as const)("%s", (sort, first) => {
    expect([a, b].sort((x, y) => compareScryer(x, y, sort))[0]).toBe(first);
  });
});
