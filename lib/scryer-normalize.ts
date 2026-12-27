import { BAR_KIND_COLOR } from "@/lib/arr-poster-status";
import { normalizeLanguage } from "@/lib/language-codes";
import {
  buildAudioTags,
  buildSubtitleChips,
  type AudioTag,
  type SubtitleChip,
  type SubtitleRow,
} from "@/lib/subtitle-model";
import type { ArrDiskSpace, RatingsBundle } from "@/lib/types";
import { formatBytes, formatEpisodeCode, formatRuntime, formatTimeAgo } from "@/lib/utils";
import type { MediaStat } from "@/components/common/media-stats-strip";
import type { BadgeVariant } from "@/components/ui/badge";
import type { PosterStatus } from "@/components/common/library-collection";
import type {
  ScryerAddTitleInput,
  ScryerCollection,
  ScryerDeletePreview,
  ScryerEpisode,
  ScryerExternalId,
  ScryerExternalSubtitle,
  ScryerFacet,
  ScryerHealth,
  ScryerMetadata,
  ScryerMonitorType,
  ScryerRequest,
  ScryerStorageRoot,
  ScryerTitle,
  ScryerTitleDetail,
  ScryerTitles,
  ScryerTracks,
  ScryerWantedItem,
} from "@/services/scryer-api";
import type { ArrHealthIssue } from "@/services/arr-health";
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

/** The choices Scryer's own add dialog offers, per facet. */
export function scryerMonitorOptions(
  facet: ScryerFacet,
): { value: ScryerMonitorType; label: string }[] {
  return facet === "MOVIE"
    ? [
        { value: "MONITORED", label: "Monitored" },
        { value: "UNMONITORED", label: "Unmonitored" },
      ]
    : [
        { value: "FUTURE_EPISODES", label: "Future Episodes" },
        { value: "MISSING_AND_FUTURE_EPISODES", label: "Missing and Future Episodes" },
        { value: "ALL_EPISODES", label: "All Episodes" },
        { value: "FIRST_SEASON", label: "First Season" },
        { value: "PILOT", label: "Pilot" },
        { value: "ALL_SEASON_PILOTS", label: "All Season Pilots" },
        { value: "NONE", label: "None" },
      ];
}

/**
 * Every id a lookup result names, deduplicated and kinded as Scryer's web
 * client sends them: TMDB reuses one number for a movie and a series, so a
 * series' id must say which.
 */
export function scryerExternalIds(r: ScryerMetadata, facet: ScryerFacet): ScryerExternalId[] {
  const candidates: ScryerExternalId[] = [
    ...r.externalIds,
    { source: "smg", value: String(r.smgId ?? "") },
    { source: "tvdb", value: r.tvdbId },
    { source: "tmdb", value: String(r.tmdbId ?? "") },
    { source: "imdb", value: r.imdbId ?? "" },
  ];
  const byKey = new Map<string, ScryerExternalId>();
  for (const id of candidates) {
    const source = id.source.trim().toLowerCase();
    const value = id.value.trim();
    const key = `${source}:${value}`;
    if (!source || !value || byKey.has(key)) continue;
    const kind =
      id.kind?.trim().toLowerCase() ||
      (source === "smg" ? "title" : source === "tmdb" && facet !== "MOVIE" ? "series" : undefined);
    byKey.set(key, kind ? { source, kind, value } : { source, value });
  }
  return [...byKey.values()];
}

