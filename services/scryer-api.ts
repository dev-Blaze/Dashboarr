import { INTERACTIVE_SEARCH_TIMEOUT } from "@/lib/constants";
import { graphqlRequest, GraphqlError } from "@/lib/graphql";
import { compareNumbers } from "@/lib/scryer-normalize";
import { scryerImageUrl } from "@/lib/service-image-url";
import { useConfigStore } from "@/store/config-store";

// Scryer is GraphQL-only (POST /graphql, Bearer key injected by the http
// client). It is pre-1.0 and one unknown field fails a whole document, so
// select only what is rendered.

export type ScryerFacet = "MOVIE" | "SERIES" | "ANIME";

export interface ScryerTitle {
  id: string;
  name: string;
  sortTitle: string | null;
  year: number | null;
  createdAt: string;
  monitored: boolean;
  contentStatus: string | null;
  posterUrl: string | null;
  sizeBytes: number | null;
  // Both null for movies.
  episodesOnDisk: number | null;
  episodesExpected: number | null;
}

export interface ScryerTitles {
  hasMore: boolean;
  items: ScryerTitle[];
}

export type ScryerFoundTitle = Pick<
  ScryerTitleDetail,
  "id" | "facet" | "name" | "year" | "posterUrl"
>;

export interface ScryerTitleDetail {
  id: string;
  facet: ScryerFacet;
  name: string;
  year: number | null;
  overview: string | null;
  monitored: boolean;
  contentStatus: string | null;
  posterUrl: string | null;
  backgroundUrl: string | null;
  runtimeMinutes: number | null;
  network: string | null;
  certificationLabel: string | null;
  sizeBytes: number | null;
  currentQualityTier: string | null;
  episodesOnDisk: number | null;
  episodesExpected: number | null;
  movieAvailability: { status: string } | null;
  ratings: { externalRatings: { source: string; normalized: number; url: string }[] };
  collections: ScryerCollection[];
  // Left out for a series: one row per episode file, and nothing shows them.
  mediaFiles?: (ScryerTracks & {
    filePath: string;
    sizeBytes: number;
    resolution: string | null;
    sourceType: string | null;
    videoCodec: string | null;
    audioCodec: string | null;
  })[];
}

/** What the server found inside one video file. */
export interface ScryerTracks {
  id: string;
  audioLanguages: string[];
  subtitleStreams: { language: string | null; forced: boolean }[];
}

/** A subtitle file beside a video. */
export interface ScryerExternalSubtitle {
  mediaFileId: string;
  language: string;
  forced: boolean;
  hearingImpaired: boolean;
}

export interface ScryerCollection {
  id: string;
  collectionType: "SEASON" | "MOVIE" | "ARC" | "SPECIALS";
  collectionIndex: string;
  label: string | null;
  monitored: boolean;
  episodesOnDisk: number | null;
  episodesExpected: number | null;
}

export interface ScryerEpisode {
  id: string;
  episodeNumber: string | null;
  title: string | null;
  airDate: string | null;
  monitored: boolean;
  mediaAvailability: { state: string; primaryQualityLabel: string | null };
  mediaFiles: ScryerTracks[];
}

export interface ScryerQueueRow {
  id: string;
  downloadClientItemId: string;
  clientId: string;
  clientName: string;
  clientType: string;
  titleId: string | null;
  // The release name, despite the field's name; `title` is the media.
  titleName: string;
  title: { name: string; posterUrl: string | null } | null;
  displayState: string;
  progressPercent: number;
  remainingSeconds: number | null;
  supportsPause: boolean;
  supportsResume: boolean;
  attentionRequired: boolean;
  attentionReason: string | null;
  importErrorMessage: string | null;
  trackedStatusMessages: string[];
}

export interface ScryerQueue {
  downloadQueuePage: {
    ready: boolean;
    stale: boolean;
    totalCount: number;
    items: ScryerQueueRow[];
  };
  downloadImport: { totalCount: number; items: ScryerQueueRow[] };
}

export interface ScryerHistoryEvent {
  id: string;
  titleName: string | null;
  eventType: string;
  sourceTitle: string | null;
  quality: string | null;
  sizeBytes: number | null;
  failureReason: string | null;
  clientName: string | null;
  occurredAt: string;
}

