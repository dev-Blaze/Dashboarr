jest.mock("@/lib/http-client", () => ({
  serviceRequest: jest.fn(),
}));
const mockUrl = jest.fn();
jest.mock("@/store/config-store", () => ({
  useConfigStore: { getState: () => ({ getActiveUrl: mockUrl }) },
}));

import { serviceRequest } from "@/lib/http-client";
import {
  getScryerEpisodes,
  getScryerFacets,
  getScryerImageUrl,
  getScryerHistory,
  getScryerQueue,
  getScryerTitle,
  getScryerTitles,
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

describe("scryer-api", () => {
  it("reads a whole facet in one lean query", async () => {
    mockRequest.mockResolvedValue({ data: { titles: { hasMore: false, items: [] } } });
    await getScryerTitles("ANIME", "i1");
    expect(sent().variables).toEqual({ facet: "ANIME", limit: 10000 });
    // Per-title lookups and the server's 30/min search bucket stay out of lists.
    expect(sent().query).not.toMatch(/movieAvailability|totalCount|searchMetadata/);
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
      getScryerQueue(),
      getScryerWantedCount().catch(() => {}),
      getScryerEpisodes("c1").catch(() => {}),
      getScryerHistory(),
    ]);
    for (const [, , options] of mockRequest.mock.calls) {
      expect(options.body).not.toMatch(/searchMetadata|searchReleases/);
    }
  });

  it.each([
    ["monitor", () => setScryerMonitored("titleId", "t1", true)],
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
