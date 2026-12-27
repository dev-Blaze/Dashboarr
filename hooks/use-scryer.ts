import { useMemo } from "react";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useRefreshOnDownloadComplete } from "@/hooks/use-refresh-on-download-complete";
import { scheduleGrabRecheck } from "@/lib/post-grab-refresh";
import { toScryerReleases, type ScryerRelease } from "@/lib/scryer-releases";
import { useIsFocused } from "expo-router";
import { toast, toastError } from "@/components/ui/toast";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { scryerArrQueueAdapter } from "@/lib/arr-queue-adapters/scryer";
import { toScryerLibrary } from "@/lib/scryer-normalize";
import { POLLING_INTERVALS } from "@/lib/constants";
import {
  addScryerTitle,
  approveScryerRequest,
  deleteScryerTitle,
  dismissScryerRequest,
  findScryerTitles,
  getScryerAddOptions,
  getScryerDeletePreview,
  grabScryerRelease,
  lookupScryerMetadata,
  searchScryerReleases,
  getScryerEpisodes,
  getScryerFacets,
  getScryerHistory,
  getScryerQueue,
  getScryerRequests,
  getScryerSubtitles,
  getScryerTitle,
  getScryerTitles,
  getScryerWanted,
  isStaleDeletePreview,
  searchScryer,
  setScryerDownloadPaused,
  setScryerMonitored,
  type ScryerAddTitleInput,
  type ScryerDownloadRef,
  type ScryerFacet,
  type ScryerMetadata,
  type ScryerQueue,
  type ScryerReleaseSubject,
  type ScryerRequest,
  type ScryerSearchTarget,
  type ScryerTitle,
  type ScryerTitleDetail,
  type ScryerTitles,
  type ScryerWantedKind,
} from "@/services/scryer-api";

// The whole facet is one request and nothing polls: reload on pull-to-refresh.
const LIBRARY_STALE_MS = 5 * 60_000;
export const SCRYER_LOOKUP_MIN_CHARS = 3;

// Disabled while the screen is hidden: no poll, no refetch, and the data stays.
function useScryerTarget(instanceId?: string) {
  const focused = useIsFocused();
  const { instanceId: id, enabled } = useInstanceTarget("scryer", instanceId);
  return { instanceId: id, enabled: enabled && focused };
}

// Patch one library row (null removes it): refetching would reload the whole
// facet. setState, not setQueryData: that would also call the rest of the list
// fresh again.
function patchTitleRow(
  queryClient: QueryClient,
  instanceId: string | null,
  facet: ScryerFacet,
  titleId: string,
  patch: Partial<ScryerTitle> | null,
) {
  const query = queryClient
    .getQueryCache()
    .find<ScryerTitles>({ queryKey: ["scryer", instanceId, "titles", facet] });
  const data = query?.state.data;
  if (!data) return;
  const items = patch
    ? data.items.map((t) => (t.id === titleId ? { ...t, ...patch } : t))
    : data.items.filter((t) => t.id !== titleId);
  query.setState({ data: { ...data, items } });
}

// The title screen opens over these, and Wanted does not poll.
function refreshTitleLists(queryClient: QueryClient, instanceId: string | null) {
  for (const list of ["find", "wanted", "calendar"]) {
    queryClient.invalidateQueries({ queryKey: ["scryer", instanceId, list] });
  }
}

export function useScryerFacets() {
  const { instanceId: id, enabled } = useScryerTarget();
  return useQuery({
    queryKey: ["scryer", id, "facets"],
    queryFn: () => getScryerFacets(id ?? undefined),
    enabled: enabled && !!id,
    staleTime: LIBRARY_STALE_MS,
  });
}

/** `visible` false keeps the data but loads nothing. */
export function useScryerLibrary(facet: ScryerFacet, visible = true) {
  const { instanceId: id, enabled } = useScryerTarget();
  return useQuery({
    queryKey: ["scryer", id, "titles", facet],
    queryFn: ({ signal }) => getScryerTitles(facet, id ?? undefined, signal),
    enabled: enabled && !!id && visible,
    staleTime: LIBRARY_STALE_MS,
    select: toScryerLibrary,
  });
}