/** One calendar entry: an episode, or a movie on the date its library's policy picks. */
export interface ScryerCalendarRow {
  id: string;
  titleId: string;
  titleName: string;
  titleFacet: string;
  seasonNumber: string | null;
  episodeNumber: string | null;
  episodeTitle: string | null;
  // The episode still, or the movie poster.
  imageUrl: string | null;
  titleBackgroundUrl: string | null;
  // A plain YYYY-MM-DD: Scryer stores no air time.
  airDate: string | null;
  airDateEstimated: boolean;
  monitored: boolean;
  mediaAvailability: { state: string };
}

export interface ScryerHealth {
  // The latest HEALTH_CHECKS runs, newest first. Untyped JSON: validate it.
  jobRuns: { summaryJson: unknown }[];
  indexers: { name: string; isEnabled: boolean; lastErrorMessage: string | null }[];
}

/** One library root, not one disk: libraries on the same disk repeat it. */
export interface ScryerStorageRoot {
  path: string;
  libraryName: string;
  usedBytes: number | null;
  totalBytes: number | null;
}

/** Both kinds exist on 0.23; the others are 0.24 only. */
export type ScryerWantedKind = "MISSING" | "CUTOFF_UPGRADE";

/** A movie or one episode still to be downloaded or upgraded. */
export interface ScryerWantedItem {
  // A state row or a scope key such as "episode:<id>": both can be searched.
  id: string;
  titleId: string;
  titleName: string | null;
  seasonNumber: string | null;
  episodeNumber: string | null;
  title: { posterUrl: string | null } | null;
  episode: { title: string | null } | null;
}

export interface ScryerWanted {
  totalCount: number;
  items: ScryerWantedItem[];
}

/** Someone's pending request for a title. */
export interface ScryerRequest {
  id: string;
  facet: ScryerFacet;
  title: string;
  year: number | null;
  posterUrl: string | null;
  createdAt: string;
  requestedQualityProfileId: string | null;
  requesters: { username: string }[];
  // What a request rule suggested; a plain approve applies none of it.
  decision: { shaping: Record<string, { value: unknown } | null> | null } | null;
}

export type ScryerDownloadRef = Pick<ScryerQueueRow, "clientId" | "clientType" | "downloadClientItemId">;

export interface ScryerExternalId {
  source: string;
  kind?: string | null;
  value: string;
}

/** One result of the metadata (TVDB/TMDB) lookup. */
export interface ScryerMetadata {
  tvdbId: string;
  smgId: number | null;
  tmdbId: number | null;
  imdbId: string | null;
  externalIds: ScryerExternalId[];
  name: string;
  year: number | null;
  overview: string | null;
  posterUrl: string | null;
  runtimeMinutes: number | null;
  language: string | null;
  status: string | null;
  slug: string | null;
  sortTitle: string | null;
  presentInLibraryIds: string[];
}

export interface ScryerLibraryOption {
  id: string;
  name: string;
  isDefault: boolean;
  qualityProfileId: string;
  defaultMonitorType: string;
  roots: { id: string; path: string; isDefault: boolean }[];
}

export interface ScryerAddOptions {
  libraries: ScryerLibraryOption[];
  profiles: { id: string; name: string }[];
}

export type ScryerMonitorType =
  | "MONITORED"
  | "UNMONITORED"
  | "FUTURE_EPISODES"
  | "MISSING_AND_FUTURE_EPISODES"
  | "ALL_EPISODES"
  | "FIRST_SEASON"
  | "PILOT"
  | "ALL_SEASON_PILOTS"
  | "NONE";

export interface ScryerAddTitleInput {
  name: string;
  facet: ScryerFacet;
  libraryId: string;
  monitored: boolean;
  tags: string[];
  options: {
    rootFolderId: string;
    qualityProfileId?: string;
    monitorType: ScryerMonitorType;
  };
  externalIds: ScryerExternalId[];
  smgId?: number;
  tvdbId?: string;
  tmdbId?: number;
  imdbId?: string;
  year?: number;
  overview?: string;
  sortTitle?: string;
  slug?: string;
  runtimeMinutes?: number;
  language?: string;
  contentStatus?: string;
}

