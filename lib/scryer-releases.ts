import type { ArrRelease } from "@/lib/types";
import type { ScryerQueueScope, ScryerReleaseResult } from "@/services/scryer-api";

/** An ArrRelease the shared picker can show, plus what a grab needs. */
export interface ScryerRelease extends ArrRelease {
  scope: ScryerQueueScope;
}

/** The grab input for the scope the search judged this release for. */
export function scryerQueueScope(scope: ScryerReleaseResult["queueScope"]): ScryerQueueScope {
  if (scope?.episodeId) return { episode: scope.episodeId };
  if (scope?.episodeIds?.length) return { episodeSet: scope.episodeIds };
  if (scope?.collectionId) return { collection: scope.collectionId };
  if (scope?.seriesMovieLinkId) return { seriesMovie: scope.seriesMovieLinkId };
  return { title: true };
}

function protocolOf(sourceKind: string | null): ArrRelease["protocol"] {
  if (sourceKind?.startsWith("NZB_")) return "usenet";
  return sourceKind === "TORRENT_FILE" || sourceKind === "MAGNET_URI" ? "torrent" : "unknown";
}

/** `guid` carries the candidate token; a release without one cannot be grabbed. */
export function toScryerReleases(
  results: readonly ScryerReleaseResult[],
  now = Date.now(),
): ScryerRelease[] {
  return results.flatMap((r) => {
    if (!r.candidateToken) return [];
    const published = r.publishedAt ? Date.parse(r.publishedAt) : NaN;
    const minutes = Number.isNaN(published) ? 0 : Math.max(0, (now - published) / 60_000);
    const decision = r.qualityProfileDecision;
    return [
      {
        guid: r.candidateToken,
        indexerId: 0,
        indexer: r.source,
        title: r.title,
        size: r.sizeBytes ?? 0,
        age: minutes / 1440,
        ageHours: minutes / 60,
        ageMinutes: minutes,
        publishDate: r.publishedAt ?? "",
        quality: { quality: { id: 0, name: r.parsedRelease?.quality ?? "Unknown" } },
        releaseGroup: r.parsedRelease?.releaseGroup ?? undefined,
        protocol: protocolOf(r.sourceKind),
        seeders: r.seeders ?? undefined,
        leechers: r.leechers ?? undefined,
        customFormatScore: decision?.releaseScore,
        // Unjudged is not rejected.
        rejected: decision?.allowed === false,
        rejections: decision?.blockCodes.map((code) => code.replace(/_/g, " ")),
        scope: scryerQueueScope(r.queueScope),
      },
    ];
  });
}
