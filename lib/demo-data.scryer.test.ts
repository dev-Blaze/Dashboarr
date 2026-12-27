// Demo mode routes by the operation name in the POSTed body, so drive the real
// documents through the real client.
jest.mock("@/lib/http-client", () => ({
  serviceRequest: jest.fn(async (serviceId, path, options) =>
    jest
      .requireActual("@/lib/demo-data")
      .getDemoResponse(serviceId, path, undefined, options.body, options.method),
  ),
}));

import {
  scryerIsMissing,
  toScryerLibrary,
} from "@/lib/scryer-normalize";
import {
  getScryerFacets,
  getScryerTitles,
  searchScryer,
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

  it("accepts the mutations", async () => {
    await expect(setScryerMonitored("titleId", "demo-movie-1", false)).resolves.not.toThrow();
    await expect(searchScryer({ titleId: "demo-movie-1" })).resolves.toBe(1);
  });
});