/** What a grab downloads for. Exactly one key (a GraphQL @oneOf input). */
export type ScryerQueueScope =
  | { episode: string }
  | { episodeSet: string[] }
  | { collection: string }
  | { seriesMovie: string }
  | { title: boolean };

export interface ScryerReleaseResult {
  source: string;
  title: string;
  sourceKind: string | null;
  sizeBytes: number | null;
  publishedAt: string | null;
  seeders: number | null;
  leechers: number | null;
  candidateToken: string | null;
  parsedRelease: { quality: string | null; releaseGroup: string | null } | null;
  qualityProfileDecision: { allowed: boolean; blockCodes: string[]; releaseScore: number } | null;
  // Empty for a whole title.
  queueScope: {
    episodeId?: string;
    episodeIds?: string[];
    collectionId?: string;
    seriesMovieLinkId?: string;
  } | null;
}

export interface ScryerReleaseSubject {
  titleId: string;
  // Narrow a series search; an episode needs its season.
  season?: string;
  episode?: string;
}

export interface ScryerDeletePreview {
  fingerprint: string;
  totalFileCount: number;
  requiresTypedConfirmation: boolean;
  linkedFilm: { __typename: string } | null;
}

// The server's maximum page. Its default is 300 and it truncates silently.
export const SCRYER_LIBRARY_LIMIT = 10000;
export const SCRYER_HISTORY_LIMIT = 200;
export const SCRYER_WANTED_LIMIT = 500;
// No total comes with the list: exactly this many means there may be more.
export const SCRYER_REQUEST_LIMIT = 100;

const FACETS_QUERY = `query ScryerFacets {
  instanceFeatures { viewableFacets }
}`;

// Never add movieAvailability here: the server resolves it per title.
const LIBRARY_QUERY = `query ScryerLibrary($facet: MediaFacetValue!, $limit: Int!) {
  titles(facet: $facet, limit: $limit) {
    hasMore
    items {
      id name sortTitle year createdAt monitored contentStatus posterUrl
      sizeBytes episodesOnDisk episodesExpected
    }
  }
}`;

// No facet: every one the key can view. totalCount would cost a second query.
const FIND_QUERY = `query ScryerFind($query: String!) {
  titles(query: $query, limit: 5) { items { id facet name year posterUrl } }
}`;

const MONITOR_MUTATION = `mutation ScryerMonitorTitle($input: SetTitleMonitoredInput!) {
  setTitleMonitored(input: $input) { id monitored }
}`;

const AUTO_SEARCH_MUTATION = `mutation ScryerAutoSearch($input: TriggerAcquisitionSearchInput!) {
  triggerAcquisitionSearch(input: $input) { id total }
}`;

const TITLE_QUERY = `query ScryerTitle($id: ID!, $files: Boolean!) {
  title(id: $id) {
    id facet name year overview monitored contentStatus posterUrl backgroundUrl
    runtimeMinutes network certificationLabel sizeBytes currentQualityTier
    episodesOnDisk episodesExpected
    movieAvailability { status }
    ratings { externalRatings { source normalized url } }
    collections { id collectionType collectionIndex label monitored episodesOnDisk episodesExpected }
    mediaFiles @include(if: $files) {
      id filePath sizeBytes resolution sourceType videoCodec audioCodec
      audioLanguages subtitleStreams { language forced }
    }
  }
}`;

const SEASON_QUERY = `query ScryerSeason($collectionId: ID!) {
  collectionById(id: $collectionId) {
    id
    episodes {
      id episodeNumber title airDate monitored
      mediaAvailability { state primaryQualityLabel }
      mediaFiles { id audioLanguages subtitleStreams { language forced } }
    }
  }
}`;

// In the 30/min search budget, like searching: never merge it into a document
// that loads with a screen.
const SUBTITLES_QUERY = `query ScryerSubtitles($titleId: ID!) {
  externalSubtitles(titleId: $titleId) { mediaFileId language forced hearingImpaired }
}`;

// No `filter` argument: 0.23 lacks it and would refuse the whole document.
const CALENDAR_QUERY = `query ScryerCalendar($startDate: Date!, $endDate: Date!) {
  calendarEpisodes(startDate: $startDate, endDate: $endDate) {
    id titleId titleName titleFacet seasonNumber episodeNumber episodeTitle
    imageUrl titleBackgroundUrl airDate airDateEstimated monitored
    mediaAvailability { state }
  }
}`;

