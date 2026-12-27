// Demo mode routes by the operation name in the POSTed body, so drive the real
// documents through the real client.
jest.mock("@/lib/http-client", () => ({
  serviceRequest: jest.fn(async (serviceId, path, options) =>
    jest
      .requireActual("@/lib/demo-data")
      .getDemoResponse(serviceId, path, undefined, options.body, options.method),
  ),
}));
jest.mock("@/store/config-store", () => ({
  useConfigStore: { getState: () => ({ getActiveUrl: () => "http://demo" }) },
}));

import { getDateOffset } from "@/lib/utils";
import { scryerArrQueueAdapter } from "@/lib/arr-queue-adapters/scryer";
import { toScryerCalendar } from "@/lib/scryer-calendar";
import {
  scryerCanApprove,
  scryerIsMissing,
  scryerLanguages,
  scryerWantedEpisode,
  toArrDiskSpace,
  toArrHealthIssues,
  toScryerLibrary,
} from "@/lib/scryer-normalize";
import { toScryerReleases } from "@/lib/scryer-releases";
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
  lookupScryerMetadata,
  searchScryerReleases,
  getScryerEpisodes,
  getScryerFacets,
  getScryerHealth,
  getScryerHistory,
  getScryerQueue,
  getScryerStorage,
  getScryerSubtitles,
  getScryerTitle,
  getScryerTitles,
  getScryerWanted,
  removeScryerDownload,
  searchScryer,
  setScryerDownloadPaused,
  setScryerMonitored,
} from "@/services/scryer-api";

