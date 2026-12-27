jest.mock("@/lib/http-client", () => ({
  serviceRequest: jest.fn(),
}));

import { serviceRequest } from "@/lib/http-client";
import {
  getScryerFacets,
  getScryerTitles,
  searchScryer,
  setScryerMonitored,
} from "@/services/scryer-api";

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

  it.each([
    ["monitor", () => setScryerMonitored("titleId", "t1", true)],
    ["search", () => searchScryer({ titleId: "t1" })],
  ])("fails a %s mutation that carries errors alongside data", async (_name, run) => {
    mockRequest.mockResolvedValue({ data: {}, errors: [{ message: "Refused" }] });
    await expect(run()).rejects.toThrow("Refused");
  });
});