// Both need system settings rights. Scryer's health list exists only as the
// summary of its health job.
const HEALTH_QUERY = `query ScryerHealth {
  jobRuns(jobKey: HEALTH_CHECKS, limit: 2) { summaryJson }
  indexers { name isEnabled lastErrorMessage }
}`;

// Never batch with ScryerHealth: the rights differ, and a refusal nulls both.
const STORAGE_QUERY = `query ScryerStorage {
  storageRoots { path libraryName usedBytes totalBytes }
}`;

const MONITOR_SEASON_MUTATION = `mutation ScryerMonitorSeason($input: SetCollectionMonitoredInput!) {
  setCollectionMonitored(input: $input) { id monitored }
}`;

const MONITOR_EPISODE_MUTATION = `mutation ScryerMonitorEpisode($input: SetEpisodeMonitoredInput!) {
  setEpisodeMonitored(input: $input) { id monitored }
}`;

const QUEUE_ROW = `
  id downloadClientItemId clientId clientName clientType titleId titleName
  displayState progressPercent remainingSeconds supportsPause supportsResume
  attentionRequired attentionReason importErrorMessage trackedStatusMessages
  title { name posterUrl }
`;

// Two roots: downloadQueuePage holds only active downloads, anything importing
// or blocked moves to downloadImport.
const QUEUE_QUERY = `query ScryerQueue($imports: Boolean!) {
  downloadQueuePage(limit: 200, scryerSubmittedOnly: false) {
    ready stale totalCount items { ${QUEUE_ROW} }
  }
  downloadImport(limit: 100) @include(if: $imports) { totalCount items { ${QUEUE_ROW} } }
}`;

const WANTED_COUNT_QUERY = `query ScryerWantedCount {
  wantedItems(wantedKind: MISSING, limit: 0) { totalCount }
}`;

const WANTED_QUERY = `query ScryerWanted($kind: WantedKindValue!, $limit: Int!) {
  wantedItems(wantedKind: $kind, limit: $limit, offset: 0) {
    totalCount
    items {
      id titleId titleName seasonNumber episodeNumber
      title { posterUrl }
      episode { title }
    }
  }
}`;

const REQUESTS_QUERY = `query ScryerRequests($limit: Int!) {
  mediaRequests(status: PENDING, order: OLDEST_CREATED, limit: $limit) {
    id facet title year posterUrl createdAt
    requestedQualityProfileId
    requesters { username }
    decision { shaping {
      qualityProfile { value } leaseDays { value } monitor { value } monitorSeasons { value }
      requiredAudioLanguages { value } preferredAudioLanguages { value }
    } }
  }
}`;

// Never send disabledQualityProfileKeys: 0.23 lacks it.
const APPROVE_MUTATION = `mutation ScryerApproveRequest($input: ApproveMediaRequestInput!) {
  approveMediaRequest(input: $input) { searchError claimError }
}`;

const DISMISS_MUTATION = `mutation ScryerDismissRequest($requestId: ID!) {
  dismissMediaRequest(requestId: $requestId) { requestId }
}`;

const PAUSE_MUTATION = `mutation ScryerPause($input: PauseDownloadInput!) {
  pauseDownload(input: $input) { downloadClientItemId }
}`;

const RESUME_MUTATION = `mutation ScryerResume($input: ResumeDownloadInput!) {
  resumeDownload(input: $input) { downloadClientItemId }
}`;

const REMOVE_MUTATION = `mutation ScryerRemove($input: DeleteDownloadInput!) {
  deleteDownload(input: $input) { downloadClientItemId }
}`;

// groupByEvent: a season pack otherwise repeats one event id per episode.
const HISTORY_QUERY = `query ScryerHistory($filter: TitleHistoryFilterInput!) {
  titleHistory(filter: $filter) {
    items {
      id titleName eventType sourceTitle quality sizeBytes failureReason
      clientName occurredAt
    }
  }
}`;

