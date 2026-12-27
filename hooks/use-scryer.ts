import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { toast, toastError } from "@/components/ui/toast";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { scryerArrQueueAdapter } from "@/lib/arr-queue-adapters/scryer";
import { toScryerLibrary } from "@/lib/scryer-normalize";
import { POLLING_INTERVALS } from "@/lib/constants";
import {
  getScryerEpisodes,
  getScryerFacets,
  getScryerHistory,
  getScryerQueue,
  getScryerTitle,
  getScryerTitles,
  searchScryer,
  setScryerDownloadPaused,
  setScryerMonitored,
  type ScryerDownloadRef,
  type ScryerFacet,
  type ScryerSearchTarget,
  type ScryerTitle,
  type ScryerTitleDetail,
  type ScryerTitles,
} from "@/services/scryer-api";

// The whole facet is one request and nothing polls: reload on pull-to-refresh.
const LIBRARY_STALE_MS = 5 * 60_000;

// Disabled while the screen is hidden: no poll, no refetch, and the data stays.
function useScryerTarget(instanceId?: string) {
  const focused = useIsFocused();
  const { instanceId: id, enabled } = useInstanceTarget("scryer", instanceId);
  return { instanceId: id, enabled: enabled && focused };
}

// Patch one library row: refetching would reload the whole facet. setState, not
// setQueryData: that would also call the rest of the list fresh again.
function patchTitleRow(
  queryClient: QueryClient,
  instanceId: string | null,
  facet: ScryerFacet,
  titleId: string,
  patch: Partial<ScryerTitle>,
) {
  const query = queryClient
    .getQueryCache()
    .find<ScryerTitles>({ queryKey: ["scryer", instanceId, "titles", facet] });
  const data = query?.state.data;
  if (!data) return;
  const items = data.items.map((t) => (t.id === titleId ? { ...t, ...patch } : t));
  query.setState({ data: { ...data, items } });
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

export function useScryerAutoSearch(instanceId?: string) {
  const { instanceId: id } = useInstanceTarget("scryer", instanceId);
  return useMutation({
    mutationFn: (target: ScryerSearchTarget) => searchScryer(target, id ?? undefined),
    onSuccess: (total) =>
      total ? toast("Search started") : toast("Nothing to search for", "info"),
    onError: (err) => toastError("Search failed", err),
  });
}
