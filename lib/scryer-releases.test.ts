import { scryerQueueScope, toScryerReleases } from "@/lib/scryer-releases";
import type { ScryerReleaseResult } from "@/services/scryer-api";

const NOW = Date.parse("2026-12-26T12:00:00Z");

const result = (extra: Partial<ScryerReleaseResult> = {}): ScryerReleaseResult => ({
  source: "Indexer",
  title: "Some.Release.1080p",
  sourceKind: "TORRENT_FILE",
  sizeBytes: 1000,
  publishedAt: "2026-12-24T12:00:00Z",
  seeders: 5,
  leechers: null,
  candidateToken: "token",
  parsedRelease: { quality: "1080p", releaseGroup: "GRP" },
  qualityProfileDecision: { allowed: true, blockCodes: [], releaseScore: 12 },
  queueScope: null,
  ...extra,
});

describe("toScryerReleases", () => {
  it("maps a result, keeping the token as the guid", () => {
    expect(toScryerReleases([result()], NOW)[0]).toMatchObject({
      guid: "token",
      indexer: "Indexer",
      size: 1000,
      age: 2,
      ageHours: 48,
      protocol: "torrent",
      quality: { quality: { name: "1080p" } },
      customFormatScore: 12,
      rejected: false,
      scope: { title: true },
    });
  });

  it("drops releases that cannot be grabbed", () => {
    expect(toScryerReleases([result({ candidateToken: null })], NOW)).toEqual([]);
  });

  it("rejects only a refused release, and words its codes", () => {
    const [unjudged, refused] = toScryerReleases(
      [
        result({ qualityProfileDecision: null }),
        result({
          qualityProfileDecision: {
            allowed: false,
            blockCodes: ["quality_not_allowed"],
            releaseScore: -5,
          },
        }),
      ],
      NOW,
    );
    expect(unjudged.rejected).toBe(false);
    expect(refused).toMatchObject({ rejected: true, rejections: ["quality not allowed"] });
  });

  it.each([
    ["NZB_URL", "usenet"],
    ["MAGNET_URI", "torrent"],
    [null, "unknown"],
  ])("reads %s as %s", (sourceKind, protocol) => {
    expect(toScryerReleases([result({ sourceKind })], NOW)[0].protocol).toBe(protocol);
  });
});

describe("scryerQueueScope", () => {
  it.each([
    [{ episodeId: "e" }, { episode: "e" }],
    [{ episodeIds: ["a", "b"] }, { episodeSet: ["a", "b"] }],
    [{ collectionId: "c" }, { collection: "c" }],
    [{ seriesMovieLinkId: "m" }, { seriesMovie: "m" }],
    [{}, { title: true }],
    [null, { title: true }],
  ])("sends exactly one scope key for %j", (scope, input) => {
    expect(scryerQueueScope(scope)).toEqual(input);
  });
});