// Spends the 30/min search budget (per client IP): call only for typed input.
const LOOKUP_QUERY = `query ScryerLookup($query: String!, $type: MediaFacetValue!) {
  searchMetadata(query: $query, type: $type, limit: 20) {
    tvdbId smgId tmdbId imdbId externalIds { source kind value }
    name year overview posterUrl runtimeMinutes language status slug sortTitle
    presentInLibraryIds
  }
}`;

const ADD_OPTIONS_QUERY = `query ScryerAddOptions($facet: MediaFacetValue!) {
  libraries(facet: $facet, permission: MANAGE_TITLES) {
    id name isDefault qualityProfileId defaultMonitorType
    roots { id path isDefault }
  }
  qualityProfileSettings { profiles { id name } }
}`;

const ADD_MUTATION = `mutation ScryerAddTitle($input: AddTitleInput!) {
  addTitle(input: $input) { reusedExistingTitle }
}`;

const START_SEARCH_MUTATION = `mutation ScryerStartReleaseSearch($input: SearchReleasesInput!) {
  startInteractiveReleaseSearch(input: $input) { id }
}`;

// Polled: state only, so each poll does not resend every result and its token.
const SEARCH_STATE_QUERY = `query ScryerReleaseSearchState($id: ID!) {
  interactiveReleaseSearch(id: $id) { state }
}`;

const SEARCH_RESULTS_QUERY = `query ScryerReleaseSearch($id: ID!) {
  interactiveReleaseSearch(id: $id) {
    results {
      source title sourceKind sizeBytes publishedAt seeders leechers candidateToken
      parsedRelease { quality releaseGroup }
      qualityProfileDecision { allowed blockCodes releaseScore }
      queueScope {
        ... on EpisodeScopePayload { episodeId }
        ... on EpisodeSetScopePayload { episodeIds }
        ... on CollectionScopePayload { collectionId }
        ... on SeriesMovieScopePayload { seriesMovieLinkId }
      }
    }
  }
}`;

const CANCEL_SEARCH_MUTATION = `mutation ScryerCancelReleaseSearch($id: ID!) {
  cancelInteractiveReleaseSearch(id: $id) { accepted }
}`;

const GRAB_MUTATION = `mutation ScryerGrab($input: QueueDownloadInput!) {
  queueExistingTitleDownload(input: $input) { status conflict { sourceTitle } }
}`;

const DELETE_PREVIEW_QUERY = `query ScryerDeletePreview($titleId: ID!) {
  deleteTitlePreview(titleId: $titleId) {
    fingerprint totalFileCount requiresTypedConfirmation linkedFilm { __typename }
  }
}`;

const DELETE_MUTATION = `mutation ScryerDeleteTitle($input: DeleteTitleInput!) {
  deleteTitle(input: $input) { id }
}`;

const read = <T>(
  query: string,
  variables?: Record<string, unknown>,
  instanceId?: string,
  options?: { signal?: AbortSignal; timeout?: number },
) => graphqlRequest<T>("scryer", query, variables, { instanceId, ...options });

/** For a document with one root field: that field's value. */
const readRoot = async <T>(...args: Parameters<typeof read>): Promise<T> =>
  Object.values(await read<Record<string, T>>(...args))[0];

/** Every mutation has one root field too. strict: a failed nullable one reads as success. */
const write = async <T>(
  query: string,
  input: object,
  instanceId?: string,
  timeout?: number,
): Promise<T> => {
  const options = { instanceId, strict: true, timeout };
  return Object.values(await graphqlRequest<Record<string, T>>("scryer", query, { input }, options))[0];
};

export async function getScryerFacets(instanceId?: string) {
  type Features = { viewableFacets: ScryerFacet[] };
  return (await readRoot<Features>(FACETS_QUERY, undefined, instanceId)).viewableFacets;
}

export function getScryerTitles(facet: ScryerFacet, instanceId?: string, signal?: AbortSignal) {
  const variables = { facet, limit: SCRYER_LIBRARY_LIMIT };
  return readRoot<ScryerTitles>(LIBRARY_QUERY, variables, instanceId, { signal, timeout: 30000 });
}

/** Titles already in Scryer, typos allowed. An empty query returns everything. */
export async function findScryerTitles(
  query: string,
  instanceId?: string,
  signal?: AbortSignal,
): Promise<ScryerFoundTitle[]> {
  type Found = { items: ScryerFoundTitle[] };
  return (await readRoot<Found>(FIND_QUERY, { query }, instanceId, { signal })).items;
}

