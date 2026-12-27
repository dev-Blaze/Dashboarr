import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { useIsFocused } from "expo-router";
import { toast, toastError } from "@/components/ui/toast";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { toScryerLibrary } from "@/lib/scryer-normalize";
import {
  getScryerFacets,
  getScryerTitles,
  searchScryer,
  setScryerMonitored,
  type ScryerFacet,
  type ScryerSearchTarget,
  type ScryerTitle,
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

export function useScryerLibrary(facet: ScryerFacet) {
  const { instanceId: id, enabled } = useScryerTarget();
  return useQuery({
    queryKey: ["scryer", id, "titles", facet],
    queryFn: ({ signal }) => getScryerTitles(facet, id ?? undefined, signal),
    enabled: enabled && !!id,
    staleTime: LIBRARY_STALE_MS,
    select: toScryerLibrary,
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
