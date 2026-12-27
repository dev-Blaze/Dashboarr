import { BAR_KIND_COLOR } from "@/lib/arr-poster-status";
import type { RatingsBundle } from "@/lib/types";
import { formatBytes, formatRuntime } from "@/lib/utils";
import type { MediaStat } from "@/components/common/media-stats-strip";
import type { BadgeVariant } from "@/components/ui/badge";
import type { PosterStatus } from "@/components/common/library-collection";
import type {
  ScryerCollection,
  ScryerEpisode,
  ScryerFacet,
  ScryerTitle,
  ScryerTitleDetail,
  ScryerTitles,
} from "@/services/scryer-api";
import type { ScryerSortKey } from "@/store/sort-store";

/** The title screen. `facet`, when known, saves a series its file list. */
export function scryerTitleHref(id: string, instanceId: string | null, facet?: ScryerFacet) {
  const params = [instanceId && `instanceId=${instanceId}`, facet && `facet=${facet}`];
  return `/scryer-title/${id}?${params.filter(Boolean).join("&")}`;
}

const FACETS: { value: ScryerFacet; label: string }[] = [
  { value: "MOVIE", label: "Movies" },
  { value: "SERIES", label: "Series" },
  { value: "ANIME", label: "Anime" },
];

/** The facets this key may see; all of them while that is still unknown. */
export function scryerFacetOptions(viewable?: readonly ScryerFacet[]) {
  return FACETS.filter((f) => !viewable || viewable.includes(f.value));
}