const MONITOR_MUTATIONS = {
  titleId: MONITOR_MUTATION,
  collectionId: MONITOR_SEASON_MUTATION,
  episodeId: MONITOR_EPISODE_MUTATION,
};

export function setScryerMonitored(
  kind: keyof typeof MONITOR_MUTATIONS,
  id: string,
  monitored: boolean,
  instanceId?: string,
) {
  return write(MONITOR_MUTATIONS[kind], { [kind]: id, monitored }, instanceId);
}

export type ScryerSearchTarget =
  | { titleId: string; seasonNumber?: number }
  | { episodeId: string }
  | { wantedItemId: string };

/** Returns how many targets the server queued; 0 means nothing to search for. */
export async function searchScryer(
  target: ScryerSearchTarget,
  instanceId?: string,
): Promise<number> {
  const { total } = await write<{ total: number }>(
    AUTO_SEARCH_MUTATION,
    // AUTOMATIC covers missing content and permitted upgrades; without it a
    // title that already has a file silently resolves to no targets. It cannot
    // name one episode, which is searched by its scope key. A wanted row is
    // searched by its own id: by title it could search a whole series.
    "episodeId" in target
      ? { wantedItemId: `episode:${target.episodeId}` }
      : "wantedItemId" in target
        ? target
        : { ...target, intent: "AUTOMATIC" },
    instanceId,
    30000,
  );
  return total;
}

/** Null when the title was deleted or is hidden from this key. */
export function getScryerTitle(id: string, instanceId?: string, files = true) {
  return readRoot<ScryerTitleDetail | null>(TITLE_QUERY, { id, files }, instanceId);
}

export async function getScryerEpisodes(
  collectionId: string,
  instanceId?: string,
): Promise<ScryerEpisode[]> {
  type Season = { episodes: ScryerEpisode[] } | null;
  return (await readRoot<Season>(SEASON_QUERY, { collectionId }, instanceId))?.episodes ?? [];
}

// Instances whose key lacks the import permission, so a poll is one request.
// shortcut: a permission granted later shows after an app restart.
const withoutImports = new Set<string | undefined>();

export async function getScryerQueue(instanceId?: string): Promise<ScryerQueue> {
  const imports = !withoutImports.has(instanceId);
  try {
    const data = await read<ScryerQueue>(QUEUE_QUERY, { imports }, instanceId);
    return imports ? data : { ...data, downloadImport: { totalCount: 0, items: [] } };
  } catch (err) {
    // downloadImport needs a permission of its own, and a refusal nulls the
    // whole response. Show the active downloads instead of nothing.
    if (!imports || !(err instanceof GraphqlError) || err.status !== 403) throw err;
    withoutImports.add(instanceId);
    return getScryerQueue(instanceId);
  }
}

/** For callers that cannot use useServiceImage. The route is public: no key. */
export function getScryerImageUrl(
  path: string | null | undefined,
  instanceId?: string,
): string | null {
  if (!path) return null;
  const baseUrl = useConfigStore.getState().getActiveUrl("scryer", instanceId);
  return baseUrl ? scryerImageUrl(baseUrl, path) : null;
}

/** Missing movies and episodes. Its own request: the queue needs no such right. */
export async function getScryerWantedCount(instanceId?: string): Promise<number> {
  const wanted = await readRoot<ScryerWanted>(WANTED_COUNT_QUERY, undefined, instanceId);
  return wanted.totalCount;
}

/** Unlike most reads, refused (not empty) without rights to manage a library. */
export function getScryerWanted(kind: ScryerWantedKind, instanceId?: string) {
  const variables = { kind, limit: SCRYER_WANTED_LIMIT };
  return readRoot<ScryerWanted>(WANTED_QUERY, variables, instanceId, { timeout: 30000 });
}

/**
 * Pending requests, oldest first. Libraries the key cannot manage are left
 * out without an error, so a key with no right gets an empty list.
 */
export function getScryerRequests(instanceId?: string) {
  return readRoot<ScryerRequest[]>(REQUESTS_QUERY, { limit: SCRYER_REQUEST_LIMIT }, instanceId);
}