/** `facet`, when the caller knows it, saves a series its file list. */
export function useScryerTitle(titleId: string, instanceId?: string, facet?: ScryerFacet) {
  const { instanceId: id, enabled } = useScryerTarget(instanceId);
  return useQuery({
    queryKey: ["scryer", id, "title", titleId],
    queryFn: () => getScryerTitle(titleId, id ?? undefined, !facet || facet === "MOVIE"),
    enabled: enabled && !!id,
  });
}

export function useScryerEpisodes(collectionId: string, instanceId?: string) {
  const { instanceId: id, enabled } = useScryerTarget(instanceId);
  return useQuery({
    queryKey: ["scryer", id, "season", collectionId],
    queryFn: () => getScryerEpisodes(collectionId, id ?? undefined),
    enabled: enabled && !!id,
  });
}

/**
 * Subtitle files of a title; one entry serves all its seasons. Costs search
 * budget, so no poll and no retry. `open` holds it back until it is needed.
 */
export function useScryerSubtitles(titleId: string, instanceId: string | undefined, open: boolean) {
  const { instanceId: id, enabled } = useScryerTarget(instanceId);
  return useQuery({
    queryKey: ["scryer", id, "subtitles", titleId],
    queryFn: () => getScryerSubtitles(titleId, id ?? undefined),
    enabled: enabled && !!id && open,
    staleTime: LIBRARY_STALE_MS,
    retry: false,
  });
}

/** Mount only while the queue is on screen. */
export function useScryerQueue() {
  const { instanceId: id, enabled } = useScryerTarget();
  // Destructured, not spread: a spread would re-render on every 5s poll.
  const { data, isLoading, error } = useQuery({
    // Same key and fetch as the queue-issues banner, so they share one entry.
    queryKey: scryerArrQueueAdapter.queueQueryKey(id!),
    queryFn: () => getScryerQueue(id!),
    enabled: enabled && !!id,
    refetchInterval: POLLING_INTERVALS.activeTorrents,
  });
  return { data, isLoading, error, instanceId: id };
}

/**
 * Reloads `queryKeys` when a download leaves the queue: nothing else says that
 * an import finished (#401). With `titleId`, only that title's downloads count,
 * and the queue is polled while it has one. Without, this only listens to what
 * the queue banner polls.
 */
export function useScryerImportRefresh(
  queryKeys: unknown[][],
  titleId?: string,
  instanceId?: string,
) {
  const { instanceId: id, enabled } = useScryerTarget(instanceId);
  // A torrent stays listed while it seeds, but is imported by then.
  const waiting = (queue?: ScryerQueue) =>
    [...(queue?.downloadQueuePage.items ?? []), ...(queue?.downloadImport.items ?? [])]
      .filter((r) => (!titleId || r.titleId === titleId) && r.displayState !== "IMPORTED_SEEDING")
      .map((r) => r.id);
  const { data } = useQuery({
    queryKey: scryerArrQueueAdapter.queueQueryKey(id!),
    queryFn: () => getScryerQueue(id!),
    enabled: enabled && !!id && !!titleId,
    staleTime: POLLING_INTERVALS.queue,
    refetchInterval: ({ state }) => (waiting(state.data).length ? POLLING_INTERVALS.queue : false),
    select: waiting,
  });
  useRefreshOnDownloadComplete(useMemo(() => new Set(data), [data]), queryKeys);
}

export function useScryerPause() {
  const queryClient = useQueryClient();
  const { instanceId: id } = useInstanceTarget("scryer");
  return useMutation({
    mutationFn: (v: { item: ScryerDownloadRef; paused: boolean }) =>
      setScryerDownloadPaused(v.item, v.paused, id ?? undefined),
    onSuccess: (_, { paused }) => {
      toast(paused ? "Download paused" : "Download resumed");
      queryClient.invalidateQueries({ queryKey: scryerArrQueueAdapter.queueQueryKey(id!) });
    },
    onError: (err) => toastError("Failed to update queue", err),
  });
}

