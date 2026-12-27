import { BAR_KIND_COLOR } from "@/lib/arr-poster-status";
import type { PosterStatus } from "@/components/common/library-collection";
import type {
  ScryerFacet,
  ScryerTitle,
  ScryerTitles,
} from "@/services/scryer-api";
import type { ScryerSortKey } from "@/store/sort-store";

const FACETS: { value: ScryerFacet; label: string }[] = [
  { value: "MOVIE", label: "Movies" },
  { value: "SERIES", label: "Series" },
  { value: "ANIME", label: "Anime" },
];

/** The facets this key may see; all of them while that is still unknown. */
export function scryerFacetOptions(viewable?: readonly ScryerFacet[]) {
  return FACETS.filter((f) => !viewable || viewable.includes(f.value));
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
