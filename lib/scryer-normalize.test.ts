import { BAR_KIND_COLOR } from "@/lib/arr-poster-status";
import {
  collectionLabel,
  compareScryer,
  episodeState,
  scryerFooter,
  scryerIsMissing,
  scryerPosterStatus,
  scryerRatings,
  scryerStatusBadge,
  seasonNumberOf,
  sortNumerically,
  toScryerItem,
} from "@/lib/scryer-normalize";
import type {
  ScryerCollection,
  ScryerEpisode,
  ScryerTitle,
  ScryerTitleDetail,
} from "@/services/scryer-api";

const season = (over: Partial<ScryerCollection> = {}): ScryerCollection => ({
  id: "s",
  collectionType: "SEASON",
  collectionIndex: "2",
  label: null,
  monitored: true,
  episodesOnDisk: 0,
  episodesExpected: 0,
  ...over,
});

const episode = (state: string, airDate: string | null): ScryerEpisode => ({
  id: "e",
  episodeNumber: "1",
  title: null,
  airDate,
  monitored: true,
  mediaAvailability: { state, primaryQualityLabel: null },
});

const detail = (over: Partial<ScryerTitleDetail>) =>
  ({
    episodesOnDisk: null,
    episodesExpected: null,
    sizeBytes: null,
    movieAvailability: null,
    ratings: { externalRatings: [] },
    ...over,
  }) as ScryerTitleDetail;

describe("title detail", () => {
  it("orders seasons by number, not as text", () => {
    expect(sortNumerically(["SP1", "1", "10", null, "11", "2", "0"], (s) => s)).toEqual([
      "0",
      "1",
      "2",
      "10",
      "11",
      "SP1",
      null,
    ]);
  });

  it("names seasons and offers season search only for numbered ones", () => {
    expect(collectionLabel(season())).toBe("Season 2");
    expect(collectionLabel(season({ label: "2" }))).toBe("Season 2");
    expect(collectionLabel(season({ label: "", collectionType: "SPECIALS" }))).toBe("Specials");
    expect(collectionLabel(season({ label: "Final Arc", collectionType: "ARC" }))).toBe("Final Arc");
    expect(seasonNumberOf(season())).toBe(2);
    expect(seasonNumberOf(season({ collectionType: "SPECIALS", collectionIndex: "0" }))).toBeNull();
  });

  it("tells unaired episodes from missing ones", () => {
    expect(episodeState(episode("MISSING", "2026-05-02"), "2026-05-01")).toBe("Unaired");
    expect(episodeState(episode("MISSING", "2026-05-01"), "2026-05-01")).toBe("Missing");
    expect(episodeState(episode("PENDING_SCAN", null), "2026-05-01")).toBe("Pending scan");
  });

  it("takes IMDb and TMDB on the 0-10 scale", () => {
    const { ratings, links } = scryerRatings(
      detail({ ratings: { externalRatings: [{ source: "tmdb", normalized: 7.6, url: "u" }] } }),
    );
    expect(ratings).toEqual({ imdb: undefined, tmdb: { value: 7.6 } });
    expect(links).toEqual({ imdb: undefined, tmdb: "u" });
  });

  it("badges the state", () => {
    expect(scryerStatusBadge(detail({ sizeBytes: 1 })).label).toBe("Downloaded");
    expect(scryerStatusBadge(detail({})).label).toBe("Missing");
    expect(
      scryerStatusBadge(detail({ movieAvailability: { status: "waiting" } }))
        .label,
    ).toBe("Not available yet");
    expect(scryerStatusBadge(detail({ episodesOnDisk: 3, episodesExpected: 5 })).label).toBe(
      "2 missing",
    );
    expect(scryerStatusBadge(detail({ episodesOnDisk: 5, episodesExpected: 5 })).label).toBe(
      "Complete",
    );
  });
});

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
    expect(scryerStatusBadge(detail({ episodesOnDisk: 0, episodesExpected: 0 })).label).toBe(
      "Nothing expected yet",
    );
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