export function scryerAddInput(
  r: ScryerMetadata,
  facet: ScryerFacet,
  choice: {
    libraryId: string;
    rootFolderId: string;
    qualityProfileId?: string;
    monitorType: ScryerMonitorType;
  },
): ScryerAddTitleInput {
  const { libraryId, ...options } = choice;
  return {
    name: r.name,
    facet,
    libraryId,
    monitored: options.monitorType !== "UNMONITORED" && options.monitorType !== "NONE",
    tags: [],
    options,
    externalIds: scryerExternalIds(r, facet),
    smgId: r.smgId ?? undefined,
    tvdbId: r.tvdbId.trim() || undefined,
    tmdbId: r.tmdbId ?? undefined,
    imdbId: r.imdbId?.trim() || undefined,
    year: r.year ?? undefined,
    overview: r.overview || undefined,
    sortTitle: r.sortTitle || undefined,
    slug: r.slug || undefined,
    runtimeMinutes: r.runtimeMinutes ?? undefined,
    language: r.language || undefined,
    contentStatus: r.status || undefined,
  };
}

/** Matches a lookup result to a library row: the lean rows carry no external id. */
export function scryerTitleKey(name: string, year: number | null): string {
  return `${name.trim().toLowerCase()}|${year ?? 0}`;
}

/**
 * The delete confirm's text, and whether it may be confirmed. With files, only
 * a freshly loaded preview allows it; the cases Scryer guards with typed input
 * or a choice are left to Scryer.
 */