export function useScryerHistory(titleId?: string, instanceId?: string) {
  const { instanceId: id, enabled } = useScryerTarget(instanceId);
  return useQuery({
    queryKey: ["scryer", id, "history", titleId ?? "all"],
    queryFn: () => getScryerHistory(titleId, id ?? undefined),
    enabled: enabled && !!id,
  });
}

export function useScryerMonitor(instanceId?: string) {
  const queryClient = useQueryClient();
  const { instanceId: id } = useInstanceTarget("scryer", instanceId);
  return useMutation({
    mutationFn: (v: { facet: ScryerFacet; titleId: string; monitored: boolean }) =>
      setScryerMonitored("titleId", v.titleId, v.monitored, id ?? undefined),
    onSuccess: (_, { facet, titleId, monitored }) => {
      patchTitleRow(queryClient, id, facet, titleId, { monitored });
      queryClient.setQueryData<ScryerTitleDetail | null>(
        ["scryer", id, "title", titleId],
        (old) => old && { ...old, monitored },
      );
      refreshTitleLists(queryClient, id);
    },
    onError: (err) => toastError("Failed to update monitoring", err),
  });
}

/** Monitor or unmonitor a season, or one episode of it. */
export function useScryerChildMonitor(titleId: string, collectionId: string, instanceId?: string) {
  const queryClient = useQueryClient();
  const { instanceId: id } = useInstanceTarget("scryer", instanceId);
  return useMutation({
    mutationFn: (v: { episodeId?: string; monitored: boolean }) =>
      setScryerMonitored(
        v.episodeId ? "episodeId" : "collectionId",
        v.episodeId ?? collectionId,
        v.monitored,
        id ?? undefined,
      ),
    // A season toggle also flips its episodes, and both change the progress.
    onSuccess: async () => {
      const titleKey = ["scryer", id, "title", titleId];
      queryClient.invalidateQueries({ queryKey: ["scryer", id, "season", collectionId] });
      refreshTitleLists(queryClient, id);
      // "all": the row below needs it even after the screen is left.
      await queryClient.invalidateQueries({ queryKey: titleKey, refetchType: "all" });
      const title = queryClient.getQueryData<ScryerTitleDetail | null>(titleKey);
      if (!title) return;
      const { facet, episodesOnDisk, episodesExpected } = title;
      patchTitleRow(queryClient, id, facet, titleId, { episodesOnDisk, episodesExpected });
    },
    onError: (err) => toastError("Failed to update monitoring", err),
  });
}

/** The metadata lookup behind the add screen. `query` must already be debounced. */
export function useScryerLookup(query: string, facet: ScryerFacet) {
  const { instanceId: id, enabled } = useScryerTarget();
  return useQuery({
    queryKey: ["scryer", id, "lookup", facet, query],
    queryFn: ({ signal }) => lookupScryerMetadata(query, facet, id ?? undefined, signal),
    enabled: enabled && !!id && query.length >= SCRYER_LOOKUP_MIN_CHARS,
    // Keep rows while typing, but never show another instance's or facet's.
    placeholderData: (previous, last) =>
      last?.queryKey[1] === id && last?.queryKey[3] === facet ? previous : undefined,
    // 30 searches a minute per client IP: cache and do not retry.
    staleTime: LIBRARY_STALE_MS,
    retry: false,
  });
}

/** Global search over the titles already there. `query` must already be debounced. */
export function useScryerFind(query: string) {
  const { instanceId: id, enabled } = useScryerTarget();
  const term = query.trim();
  return useQuery({
    queryKey: ["scryer", id, "find", term],
    queryFn: ({ signal }) => findScryerTitles(term, id ?? undefined, signal),
    // Never empty: the server reads that as no filter.
    enabled: enabled && !!id && term.length >= 2,
    placeholderData: (previous, last) => (last?.queryKey[1] === id ? previous : undefined),
    staleTime: LIBRARY_STALE_MS,
  });
}

