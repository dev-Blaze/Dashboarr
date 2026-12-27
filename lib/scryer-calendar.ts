import { BAR_KIND_COLOR } from "@/lib/arr-poster-status";
import { scryerEpisodeCode, scryerTitleHref } from "@/lib/scryer-normalize";
import { isSeasonPremiere } from "@/lib/season-premiere";
import { localDateKey } from "@/lib/utils";
import type { ScryerCalendarRow, ScryerFacet } from "@/services/scryer-api";

/** A Scryer calendar entry, ready for the calendar rows and the home widgets. */
export interface ScryerCalendarItem {
  id: string;
  kind: "episode" | "movie";
  date: string;
  title: string;
  subtitle: string;
  premiere: boolean;
  images: { coverType: string; url: string; remoteUrl: string }[];
  hasFile: boolean;
  barColor: string;
  route: string;
}

// By day only: Scryer has no air time, so today's entry is not late yet.
function barColor(row: ScryerCalendarRow, hasFile: boolean, late: boolean): string {
  if (hasFile) return BAR_KIND_COLOR.success;
  if (!row.monitored) return BAR_KIND_COLOR.default;
  return late ? BAR_KIND_COLOR.danger : BAR_KIND_COLOR.primary;
}

/**
 * The server has no monitored argument before 0.24, so unmonitored entries are
 * dropped here, as Sonarr and Radarr do unless asked for them.
 */
export function toScryerCalendar(
  rows: readonly ScryerCalendarRow[],
  instanceId: string,
  includeUnmonitored = false,
): ScryerCalendarItem[] {
  const today = localDateKey();
  return rows.flatMap((row) => {
    if (!row.airDate || (!row.monitored && !includeUnmonitored)) return [];
    const hasFile = row.mediaAvailability.state === "AVAILABLE";
    const isMovie = row.titleFacet === "movie";
    const code = scryerEpisodeCode(row.seasonNumber, row.episodeNumber);
    return [
      {
        id: row.id,
        kind: isMovie ? "movie" : "episode",
        date: row.airDate,
        title: row.titleName,
        subtitle: isMovie
          ? row.airDateEstimated
            ? "Movie • Estimated date"
            : "Movie"
          : [code, row.episodeTitle].filter(Boolean).join(" — "),
        premiere:
          !isMovie &&
          isSeasonPremiere({
            seasonNumber: Number(row.seasonNumber),
            episodeNumber: Number(row.episodeNumber),
          }),
        // No remoteUrl: every Scryer image is served by the user's own server.
        images: [
          { coverType: "poster", url: row.imageUrl ?? "", remoteUrl: "" },
          { coverType: "fanart", url: row.titleBackgroundUrl ?? "", remoteUrl: "" },
        ],
        hasFile,
        barColor: barColor(row, hasFile, row.airDate < today),
        route: scryerTitleHref(
          row.titleId,
          instanceId,
          row.titleFacet.toUpperCase() as ScryerFacet,
        ),
      } as const,
    ];
  });
}