describe("Scryer demo data", () => {
  it("serves a library for every facet", async () => {
    for (const facet of await getScryerFacets()) {
      const { items } = toScryerLibrary(await getScryerTitles(facet));
      expect(items.length).toBeGreaterThan(0);
      expect(items.some(scryerIsMissing)).toBe(true);
    }
  });

  it("serves a detail page with seasons and episodes", async () => {
    await expect(getScryerTitle("demo-movie-1")).resolves.toMatchObject({
      facet: "MOVIE",
      collections: [],
      mediaFiles: [expect.objectContaining({ resolution: "1080p" })],
    });
    const series = await getScryerTitle("demo-series-1");
    expect(series!.collections).toHaveLength(2);
    await expect(getScryerEpisodes(series!.collections[0].id)).resolves.toHaveLength(4);
    await expect(getScryerTitle("gone")).resolves.toBeNull();
  });

  it("serves a queue with an issue, and history per title", async () => {
    const items = scryerArrQueueAdapter.toItems(await getScryerQueue(), "demo");
    expect(items.some((i) => i.severity)).toBe(true);
    expect(items.some((i) => i.client?.canPause)).toBe(true);
    expect(items.some((i) => i.client?.canResume)).toBe(true);
    const wanted = await scryerArrQueueAdapter.fetchWanted("demo");
    expect(scryerArrQueueAdapter.wantedCount(wanted)).toBeGreaterThan(0);
    const all = await getScryerHistory();
    const one = await getScryerHistory("demo-movie-1");
    expect(one.length).toBeGreaterThan(0);
    expect(one.length).toBeLessThan(all.length);
  });

  it("accepts the queue and child mutations", async () => {
    const download = { clientId: "c", clientType: "qbittorrent", downloadClientItemId: "d" };
    await expect(setScryerDownloadPaused(download, true)).resolves.not.toThrow();
    await expect(setScryerDownloadPaused(download, false)).resolves.not.toThrow();
    await expect(removeScryerDownload(download)).resolves.not.toThrow();
    await expect(setScryerMonitored("collectionId", "s", true)).resolves.not.toThrow();
    await expect(setScryerMonitored("episodeId", "e", true)).resolves.not.toThrow();
    await expect(searchScryer({ episodeId: "e" })).resolves.toBe(1);
  });

  it("serves wanted rows of both kinds that can be searched", async () => {
    const missing = await getScryerWanted("MISSING");
    expect(missing.totalCount).toBe(missing.items.length);
    expect(missing.items.map(scryerWantedEpisode)).toContain("S02E03 · Chapter 3");
    await expect(getScryerWanted("CUTOFF_UPGRADE")).resolves.toMatchObject({ totalCount: 2 });
    await expect(searchScryer({ wantedItemId: missing.items[0].id })).resolves.toBe(1);
  });

  it("serves requests, one of them approvable only in Scryer", async () => {
    const requests = await getScryerRequests();
    expect(requests.map(scryerCanApprove)).toEqual([false, true, true]);
    await expect(approveScryerRequest("demo-request-2", "1080p")).resolves.toBeNull();
    await expect(dismissScryerRequest("demo-request-3")).resolves.not.toThrow();
    expect((await getScryerRequests()).map((r) => r.id)).toEqual(["demo-request-1"]);
  });

  it("serves subtitles inside and beside a movie and an episode", async () => {
    const states = async (files: Parameters<typeof scryerLanguages>[0], titleId: string) =>
      scryerLanguages(files, await getScryerSubtitles(titleId))!.subtitles!.map((c) => c.state);
    const movie = await getScryerTitle("demo-movie-1");
    await expect(states(movie!.mediaFiles!, "demo-movie-1")).resolves.toEqual(["present", "embedded"]);
    const [first] = await getScryerEpisodes("demo-series-1-s1");
    await expect(states(first.mediaFiles, "demo-series-1")).resolves.toEqual(["present", "embedded"]);
  });

  it("serves a calendar of episodes and movies from today on", async () => {
    const items = toScryerCalendar(await getScryerCalendar("a", "b"), "demo");
    expect(items.map((i) => i.kind)).toEqual(["episode", "episode", "movie"]);
    expect(items.every((i) => i.date >= getDateOffset(0))).toBe(true);
  });

  it("finds titles by name across facets", async () => {
    await expect(findScryerTitles("lantern")).resolves.toMatchObject([{ id: "demo-series-1" }]);
    await expect(findScryerTitles("zzz")).resolves.toEqual([]);
  });

  it("serves a health warning and a failing indexer", async () => {
    const issues = toArrHealthIssues(await getScryerHealth());
    expect(issues.map((i) => [i.source, i.type])).toEqual([
      ["DiskSpace", "warning"],
      ["Indexer", "warning"],
    ]);
  });

  it("serves two disks behind three libraries", async () => {
    const disks = toArrDiskSpace(await getScryerStorage());
    expect(disks.map((d) => d.label)).toEqual(["Movies, Series (/data/movies)", "Anime (/mnt/anime)"]);
  });

  it("serves the add flow", async () => {
    const found = await lookupScryerMetadata("demo", "MOVIE");
    expect(found.some((r) => r.presentInLibraryIds.length)).toBe(true);
    const { libraries, profiles } = await getScryerAddOptions("SERIES");
    expect(libraries[0].roots).toHaveLength(1);
    expect(profiles.map((p) => p.id)).toContain(libraries[0].qualityProfileId);
    const input = { name: "x" } as Parameters<typeof addScryerTitle>[0];
    await expect(addScryerTitle(input)).resolves.toBe(false);
  });

  it("serves a release search, a grab and a delete", async () => {
    const releases = toScryerReleases(await searchScryerReleases({ titleId: "demo-movie-1" }));
    expect(releases.some((r) => r.rejected)).toBe(true);
    expect(releases.some((r) => !r.rejected)).toBe(true);
    const [first] = releases;
    await expect(
      grabScryerRelease({ titleId: "t", candidateToken: first.guid, scope: first.scope }),
    ).resolves.not.toThrow();
    const { fingerprint, totalFileCount } = await getScryerDeletePreview("demo-movie-1");
    expect(totalFileCount).toBe(1);
    await expect(getScryerDeletePreview("demo-series-1")).resolves.toMatchObject({
      totalFileCount: 14,
    });
    await expect(deleteScryerTitle("demo-movie-1", fingerprint)).resolves.not.toThrow();
  });

  it("accepts the mutations", async () => {
    await expect(setScryerMonitored("titleId", "demo-movie-1", false)).resolves.not.toThrow();
    await expect(searchScryer({ titleId: "demo-movie-1" })).resolves.toBe(1);
  });
});