export function useScryerAddOptions(facet: ScryerFacet, open: boolean) {
  const { instanceId: id, enabled } = useScryerTarget();
  return useQuery({
    queryKey: ["scryer", id, "addOptions", facet],
    queryFn: () => getScryerAddOptions(facet, id ?? undefined),
    enabled: enabled && !!id && open,
    staleTime: LIBRARY_STALE_MS,
  });
}

export function useScryerAddTitle() {
  const queryClient = useQueryClient();
  const { instanceId: id } = useInstanceTarget("scryer");
  return useMutation({
    mutationFn: (input: ScryerAddTitleInput) => addScryerTitle(input, id ?? undefined),
    onSuccess: (existed, input) => {
      if (existed) toast(`${input.name} is already in your library`, "info");
      else toast(`${input.name} added to Scryer`);
      queryClient.invalidateQueries({ queryKey: ["scryer", id, "titles", input.facet] });
      refreshTitleLists(queryClient, id);
      // Mark the cached results instead of spending another lookup. By id:
      // two different titles can share a name and year.
      queryClient.setQueriesData<ScryerMetadata[]>(
        { queryKey: ["scryer", id, "lookup", input.facet] },
        (old) =>
          old?.map((r) =>
            (r.tvdbId.trim() || undefined) === input.tvdbId &&
            (r.smgId ?? undefined) === input.smgId &&
            (r.tmdbId ?? undefined) === input.tmdbId
              ? { ...r, presentInLibraryIds: [input.libraryId] }
              : r,
          ),
      );
    },
    onError: (err) => toastError("Failed to add title", err),
  });
}

/** One indexer search per visit: cancelled on leaving, restarted by pull-to-refresh. */
export function useScryerReleases(subject: ScryerReleaseSubject, instanceId?: string) {
  const { instanceId: id, enabled } = useScryerTarget(instanceId);
  const { titleId, season, episode } = subject;
  return useQuery({
    queryKey: ["scryer", id, "releases", titleId, season ?? null, episode ?? null],
    queryFn: ({ signal }) =>
      searchScryerReleases(subject, id ?? undefined, signal).then((r) => toScryerReleases(r)),
    enabled: enabled && !!id,
    // Never stale, so coming back to the screen does not search again.
    staleTime: Infinity,
    refetchOnMount: "always",
    retry: false,
  });
}

// Not useServiceMutation: invalidating everything would restart the indexer search.
export function useGrabScryerRelease(titleId: string, instanceId?: string) {
  const queryClient = useQueryClient();
  const { instanceId: id } = useInstanceTarget("scryer", instanceId);
  return useMutation({
    mutationFn: ({ guid, scope }: ScryerRelease) =>
      grabScryerRelease({ titleId, candidateToken: guid, scope }, id ?? undefined),
    onSuccess: () => {
      toast("Sent to download client");
      // Not only the queue: a fast import is over before the queue shows it.
      // Hidden lists are only marked, and reload when they are shown.
      scheduleGrabRecheck(`scryer:${id}:queue`, () => {
        for (const list of ["queue", "title", "season", "titles"]) {
          queryClient.invalidateQueries({ queryKey: ["scryer", id, list] });
        }
      });
    },
    onError: (err) => toastError("Failed to grab release", err),
  });
}

/** Fetched fresh every time the delete-with-files confirm opens. */
export function useScryerDeletePreview(titleId: string, open: boolean, instanceId?: string) {
  const { instanceId: id, enabled } = useScryerTarget(instanceId);
  return useQuery({
    queryKey: ["scryer", id, "deletePreview", titleId],
    queryFn: () => getScryerDeletePreview(titleId, id ?? undefined),
    enabled: enabled && !!id && open,
    staleTime: 0,
    gcTime: 0,
  });
}

