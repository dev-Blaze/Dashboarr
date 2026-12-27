jest.mock("@/lib/http-client", () => ({
  serviceRequest: jest.fn(),
}));
const mockUrl = jest.fn();
jest.mock("@/store/config-store", () => ({
  useConfigStore: { getState: () => ({ getActiveUrl: mockUrl }) },
}));

import { serviceRequest } from "@/lib/http-client";
import {
  addScryerTitle,
  approveScryerRequest,
  dismissScryerRequest,
  getScryerRequests,
  deleteScryerTitle,
  findScryerTitles,
  getScryerAddOptions,
  getScryerCalendar,
  getScryerDeletePreview,
  grabScryerRelease,
  isStaleDeletePreview,
  lookupScryerMetadata,
  searchScryerReleases,
  getScryerEpisodes,
  getScryerFacets,
  getScryerHealth,
  getScryerImageUrl,
  getScryerHistory,
  getScryerQueue,
  getScryerStorage,
  getScryerSubtitles,
  getScryerTitle,
  getScryerTitles,
  getScryerWanted,
  getScryerWantedCount,
  removeScryerDownload,
  searchScryer,
  setScryerDownloadPaused,
  setScryerMonitored,
} from "@/services/scryer-api";

const DOWNLOAD = { clientId: "c1", clientType: "qbittorrent", downloadClientItemId: "abc" };

const mockRequest = serviceRequest as jest.Mock;

beforeEach(() => mockRequest.mockReset());

const sent = () =>
  JSON.parse(mockRequest.mock.calls[0][2].body) as { query: string; variables?: unknown };

describe("searchScryerReleases", () => {
  const RESULT = { title: "r" };
  let states: (string | null)[];
  let results: unknown[];

  const operations = () =>
    mockRequest.mock.calls.map(([, , o]) => /(?:query|mutation) (\w+)/.exec(JSON.parse(o.body).query)![1]);

  beforeEach(() => {
    jest.useFakeTimers();
    states = ["RUNNING", "COMPLETED"];
    results = [RESULT];
    mockRequest.mockImplementation(async (_service, _path, options) => {
      const { query } = JSON.parse(options.body);
      if (query.includes("ScryerStartReleaseSearch")) {
        return { data: { startInteractiveReleaseSearch: { id: "job" } } };
      }
      if (query.includes("ScryerReleaseSearchState")) {
        const state = states.length > 1 ? states.shift() : states[0];
        return { data: { interactiveReleaseSearch: state ? { state } : null } };
      }
      if (query.includes("ScryerCancelReleaseSearch")) return { data: {} };
      return { data: { interactiveReleaseSearch: { results } } };
    });
  });
  afterEach(() => jest.useRealTimers());

  it("polls the state, then reads the results once", async () => {
    const search = searchScryerReleases({ titleId: "t1", season: "2" });
    await jest.advanceTimersByTimeAsync(4000);
    await expect(search).resolves.toEqual([RESULT]);
    expect(sent().variables).toEqual({ input: { titleId: "t1", season: "2", limit: 200 } });
    expect(operations()).toEqual([
      "ScryerStartReleaseSearch",
      "ScryerReleaseSearchState",
      "ScryerReleaseSearchState",
      "ScryerReleaseSearch",
    ]);
  });

  it("cancels the server job when aborted, without the aborted signal", async () => {
    states = ["RUNNING"];
    const controller = new AbortController();
    const search = searchScryerReleases({ titleId: "t1" }, "i1", controller.signal);
    const failed = expect(search).rejects.toMatchObject({ name: "AbortError" });
    await jest.advanceTimersByTimeAsync(2000);
    controller.abort();
    mockRequest.mockRejectedValueOnce(new DOMException("Aborted", "AbortError"));
    await jest.advanceTimersByTimeAsync(2000);
    await failed;
    expect(operations().at(-1)).toBe("ScryerCancelReleaseSearch");
    expect(mockRequest.mock.calls.at(-1)![2].signal).toBeUndefined();
  });

  it("survives a failed poll without cancelling", async () => {
    states = ["COMPLETED"];
    const reply = mockRequest.getMockImplementation()!;
    let failed = false;
    mockRequest.mockImplementation(async (service, path, options) => {
      if (!failed && options.body.includes("ScryerReleaseSearchState")) {
        failed = true;
        throw new Error("Network request failed");
      }
      return reply(service, path, options);
    });
    const search = searchScryerReleases({ titleId: "t1" });
    await jest.advanceTimersByTimeAsync(4000);
    await expect(search).resolves.toEqual([RESULT]);
    expect(operations()).not.toContain("ScryerCancelReleaseSearch");
  });

  it("keeps partial results at the client's time limit", async () => {
    states = ["RUNNING"];
    const search = searchScryerReleases({ titleId: "t1" });
    await jest.advanceTimersByTimeAsync(92_000);
    await expect(search).resolves.toEqual([RESULT]);
    expect(operations().slice(-2)).toEqual(["ScryerReleaseSearch", "ScryerCancelReleaseSearch"]);
  });

  it("times out when nothing arrived", async () => {
    states = ["RUNNING"];
    results = [];
    const failed = expect(searchScryerReleases({ titleId: "t1" })).rejects.toMatchObject({
      name: "AbortError",
    });
    await jest.advanceTimersByTimeAsync(92_000);
    await failed;
  });

  it("fails when the job is gone", async () => {
    states = [null];
    const failed = expect(searchScryerReleases({ titleId: "t1" })).rejects.toThrow("expired");
    await jest.advanceTimersByTimeAsync(2000);
    await failed;
  });
});