/**
 * Adds the title and searches for it, with what the requester asked for. The
 * returned warning is not a failure: the request is approved either way.
 */
export async function approveScryerRequest(
  requestId: string,
  qualityProfileId: string,
  instanceId?: string,
): Promise<string | null> {
  const { searchError, claimError } = await write<{
    searchError: string | null;
    claimError: string | null;
  }>(APPROVE_MUTATION, { requestId, qualityProfileId }, instanceId, 60000);
  return searchError || claimError || null;
}

export async function dismissScryerRequest(requestId: string, instanceId?: string): Promise<void> {
  await graphqlRequest("scryer", DISMISS_MUTATION, { requestId }, { instanceId, strict: true });
}

export function setScryerDownloadPaused(
  { clientId, downloadClientItemId }: ScryerDownloadRef,
  paused: boolean,
  instanceId?: string,
) {
  return write(
    paused ? PAUSE_MUTATION : RESUME_MUTATION,
    { clientId, downloadClientItemId },
    instanceId,
  );
}

/**
 * Queues the removal; the server finishes it later. removeData is left out so
 * downloaded files stay on disk (and 0.23 rejects the field).
 */
export async function removeScryerDownload(
  { clientId, clientType, downloadClientItemId }: ScryerDownloadRef,
  instanceId?: string,
): Promise<void> {
  await write(
    REMOVE_MUTATION,
    { clientId, clientType, downloadClientItemId, isHistory: false },
    instanceId,
  );
}

export function lookupScryerMetadata(
  query: string,
  type: ScryerFacet,
  instanceId?: string,
  signal?: AbortSignal,
) {
  const options = { signal, timeout: 30000 };
  return readRoot<ScryerMetadata[]>(LOOKUP_QUERY, { query, type }, instanceId, options);
}

export async function getScryerAddOptions(
  facet: ScryerFacet,
  instanceId?: string,
): Promise<ScryerAddOptions> {
  const data = await read<{
    libraries: ScryerLibraryOption[] | null;
    qualityProfileSettings: { profiles: ScryerAddOptions["profiles"] } | null;
  }>(ADD_OPTIONS_QUERY, { facet }, instanceId).catch((err) => {
    if (err?.status === 403) return null;
    throw err;
  });
  // A limited key gets a refusal, partial data or just no libraries.
  if (!data?.libraries?.length || !data.qualityProfileSettings) {
    const message = "This API key is not allowed to add titles here.";
    throw new GraphqlError([{ extensions: { code: "FORBIDDEN" } }], message);
  }
  return { libraries: data.libraries, profiles: data.qualityProfileSettings.profiles };
}

/** Returns whether the title was already there. */
export async function addScryerTitle(input: ScryerAddTitleInput, instanceId?: string) {
  type Added = { reusedExistingTitle: boolean };
  return (await write<Added>(ADD_MUTATION, input, instanceId, 60000)).reusedExistingTitle;
}

const RELEASE_POLL_MS = 2000;

/**
 * Runs an interactive indexer search as a server job: start, poll, read the
 * results once. At the client's time limit the partial results are returned.
 * A job that is still running when this ends (abort, timeout) is cancelled.
 */
export async function searchScryerReleases(
  subject: ScryerReleaseSubject,
  instanceId?: string,
  signal?: AbortSignal,
): Promise<ScryerReleaseResult[]> {
  // No signal here: an abort must still learn the job id to cancel it.
  const { id } = await write<{ id: string }>(
    START_SEARCH_MUTATION,
    // 200 is the server's maximum; its default is 50.
    { ...subject, limit: 200 },
    instanceId,
    30000,
  );
  const deadline = Date.now() + INTERACTIVE_SEARCH_TIMEOUT;
  const expired = "The search expired on the server. Search again.";
  let finished = false;

  try {
    while (!finished && Date.now() < deadline) {
      // Not abortable: the next request is, so a cancel is at most this late.
      await new Promise((resolve) => setTimeout(resolve, RELEASE_POLL_MS));
      let job: { state: string } | null;
      try {
        job = await readRoot(SEARCH_STATE_QUERY, { id }, instanceId, { signal });
      } catch (err) {
        // A blip must not throw the search away; the deadline ends a lasting one.
        if (signal?.aborted || err instanceof GraphqlError) throw err;
        continue;
      }
      if (!job) throw new Error(expired);
      finished = job.state !== "RUNNING";
    }
    const options = { signal, timeout: 30000 };
    type Results = { results: ScryerReleaseResult[] } | null;
    const job = await readRoot<Results>(SEARCH_RESULTS_QUERY, { id }, instanceId, options);
    if (!job) throw new Error(expired);
    // Nothing by the time limit is a timeout, not an empty result.
    if (!finished && !job.results.length) {
      throw Object.assign(new Error("Search timed out"), { name: "AbortError" });
    }
    return job.results;
  } finally {
    if (!finished) read(CANCEL_SEARCH_MUTATION, { id }, instanceId).catch(() => {});
  }
}