export function useScryerDelete(instanceId?: string) {
  const queryClient = useQueryClient();
  const { instanceId: id } = useInstanceTarget("scryer", instanceId);
  return useMutation({
    mutationFn: (v: { titleId: string; facet: ScryerFacet; fingerprint?: string }) =>
      deleteScryerTitle(v.titleId, v.fingerprint, id ?? undefined),
    // The detail query is left alone: refetching it would flash "not found"
    // before the screen pops.
    onSuccess: (_, { titleId, facet }) => {
      toast("Title deleted");
      refreshTitleLists(queryClient, id);
      patchTitleRow(queryClient, id, facet, titleId, null);
      queryClient.invalidateQueries({ queryKey: scryerArrQueueAdapter.queueQueryKey(id!) });
      // Cached lookups still call it "In library".
      queryClient.removeQueries({ queryKey: ["scryer", id, "lookup", facet] });
    },
    // The screen reopens the confirm with a fresh preview.
    onError: (err) => {
      if (!isStaleDeletePreview(err)) toastError("Failed to delete title", err);
    },
  });
}

/** Mount only while the list is on screen. */
export function useScryerWanted(kind: ScryerWantedKind) {
  const { instanceId: id, enabled } = useScryerTarget();
  return useQuery({
    queryKey: ["scryer", id, "wanted", kind],
    queryFn: () => getScryerWanted(kind, id ?? undefined),
    enabled: enabled && !!id,
    staleTime: 60_000,
  });
}

/** For the Requests chip and its list. */
export function useScryerRequests() {
  const { instanceId: id, enabled } = useScryerTarget();
  return useQuery({
    queryKey: ["scryer", id, "requests"],
    queryFn: () => getScryerRequests(id!),
    enabled: enabled && !!id,
    refetchInterval: POLLING_INTERVALS.queue,
  });
}

/** Approve (only where scryerCanApprove allows it) or dismiss a request. */
export function useScryerRequestAction() {
  const queryClient = useQueryClient();
  const { instanceId: id } = useInstanceTarget("scryer");
  const listKey = ["scryer", id, "requests"];
  return useMutation({
    mutationFn: async ({ request, approve }: { request: ScryerRequest; approve: boolean }) => {
      if (approve) {
        return approveScryerRequest(request.id, request.requestedQualityProfileId!, id ?? undefined);
      }
      await dismissScryerRequest(request.id, id ?? undefined);
      return null;
    },
    onSuccess: (warning, { request, approve }) => {
      if (warning) toast(`Approved, but: ${warning}`, "info");
      else toast(`${request.title} ${approve ? "approved" : "dismissed"}`);
      queryClient.setQueryData<ScryerRequest[]>(listKey, (old) =>
        old?.filter((r) => r.id !== request.id),
      );
      if (approve) {
        queryClient.invalidateQueries({ queryKey: ["scryer", id, "titles", request.facet] });
        refreshTitleLists(queryClient, id);
      }
    },
    onError: (err, { approve }) =>
      toastError(`Failed to ${approve ? "approve" : "dismiss"} request`, err),
    // One action can resolve overlapping requests, and someone else may have
    // got there first.
    onSettled: () => queryClient.invalidateQueries({ queryKey: listKey }),
  });
}

export function useScryerAutoSearch(instanceId?: string) {
  const queryClient = useQueryClient();
  const { instanceId: id } = useInstanceTarget("scryer", instanceId);
  return useMutation({
    mutationFn: (target: ScryerSearchTarget) => searchScryer(target, id ?? undefined),
    onSuccess: (total) => {
      if (!total) return toast("Nothing to search for", "info");
      toast("Search started");
      // The server grabs on its own once its indexers have answered.
      scheduleGrabRecheck(
        `scryer:${id}:search`,
        () => queryClient.invalidateQueries({ queryKey: scryerArrQueueAdapter.queueQueryKey(id!) }),
        [10_000, 30_000, 60_000],
      );
    },
    onError: (err) => toastError("Search failed", err),
  });
}