describe("scryer-api", () => {
  it("reads a whole facet in one lean query", async () => {
    mockRequest.mockResolvedValue({ data: { titles: { hasMore: false, items: [] } } });
    await getScryerTitles("ANIME", "i1");
    expect(sent().variables).toEqual({ facet: "ANIME", limit: 10000 });
    // Per-title lookups and the server's 30/min search bucket stay out of lists.
    expect(sent().query).not.toMatch(/movieAvailability|totalCount|searchMetadata|externalSubtitles/);
  });

  it("returns the viewable facets", async () => {
    mockRequest.mockResolvedValue({
      data: { instanceFeatures: { viewableFacets: ["MOVIE"] } },
    });
    await expect(getScryerFacets()).resolves.toEqual(["MOVIE"]);
  });

  it("sets monitoring on a title", async () => {
    mockRequest.mockResolvedValue({ data: { setTitleMonitored: { id: "t1", monitored: false } } });
    await setScryerMonitored("titleId", "t1", false);
    expect(sent().variables).toEqual({ input: { titleId: "t1", monitored: false } });
  });

  it("searches with AUTOMATIC intent and returns the target count", async () => {
    mockRequest.mockResolvedValue({ data: { triggerAcquisitionSearch: { id: "j", total: 0 } } });
    await expect(searchScryer({ titleId: "t1" })).resolves.toBe(0);
    expect(sent().variables).toEqual({ input: { titleId: "t1", intent: "AUTOMATIC" } });
  });

  it("searches a season by number and an episode by its scope key", async () => {
    mockRequest.mockResolvedValue({ data: { triggerAcquisitionSearch: { id: "j", total: 1 } } });
    await searchScryer({ titleId: "t1", seasonNumber: 0 });
    expect(sent().variables).toEqual({
      input: { titleId: "t1", intent: "AUTOMATIC", seasonNumber: 0 },
    });
    mockRequest.mockClear();
    await searchScryer({ episodeId: "e1" });
    expect(sent().variables).toEqual({ input: { wantedItemId: "episode:e1" } });
  });

  it.each([
    ["season", () => setScryerMonitored("collectionId", "s1", false), { collectionId: "s1", monitored: false }],
    ["episode", () => setScryerMonitored("episodeId", "e1", true), { episodeId: "e1", monitored: true }],
    ["pause", () => setScryerDownloadPaused(DOWNLOAD, true), { clientId: "c1", downloadClientItemId: "abc" }],
    // removeData is never sent: files stay on disk, and 0.23 rejects the field.
    ["remove", () => removeScryerDownload(DOWNLOAD), { ...DOWNLOAD, isHistory: false }],
  ])("sends the %s input", async (_name, run, input) => {
    mockRequest.mockResolvedValue({ data: {} });
    await run();
    expect(sent().variables).toEqual({ input });
  });

  it("picks the pause or resume mutation", async () => {
    mockRequest.mockResolvedValue({ data: {} });
    await setScryerDownloadPaused(DOWNLOAD, false);
    expect(sent().query).toContain("mutation ScryerResume");
  });

  it("returns null for a title that is gone", async () => {
    mockRequest.mockResolvedValue({ data: { title: null } });
    await expect(getScryerTitle("nope")).resolves.toBeNull();
  });

  it("treats a vanished season as having no episodes", async () => {
    mockRequest.mockResolvedValue({ data: { collectionById: null } });
    await expect(getScryerEpisodes("s1")).resolves.toEqual([]);
  });

  it("builds an image URL on the instance's server, without a key", () => {
    mockUrl.mockReturnValue("http://nas:8080/");
    expect(getScryerImageUrl("/images/p/w250", "i2")).toBe("http://nas:8080/images/p/w250");
    expect(mockUrl).toHaveBeenCalledWith("scryer", "i2");
    expect(getScryerImageUrl(null)).toBeNull();
    mockUrl.mockReturnValue("");
    expect(getScryerImageUrl("/images/p/w250")).toBeNull();
  });

  it("counts missing items without loading a page", async () => {
    mockRequest.mockResolvedValue({ data: { wantedItems: { totalCount: 25 } } });
    await expect(getScryerWantedCount("i1")).resolves.toBe(25);
    expect(sent().query).toContain("wantedItems(wantedKind: MISSING, limit: 0)");
  });

  it("reads one page of a wanted kind", async () => {
    mockRequest.mockResolvedValue({ data: { wantedItems: { totalCount: 0, items: [] } } });
    await expect(getScryerWanted("CUTOFF_UPGRADE", "i1")).resolves.toEqual({ totalCount: 0, items: [] });
    expect(sent().variables).toEqual({ kind: "CUTOFF_UPGRADE", limit: 500 });
  });

  it("refuses the wanted list rather than showing it empty", async () => {
    mockRequest.mockResolvedValue({ errors: [{ extensions: { code: "UNAUTHORIZED" } }] });
    await expect(getScryerWanted("MISSING")).rejects.toMatchObject({ status: 403 });
  });

  it("searches a wanted row by its own id", async () => {
    mockRequest.mockResolvedValue({ data: { triggerAcquisitionSearch: { id: "j", total: 1 } } });
    await searchScryer({ wantedItemId: "title:t1" });
    expect(sent().variables).toEqual({ input: { wantedItemId: "title:t1" } });
  });

  it("approves with the requested profile and nothing else", async () => {
    mockRequest.mockResolvedValue({
      data: { approveMediaRequest: { searchError: "no indexer", claimError: null } },
    });
    await expect(approveScryerRequest("r1", "1080p", "i1")).resolves.toBe("no indexer");
    expect(sent().variables).toEqual({ input: { requestId: "r1", qualityProfileId: "1080p" } });
    expect(sent().query).not.toContain("disabledQualityProfileKeys");
  });

  it.each([
    ["approval", () => approveScryerRequest("r1", "p")],
    ["dismissal", () => dismissScryerRequest("r1")],
  ])("throws on a refused %s", async (_name, run) => {
    mockRequest.mockResolvedValue({
      data: {},
      errors: [{ extensions: { code: "UNAUTHORIZED" } }],
    });
    await expect(run()).rejects.toMatchObject({ status: 403 });
  });

  it("reads subtitle files on their own, and throws when refused", async () => {
    mockRequest.mockResolvedValue({ data: { externalSubtitles: [] } });
    await expect(getScryerSubtitles("t1", "i1")).resolves.toEqual([]);
    expect(sent().variables).toEqual({ titleId: "t1" });
    mockRequest.mockResolvedValue({ errors: [{ extensions: { code: "UNAUTHORIZED" } }] });
    await expect(getScryerSubtitles("t1")).rejects.toMatchObject({ status: 403 });
  });

  it("asks for a date range without the 0.24-only filter", async () => {
    mockRequest.mockResolvedValue({ data: { calendarEpisodes: [] } });
    await expect(getScryerCalendar("2026-12-01", "2026-12-31", "i1")).resolves.toEqual([]);
    expect(sent().variables).toEqual({ startDate: "2026-12-01", endDate: "2026-12-31" });
    expect(sent().query).not.toContain("filter");
  });

  it("orders a day by series, then season and episode number", async () => {
    const row = (titleName: string, seasonNumber: string | null, episodeNumber: string | null) => ({
      titleId: titleName,
      titleName,
      seasonNumber,
      episodeNumber,
    });
    const calendarEpisodes = [
      row("Harbor", "1", "10"),
      row("Lantern", "1", "7"),
      row("Lantern", "1", "SP1"),
      row("Lantern", "1", "2"),
      row("Lantern", "0", "9"),
      row("Aurora", null, null),
      row("Harbor", "1", "9"),
    ];
    mockRequest.mockResolvedValue({ data: { calendarEpisodes } });
    const rows = await getScryerCalendar("a", "b");
    expect(rows.map((r) => [r.titleName, r.seasonNumber, r.episodeNumber].join(" "))).toEqual([
      "Aurora  ",
      "Harbor 1 9",
      "Harbor 1 10",
      "Lantern 0 9",
      "Lantern 1 2",
      "Lantern 1 7",
      "Lantern 1 SP1",
    ]);
  });

  it("finds titles with one lean query", async () => {
    mockRequest.mockResolvedValue({ data: { titles: { items: [] } } });
    await expect(findScryerTitles("dune", "i1")).resolves.toEqual([]);
    expect(sent().variables).toEqual({ query: "dune" });
    expect(sent().query).not.toContain("totalCount");
  });

  it("reads the health job and the indexers in one request", async () => {
    mockRequest.mockResolvedValue({ data: { jobRuns: [], indexers: [] } });
    await getScryerHealth("i1");
    expect(mockRequest).toHaveBeenCalledTimes(1);
    // Never the fields that can carry credentials.
    expect(sent().query).not.toMatch(/baseUrl|config|storedSecretKeys/);
  });

  it("reads the storage roots on their own", async () => {
    mockRequest.mockResolvedValue({ data: { storageRoots: [] } });
    await expect(getScryerStorage("i1")).resolves.toEqual([]);
    expect(sent().query).not.toMatch(/jobRuns|indexers/);
  });

  it("reads both queue roots in one request", async () => {
    mockRequest.mockResolvedValue({ data: {} });
    await getScryerQueue();
    expect(mockRequest).toHaveBeenCalledTimes(1);
    expect(sent().query).toMatch(/downloadQueuePage\([^)]*scryerSubmittedOnly: false/);
    expect(sent().query).toContain("downloadImport(");
  });

  it("falls back to the active queue without the import permission", async () => {
    mockRequest
      .mockResolvedValueOnce({ errors: [{ extensions: { code: "UNAUTHORIZED" } }] })
      .mockResolvedValueOnce({ data: { downloadQueuePage: { items: [] } } });
    await expect(getScryerQueue()).resolves.toMatchObject({ downloadImport: { items: [] } });
    const imports = () =>
      mockRequest.mock.calls.map(([, , o]) => JSON.parse(o.body).variables.imports);
    expect(imports()).toEqual([true, false]);
    // Remembered: the next poll is one request.
    mockRequest.mockResolvedValueOnce({ data: { downloadQueuePage: { items: [] } } });
    await getScryerQueue();
    expect(imports()).toEqual([true, false, false]);
  });

  it("groups history events and filters by title only when asked", async () => {
    mockRequest.mockResolvedValue({ data: { titleHistory: { items: [] } } });
    await getScryerHistory();
    expect(sent().variables).toEqual({ filter: { limit: 200, groupByEvent: true } });
    mockRequest.mockClear();
    await getScryerHistory("t1");
    expect(sent().variables).toEqual({
      filter: { limit: 200, groupByEvent: true, titleIds: ["t1"] },
    });
  });

  it("keeps search-bucket fields out of routine reads", async () => {
    mockRequest.mockResolvedValue({ data: { titleHistory: { items: [] } } });
    await Promise.all([
      getScryerTitle("t1"),
      findScryerTitles("dune").catch(() => {}),
      getScryerCalendar("a", "b").catch(() => {}),
      getScryerQueue(),
      getScryerWantedCount().catch(() => {}),
      getScryerWanted("MISSING").catch(() => {}),
      getScryerRequests().catch(() => {}),
      getScryerEpisodes("c1").catch(() => {}),
      getScryerHealth(),
      getScryerStorage(),
      getScryerHistory(),
      getScryerDeletePreview("t1").catch(() => {}),
    ]);
    for (const [, , options] of mockRequest.mock.calls) {
      expect(options.body).not.toMatch(/searchMetadata|searchReleases|externalSubtitles/);
    }
  });

  it("looks titles up by facet", async () => {
    mockRequest.mockResolvedValue({ data: { searchMetadata: [] } });
    await lookupScryerMetadata("dune", "MOVIE");
    expect(sent().variables).toEqual({ query: "dune", type: "MOVIE" });
  });

  it("flattens the add options", async () => {
    const library = { id: "a", name: "Anime", roots: [] };
    mockRequest.mockResolvedValue({
      data: { libraries: [library], qualityProfileSettings: { profiles: [{ id: "4k", name: "4K" }] } },
    });
    await expect(getScryerAddOptions("ANIME")).resolves.toEqual({
      libraries: [library],
      profiles: [{ id: "4k", name: "4K" }],
    });
  });

  const refusal = [{ message: "unauthorized", extensions: { code: "UNAUTHORIZED" } }];
  it.each([
    ["a refused request", { data: null, errors: refusal }],
    ["partial data", { data: { libraries: [] }, errors: refusal }],
    ["no manageable library", { data: { libraries: [], qualityProfileSettings: { profiles: [] } } }],
  ])("says the key may not add on %s", async (_, response) => {
    mockRequest.mockResolvedValue(response);
    await expect(getScryerAddOptions("ANIME")).rejects.toMatchObject({
      status: 403,
      message: "This API key is not allowed to add titles here.",
    });
  });

  it("deletes files only with a preview fingerprint", async () => {
    mockRequest.mockResolvedValue({ data: {} });
    await deleteScryerTitle("t1");
    expect(sent().variables).toEqual({ input: { titleId: "t1", deleteFilesOnDisk: false } });
    mockRequest.mockClear();
    await deleteScryerTitle("t1", "abc");
    expect(sent().variables).toEqual({
      input: { titleId: "t1", deleteFilesOnDisk: true, previewFingerprint: "abc" },
    });
  });

  it("recognises a stale delete preview", async () => {
    mockRequest.mockResolvedValue({
      errors: [{ message: "stale", extensions: { reason: "TITLE_DELETE_PREVIEW_STALE" } }],
    });
    const error = await deleteScryerTitle("t1", "old").catch((e: unknown) => e);
    expect(isStaleDeletePreview(error)).toBe(true);
    expect(isStaleDeletePreview(new Error("other"))).toBe(false);
  });

  it("treats a grab conflict as a failure", async () => {
    const input = { titleId: "t1", candidateToken: "tok", scope: { title: true } };
    mockRequest.mockResolvedValueOnce({
      data: { queueExistingTitleDownload: { status: "QUEUED", conflict: null } },
    });
    await expect(grabScryerRelease(input)).resolves.toBeUndefined();
    expect(sent().variables).toEqual({ input });
    mockRequest.mockResolvedValueOnce({
      data: {
        queueExistingTitleDownload: { status: "CONFLICT", conflict: { sourceTitle: "Old.One" } },
      },
    });
    await expect(grabScryerRelease(input)).rejects.toThrow("Already downloading: Old.One");
  });

  it.each([
    ["monitor", () => setScryerMonitored("titleId", "t1", true)],
    ["add", () => addScryerTitle({} as Parameters<typeof addScryerTitle>[0])],
    ["grab", () => grabScryerRelease({ titleId: "t", candidateToken: "c", scope: { title: true } })],
    ["delete", () => deleteScryerTitle("t1")],
    ["search", () => searchScryer({ titleId: "t1" })],
    ["season", () => setScryerMonitored("collectionId", "s1", true)],
    ["episode", () => setScryerMonitored("episodeId", "e1", true)],
    ["pause", () => setScryerDownloadPaused(DOWNLOAD, true)],
    ["remove", () => removeScryerDownload(DOWNLOAD)],
  ])("fails a %s mutation that carries errors alongside data", async (_name, run) => {
    mockRequest.mockResolvedValue({ data: {}, errors: [{ message: "Refused" }] });
    await expect(run()).rejects.toThrow("Refused");
  });
});