/** Throws unless the release was queued: a conflict is success-shaped. */
export async function grabScryerRelease(
  input: { titleId: string; candidateToken: string; scope: ScryerQueueScope },
  instanceId?: string,
): Promise<void> {
  const { status, conflict } = await write<{
    status: "QUEUED" | "CONFLICT";
    conflict: { sourceTitle: string | null } | null;
  }>(GRAB_MUTATION, input, instanceId, 30000);
  if (status !== "QUEUED") {
    const current = conflict?.sourceTitle;
    throw new Error(`Already downloading${current ? `: ${current}` : ""}`);
  }
}

export function getScryerDeletePreview(titleId: string, instanceId?: string) {
  const options = { timeout: 30000 };
  return readRoot<ScryerDeletePreview>(DELETE_PREVIEW_QUERY, { titleId }, instanceId, options);
}

/** The files changed since the preview: show a new one and ask again. */
export function isStaleDeletePreview(err: unknown): boolean {
  return (err as Partial<GraphqlError> | null)?.errors?.[0]?.extensions?.reason ===
    "TITLE_DELETE_PREVIEW_STALE";
}

/** Files are deleted only with the fingerprint of the preview the user saw. */
export function deleteScryerTitle(
  titleId: string,
  previewFingerprint?: string,
  instanceId?: string,
) {
  return write(
    DELETE_MUTATION,
    { titleId, deleteFilesOnDisk: !!previewFingerprint, previewFingerprint },
    instanceId,
    60000,
  );
}

/**
 * Episodes and movies between two dates (inclusive), unmonitored ones included.
 * The server orders by day only, so a day is sorted here, once per load: by
 * title, then season and episode.
 */
export async function getScryerCalendar(startDate: string, endDate: string, instanceId?: string) {
  const variables = { startDate, endDate };
  const rows = await readRoot<ScryerCalendarRow[]>(CALENDAR_QUERY, variables, instanceId);
  return rows.sort((a, b) =>
    a.titleId === b.titleId
      ? compareNumbers(a.seasonNumber, b.seasonNumber) ||
        compareNumbers(a.episodeNumber, b.episodeNumber)
      : a.titleName.localeCompare(b.titleName) || a.titleId.localeCompare(b.titleId),
  );
}

/** Every subtitle file of a title, all episodes included. Refused without View. */
export function getScryerSubtitles(titleId: string, instanceId?: string) {
  return readRoot<ScryerExternalSubtitle[]>(SUBTITLES_QUERY, { titleId }, instanceId);
}

export function getScryerHealth(instanceId?: string): Promise<ScryerHealth> {
  return read<ScryerHealth>(HEALTH_QUERY, undefined, instanceId);
}

export function getScryerStorage(instanceId?: string) {
  return readRoot<ScryerStorageRoot[]>(STORAGE_QUERY, undefined, instanceId);
}

/** The latest events, for one title or (without an id) the whole server. */
export async function getScryerHistory(
  titleId?: string,
  instanceId?: string,
): Promise<ScryerHistoryEvent[]> {
  type History = { items: ScryerHistoryEvent[] };
  const titleIds = titleId ? [titleId] : undefined;
  const filter = { limit: SCRYER_HISTORY_LIMIT, groupByEvent: true, titleIds };
  return (await readRoot<History>(HISTORY_QUERY, { filter }, instanceId)).items;
}
