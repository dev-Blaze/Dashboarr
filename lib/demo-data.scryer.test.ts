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

import { scryerArrQueueAdapter } from "@/lib/arr-queue-adapters/scryer";
import {
  scryerIsMissing,
  toScryerLibrary,
} from "@/lib/scryer-normalize";
import {
  getScryerEpisodes,
  getScryerFacets,
  getScryerHistory,
  getScryerQueue,
  getScryerTitle,
  getScryerTitles,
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

  it("accepts the mutations", async () => {
    await expect(setScryerMonitored("titleId", "demo-movie-1", false)).resolves.not.toThrow();
    await expect(searchScryer({ titleId: "demo-movie-1" })).resolves.toBe(1);
  });
});