export function scryerDeleteConfirm(
  name: string,
  withFiles: boolean,
  preview: { data?: ScryerDeletePreview; isFetching: boolean; error: Error | null },
): { message: string; disabled: boolean } {
  if (!withFiles) {
    return {
      message: `Remove "${name}" from Scryer. Files on disk are kept.`,
      disabled: false,
    };
  }
  const { data, isFetching, error } = preview;
  if (error) return { message: error.message, disabled: true };
  if (!data || isFetching) {
    return { message: "Checking which files would be deleted…", disabled: true };
  }
  if (data.requiresTypedConfirmation || data.linkedFilm) {
    const why = data.linkedFilm
      ? "A file is shared with another title."
      : `This would delete ${data.totalFileCount} files.`;
    return { message: `${why} Delete it in Scryer's web app.`, disabled: true };
  }
  const files = `${data.totalFileCount} file${data.totalFileCount === 1 ? "" : "s"}`;
  if (!data.totalFileCount) {
    return { message: `Remove "${name}" from Scryer. It has no files on disk.`, disabled: false };
  }
  return {
    message: `Remove "${name}" from Scryer and delete ${files} from disk. This can't be undone.`,
    disabled: false,
  };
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

/** "S01E05", or the episode as the server names it where that is not a number. */
export function scryerEpisodeCode(season?: string | null, episode?: string | null) {
  const code = formatEpisodeCode(Number(season ?? NaN), Number(episode ?? NaN));
  return code.includes("NaN") ? episode : code;
}

/** The number season search takes, or null where it does not apply. */
export function seasonNumberOf(c: ScryerCollection): number | null {
  return c.collectionType === "SEASON" && /^\d+$/.test(c.collectionIndex)
    ? Number(c.collectionIndex)
    : null;
}

/** "1998 · Anime · alex +1 · 2h ago". */
export function scryerRequestFooter(r: ScryerRequest): string {
  const [first, ...others] = r.requesters;
  const who = first && `${first.username}${others.length ? ` +${others.length}` : ""}`;
  return [r.year, sentenceCase(r.facet), who, formatTimeAgo(r.createdAt)]
    .filter(Boolean)
    .join(" · ");
}

/**
 * False when approving from here would lose what a rule suggested (a 30 day
 * lease, say), or there is no profile to send. Those are approved in Scryer.
 * A null decision stays approvable, though Scryer also prunes old traces, so
 * the list says any suggestion is unknown.
 */
export function scryerCanApprove(r: ScryerRequest): boolean {
  return (
    !!r.requestedQualityProfileId && !Object.values(r.decision?.shaping ?? {}).some(Boolean)
  );
}

/** "S01E06 · Session #10" for a wanted episode, "Movie" for a movie or a series' own film. */
export function scryerWantedEpisode(i: ScryerWantedItem): string {
  const code = scryerEpisodeCode(i.seasonNumber, i.episodeNumber);
  return [code, i.episode?.title].filter(Boolean).join(" · ") || "Movie";
}

/**
 * LanguageLines' props for one movie or episode, or null without a file.
 * `external` is undefined while loading or after a failure: then `subtitles`
 * is undefined unless the file has its own, so nothing claims there are none.
 */
export function scryerLanguages(
  files: readonly ScryerTracks[],
  external: readonly ScryerExternalSubtitle[] | undefined,
): { audio: AudioTag[]; subtitles: SubtitleChip[] | undefined } | null {
  if (!files.length) return null;
  const ids = new Set(files.map((f) => f.id));
  const tracks = [
    ...files
      .flatMap((f) => f.subtitleStreams)
      .map((s) => ({ ...s, hi: false, state: "embedded" as const })),
    ...(external ?? [])
      .filter((s) => ids.has(s.mediaFileId))
      .map((s) => ({ ...s, hi: s.hearingImpaired, state: "present" as const })),
  ];
  // shortcut: an untagged subtitle is left out, as everywhere else in the app;
  // show a "?" chip if files with only such tracks turn up.
  const rows = tracks.flatMap(({ language, forced, hi, state }): SubtitleRow[] => {
    const l = normalizeLanguage(language);
    return l ? [{ key: "", code2: l.code2, name: l.name, forced, hi, state }] : [];
  });
  return {
    audio: buildAudioTags(files.flatMap((f) => f.audioLanguages).join("/")),
    subtitles: rows.length || external ? buildSubtitleChips(rows) : undefined,
  };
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

/**
 * The server's last health checks (up to 6 h old, and naming no indexer) plus
 * one live issue for the indexers that are failing now.
 */
export function toArrHealthIssues({ jobRuns, indexers }: ScryerHealth): ArrHealthIssue[] {
  // A run in progress comes first, without a summary.
  const summary = jobRuns.find((r) => r.summaryJson)?.summaryJson as { checks?: unknown };
  const checks: unknown[] = Array.isArray(summary?.checks) ? summary.checks : [];
  const enabled = indexers.filter((i) => i.isEnabled);
  const failing = enabled.filter((i) => i.lastErrorMessage);

  const issues = checks.flatMap((check): ArrHealthIssue[] => {
    const { source, status, message } = (check ?? {}) as Record<string, unknown>;
    if (typeof source !== "string" || typeof message !== "string" || status === "ok") return [];
    // The stored indexer check can contradict the live list.
    if (source === "Indexer" && enabled.length) return [];
    return [{ source, type: status === "error" ? "error" : "warning", message }];
  });
  if (failing.length) {
    issues.push({
      source: "Indexer",
      type: failing.length === enabled.length ? "error" : "warning",
      message: failing.map((i) => `${i.name}: ${i.lastErrorMessage}`).join("\n"),
    });
  }
  return issues;
}

// Each root is measured on its own, so writes in between move the used bytes.
const SAME_DISK_DRIFT = 64 * 1024 ** 2;

/** One row per disk, named after the libraries on it. Unmeasured roots are dropped. */
export function toArrDiskSpace(roots: readonly ScryerStorageRoot[]): ArrDiskSpace[] {
  const disks: { path: string; names: Set<string>; used: number; total: number }[] = [];
  for (const root of [...roots].sort((a, b) => a.path.localeCompare(b.path))) {
    const { usedBytes: used, totalBytes: total } = root;
    if (used == null || !total) continue;
    const disk = disks.find((d) => d.total === total && Math.abs(d.used - used) < SAME_DISK_DRIFT);
    if (disk) disk.names.add(root.libraryName);
    else disks.push({ path: root.path, names: new Set([root.libraryName]), used, total });
  }
  return disks.map(({ path, names, used, total }) => ({
    path,
    label: `${[...names].join(", ")} (${path})`,
    freeSpace: total - used,
    totalSpace: total,
  }));
}
