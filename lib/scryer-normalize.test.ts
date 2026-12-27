import { BAR_KIND_COLOR } from "@/lib/arr-poster-status";
import {
  collectionLabel,
  compareScryer,
  episodeState,
  scryerAddInput,
  scryerCanApprove,
  scryerRequestFooter,
  scryerDeleteConfirm,
  scryerExternalIds,
  scryerFooter,
  scryerIsMissing,
  scryerLanguages,
  scryerPosterStatus,
  scryerRatings,
  scryerStatusBadge,
  scryerWantedEpisode,
  seasonNumberOf,
  sortNumerically,
  toScryerItem,
  toArrDiskSpace,
  toArrHealthIssues,
} from "@/lib/scryer-normalize";
import type {
  ScryerCollection,
  ScryerEpisode,
  ScryerMetadata,
  ScryerRequest,
  ScryerTitle,
  ScryerTitleDetail,
  ScryerWantedItem,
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
  mediaFiles: [],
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

describe("media requests", () => {
  const request = (over: Partial<ScryerRequest> = {}) =>
    ({
      facet: "ANIME",
      year: 1998,
      createdAt: "",
      requesters: [{ username: "alex" }, { username: "sam" }],
      requestedQualityProfileId: "anime",
      decision: null,
      ...over,
    }) as ScryerRequest;

  it("says who asked", () => {
    expect(scryerRequestFooter(request())).toBe("1998 · Anime · alex +1");
    expect(scryerRequestFooter(request({ year: null, requesters: [] }))).toBe("Anime");
  });

  it("blocks approval without a profile or with any suggested setting", () => {
    expect(scryerCanApprove(request())).toBe(true);
    expect(scryerCanApprove(request({ decision: { shaping: null } }))).toBe(true);
    expect(scryerCanApprove(request({ decision: { shaping: { leaseDays: null } } }))).toBe(true);
    expect(scryerCanApprove(request({ decision: { shaping: { monitor: { value: "ALL" } } } }))).toBe(false);
    expect(scryerCanApprove(request({ requestedQualityProfileId: null }))).toBe(false);
  });
});

describe("scryerLanguages", () => {
  const file = (id: string, audio: string[], subs: (string | null)[]) => ({
    id,
    audioLanguages: audio,
    subtitleStreams: subs.map((language) => ({ language, forced: false })),
  });
  const beside = (mediaFileId: string, language: string, hearingImpaired = false) => ({
    mediaFileId,
    language,
    forced: false,
    hearingImpaired,
  });
  const chips = (l: ReturnType<typeof scryerLanguages>) =>
    l?.subtitles?.map((c) => `${c.code2}${c.hi ? "+hi" : ""} ${c.state}`);

  it("merges every file, a subtitle file beating the same embedded language", () => {
    const l = scryerLanguages(
      [file("a", ["eng", "und"], ["eng", "und", null]), file("b", ["eng", "jpn"], ["fra"])],
      [beside("b", "en"), beside("a", "de", true), beside("other", "es")],
    );
    expect(l?.audio.map((a) => a.code2)).toEqual(["en", "ja"]);
    expect(chips(l)).toEqual(["de+hi present", "en present", "fr embedded"]);
  });

  it("claims no subtitles only once the files are known", () => {
    expect(chips(scryerLanguages([file("a", [], [])], []))).toEqual([]);
    expect(chips(scryerLanguages([file("a", [], [])], undefined))).toBeUndefined();
    expect(chips(scryerLanguages([file("a", [], ["eng"])], undefined))).toEqual(["en embedded"]);
  });

  it("is nothing without a file", () => {
    expect(scryerLanguages([], [beside("a", "en")])).toBeNull();
  });
});

describe("scryerWantedEpisode", () => {
  const row = (seasonNumber: string | null, episodeNumber: string | null, title: string | null) =>
    scryerWantedEpisode({ seasonNumber, episodeNumber, episode: { title } } as ScryerWantedItem);

  it("codes an episode and names a movie", () => {
    expect(row("1", "6", "Session #10")).toBe("S01E06 · Session #10");
    expect(row("0", "2", null)).toBe("S00E02");
    expect(row("1", "SP1", null)).toBe("SP1");
    expect(row(null, null, null)).toBe("Movie");
  });
});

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

const lookup: ScryerMetadata = {
  tvdbId: "81189",
  smgId: 7,
  tmdbId: 1396,
  imdbId: " tt09 ",
  externalIds: [{ source: "TVDB", kind: "series", value: "81189" }],
  name: "Show",
  year: 2008,
  overview: "",
  posterUrl: null,
  runtimeMinutes: null,
  language: "eng",
  status: "Ended",
  slug: "show",
  sortTitle: null,
  presentInLibraryIds: [],
};

describe("adding a title", () => {
  it("kinds and deduplicates external ids", () => {
    expect(scryerExternalIds(lookup, "SERIES")).toEqual([
      { source: "tvdb", kind: "series", value: "81189" },
      { source: "smg", kind: "title", value: "7" },
      { source: "tmdb", kind: "series", value: "1396" },
      { source: "imdb", value: "tt09" },
    ]);
    // A movie's TMDB id is its own, and empty ids are left out.
    expect(
      scryerExternalIds({ ...lookup, externalIds: [], tvdbId: "", smgId: null, imdbId: null }, "MOVIE"),
    ).toEqual([{ source: "tmdb", value: "1396" }]);
  });

  it.each([
    ["ALL_EPISODES", true],
    ["NONE", false],
    ["UNMONITORED", false],
  ] as const)("builds the input for monitor type %s", (monitorType, monitored) => {
    const input = scryerAddInput(lookup, "SERIES", {
      libraryId: "lib",
      rootFolderId: "root",
      monitorType,
    });
    expect(input).toMatchObject({
      name: "Show",
      facet: "SERIES",
      libraryId: "lib",
      monitored,
      tags: [],
      options: { rootFolderId: "root", monitorType },
      smgId: 7,
      tvdbId: "81189",
      imdbId: "tt09",
    });
    expect(input.options).not.toHaveProperty("libraryId");
    expect(input.overview).toBeUndefined();
  });
});

describe("scryerDeleteConfirm", () => {
  const data = {
    fingerprint: "f",
    totalFileCount: 2,
    requiresTypedConfirmation: false,
    linkedFilm: null,
  };
  const loaded = { data, isFetching: false, error: null };

  it("needs no preview to keep the files", () => {
    const state = { isFetching: true, error: new Error("x") };
    expect(scryerDeleteConfirm("A", false, state).disabled).toBe(false);
  });

  it("allows a delete with files only from a fresh preview", () => {
    expect(scryerDeleteConfirm("A", true, loaded)).toMatchObject({ disabled: false });
    expect(scryerDeleteConfirm("A", true, loaded).message).toContain("2 files");
    expect(scryerDeleteConfirm("A", true, { ...loaded, isFetching: true }).disabled).toBe(true);
    expect(scryerDeleteConfirm("A", true, { isFetching: true, error: null }).disabled).toBe(true);
    expect(scryerDeleteConfirm("A", true, { ...loaded, error: new Error("Refused") })).toEqual({
      message: "Refused",
      disabled: true,
    });
  });

  it("says so when there is no file", () => {
    const empty = { ...loaded, data: { ...data, totalFileCount: 0 } };
    expect(scryerDeleteConfirm("A", true, empty).message).toContain("no files on disk");
  });

  it.each([
    [{ requiresTypedConfirmation: true }],
    [{ linkedFilm: { __typename: "LinkedFilmPreviewPayload" } }],
  ])("leaves %j to Scryer", (guard) => {
    const confirm = scryerDeleteConfirm("A", true, { ...loaded, data: { ...data, ...guard } });
    expect(confirm.disabled).toBe(true);
    expect(confirm.message).toContain("web app");
  });
});

describe("toArrHealthIssues", () => {
  const check = (source: string, status: string) => ({ source, status, message: source });
  const indexer = (name: string, error: string | null = null, isEnabled = true) => ({
    name,
    isEnabled,
    lastErrorMessage: error,
  });
  const run = (...checks: unknown[]) => ({ summaryJson: { checks } });

  it("skips a running job and ok checks", () => {
    const jobRuns = [{ summaryJson: null }, run(check("DiskSpace", "error"), check("RecycleBin", "ok"))];
    expect(toArrHealthIssues({ jobRuns, indexers: [] })).toEqual([
      { source: "DiskSpace", type: "error", message: "DiskSpace" },
    ]);
  });

  it("drops the stored indexer check once an indexer is enabled", () => {
    const jobRuns = [run(check("Indexer", "warning"))];
    expect(toArrHealthIssues({ jobRuns, indexers: [indexer("a")] })).toEqual([]);
    expect(toArrHealthIssues({ jobRuns, indexers: [indexer("a", null, false)] })).toHaveLength(1);
  });

  it("lists failing indexers once, an error only when all of them fail", () => {
    const off = indexer("c", "old", false);
    const some = [indexer("a", "timeout"), indexer("b"), off];
    expect(toArrHealthIssues({ jobRuns: [], indexers: some })).toEqual([
      { source: "Indexer", type: "warning", message: "a: timeout" },
    ]);
    const all = [indexer("a", "timeout"), indexer("b", "401"), off];
    expect(toArrHealthIssues({ jobRuns: [], indexers: all })).toEqual([
      { source: "Indexer", type: "error", message: "a: timeout\nb: 401" },
    ]);
  });

  it.each([[null], ["text"], [{}], [{ checks: "none" }], [{ checks: [null, { source: 1 }] }]])(
    "ignores a summary shaped like %j",
    (summaryJson) => {
      expect(toArrHealthIssues({ jobRuns: [{ summaryJson }], indexers: [] })).toEqual([]);
    },
  );
});

describe("toArrDiskSpace", () => {
  const root = (path: string, used: number | null, total: number | null = 2 ** 40) => ({
    path,
    libraryName: path.slice(1),
    usedBytes: used,
    totalBytes: total,
  });

  it("merges libraries on one disk, despite writes between measurements", () => {
    const roots = [root("/series", 5e11 + 80_000), root("/anime", 5e11)];
    expect(toArrDiskSpace(roots)).toEqual([
      { path: "/anime", label: "anime, series (/anime)", freeSpace: 2 ** 40 - 5e11, totalSpace: 2 ** 40 },
    ]);
  });

  it("keeps different disks apart and drops unmeasured roots", () => {
    const roots = [
      root("/a", 5e11),
      root("/b", 6e11),
      root("/c", 5e11, 2 ** 41),
      root("/d", null),
      root("/e", 0, null),
    ];
    expect(toArrDiskSpace(roots).map((d) => d.path)).toEqual(["/a", "/b", "/c"]);
  });
});