/** "IMPORT_BLOCKED" -> "Import blocked". */
export function sentenceCase(value: string): string {
  const words = value.toLowerCase().replace(/_/g, " ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export function collectionLabel(c: ScryerCollection): string {
  if (c.label) return c.collectionType === "SEASON" && /^\d+$/.test(c.label) ? `Season ${c.label}` : c.label;
  if (c.collectionType === "SPECIALS") return "Specials";
  return c.collectionType === "SEASON" ? `Season ${c.collectionIndex}` : c.collectionIndex;
}

/** Numbers the server sends as text: "2" before "10", anything else last. */
export function compareNumbers(a: string | null, b: string | null): number {
  const rank = (value: string | null) => (value && !isNaN(Number(value)) ? Number(value) : Infinity);
  // Two infinities make NaN: a tie.
  return rank(a) - rank(b) || 0;
}

export function sortNumerically<T>(items: readonly T[], key: (item: T) => string | null): T[] {
  return [...items].sort((a, b) => compareNumbers(key(a), key(b)));
}

/** The number season search takes, or null where it does not apply. */
export function seasonNumberOf(c: ScryerCollection): number | null {
  return c.collectionType === "SEASON" && /^\d+$/.test(c.collectionIndex)
    ? Number(c.collectionIndex)
    : null;
}

/** Availability of one episode in words. `today` is a local YYYY-MM-DD. */
export function episodeState(e: ScryerEpisode, today: string): string {
  const { state, primaryQualityLabel } = e.mediaAvailability;
  if (state === "AVAILABLE") return primaryQualityLabel ?? "Downloaded";
  // airDate is a plain date: compare as text, never through new Date().
  if (state === "MISSING" && e.airDate && e.airDate > today) return "Unaired";
  return sentenceCase(state);
}

export function scryerMetaLine(t: ScryerTitleDetail): string {
  return [t.year, t.runtimeMinutes ? formatRuntime(t.runtimeMinutes) : null, t.network]
    .filter(Boolean)
    .join(" · ");
}

/** IMDb and TMDB only, on the 0-10 scale the hero chips expect. */
export function scryerRatings(t: ScryerTitleDetail): {
  ratings: RatingsBundle;
  links: { imdb?: string; tmdb?: string };
} {
  const find = (source: string) => t.ratings.externalRatings.find((r) => r.source === source);
  const imdb = find("imdb");
  const tmdb = find("tmdb");
  return {
    ratings: {
      imdb: imdb && { value: imdb.normalized },
      tmdb: tmdb && { value: tmdb.normalized },
    },
    links: { imdb: imdb?.url || undefined, tmdb: tmdb?.url || undefined },
  };
}

export function scryerStatusBadge(
  t: ScryerTitleDetail,
): { label: string; variant: BadgeVariant } {
  if (t.episodesExpected === 0) return { label: "Nothing expected yet", variant: "info" };
  if (t.episodesExpected != null) {
    const onDisk = t.episodesOnDisk ?? 0;
    return onDisk >= t.episodesExpected
      ? { label: "Complete", variant: "success" }
      : { label: `${t.episodesExpected - onDisk} missing`, variant: "missing" };
  }
  if (t.sizeBytes) return { label: "Downloaded", variant: "success" };
  return t.movieAvailability?.status === "waiting"
    ? { label: "Not available yet", variant: "info" }
    : { label: "Missing", variant: "missing" };
}

export function scryerStats(t: ScryerTitleDetail): MediaStat[] {
  return [
    { label: "Status", value: t.contentStatus ?? "" },
    t.episodesExpected == null
      ? { label: "Quality", value: t.currentQualityTier ?? "" }
      : { label: "Episodes", value: t.episodesExpected ? `${t.episodesOnDisk ?? 0}/${t.episodesExpected}` : "" },
    { label: "Size", value: t.sizeBytes ? formatBytes(t.sizeBytes) : "" },
  ];
}

/** A Scryer title in the shape MonitoredLibraryGrid and the library search take. */
export interface ScryerItem {
  id: string;
  title: string;
  sortTitle: string;
  year: number;
  added: number;
  monitored: boolean;
  size: number;
  released: boolean;
  // Undefined for movies.
  episodes?: { onDisk: number; expected: number };
  images: { coverType: string; url: string; remoteUrl: string }[];
}

export function toScryerItem(t: ScryerTitle): ScryerItem {
  return {
    id: t.id,
    title: t.name,
    sortTitle: t.sortTitle || t.name,
    year: t.year ?? 0,
    added: Date.parse(t.createdAt) || 0,
    monitored: t.monitored,
    size: t.sizeBytes ?? 0,
    released: t.contentStatus?.toLowerCase() === "released",
    episodes:
      t.episodesExpected == null
        ? undefined
        : { onDisk: t.episodesOnDisk ?? 0, expected: t.episodesExpected },
    images: [{ coverType: "poster", url: t.posterUrl ?? "", remoteUrl: "" }],
  };
}

export function toScryerLibrary({ items, hasMore }: ScryerTitles) {
  return { items: items.map(toScryerItem), hasMore };
}

export function compareScryer(a: ScryerItem, b: ScryerItem, sort: ScryerSortKey): number {
  switch (sort) {
    case "added-desc":
      return b.added - a.added;
    case "added-asc":
      return a.added - b.added;
    case "title-asc":
      return a.sortTitle.localeCompare(b.sortTitle);
    case "title-desc":
      return b.sortTitle.localeCompare(a.sortTitle);
    case "year-desc":
      return b.year - a.year;
    case "year-asc":
      return a.year - b.year;
    case "size-desc":
      return b.size - a.size;
    case "size-asc":
      return a.size - b.size;
  }
}

/** Has everything it should: a file, or every expected episode. */
function isComplete(i: ScryerItem): boolean {
  return i.episodes ? i.episodes.onDisk >= i.episodes.expected : i.size > 0;
}

/** Monitored, out, and not on disk (the "Missing" filter, as in the *arr tabs). */
export function scryerIsMissing(i: ScryerItem): boolean {
  return i.monitored && !isComplete(i) && (!!i.episodes || i.released);
}

export function scryerFooter(i: ScryerItem): string {
  return [i.year || null, i.episodes?.expected ? `${i.episodes.onDisk}/${i.episodes.expected}` : null]
    .filter(Boolean)
    .join(" · ");
}

export function scryerPosterStatus(i: ScryerItem): PosterStatus {
  // Nothing to have yet: unreleased, or no episode is expected (0/0).
  const waiting = i.episodes ? !i.episodes.expected : !i.size && !i.released;
  const kind = waiting
    ? "primary"
    : isComplete(i)
      ? "success"
      : i.monitored
        ? "danger"
        : "warning";
  return {
    barColor: BAR_KIND_COLOR[kind],
    cornerColor: null,
    progress: i.episodes?.expected
      ? (i.episodes.onDisk / i.episodes.expected) * 100
      : undefined,
  };
}
