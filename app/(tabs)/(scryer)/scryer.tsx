import { useState } from "react";
import { RefreshControl, ScrollView, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Clapperboard, Eye, EyeOff, Search } from "lucide-react-native";
import { ArrHistoryList } from "@/components/common/arr-history-list";
import { CachedDataBanner } from "@/components/common/cached-data-banner";
import { FilterSortSheet } from "@/components/common/filter-sort-sheet";
import { FilterTokenRow } from "@/components/common/filter-token-row";
import { ArrLibraryListRow } from "@/components/common/arr-library-list-row";
import { LibrarySearchField } from "@/components/common/library-search-field";
import { librarySortIcon } from "@/components/common/library-sort-icon";
import { LibraryToolbar, ToolbarIconButton } from "@/components/common/library-toolbar";
import {
  MonitoredLibraryGrid,
  MONITOR_FILTER_OPTIONS,
  type MonitorFilter,
} from "@/components/common/monitored-library-grid";
import { usePullToRefresh } from "@/components/common/pull-to-refresh";
import { ScreenWrapper, useScreenBottomPadding } from "@/components/common/screen-wrapper";
import { WorkspaceServiceGuard } from "@/components/common/workspace-service-guard";
import { ScryerQueueList } from "@/components/scryer/queue-list";
import { ScryerRequestList } from "@/components/scryer/request-list";
import { ScryerWantedList } from "@/components/scryer/wanted-list";
import { HealthIssuesBanner } from "@/components/services/health-issues-banner";
import { QueueIssuesBanner } from "@/components/services/queue-issues-banner";
import { ActionSheet, type ActionSheetAction } from "@/components/ui/action-sheet";
import { Icon } from "@/components/ui/icon";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useAppTheme } from "@/hooks/use-app-theme";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { useLibrarySearch } from "@/hooks/use-library-search";
import { useLibrarySearchFilter } from "@/hooks/use-library-search-filter";
import { useLibraryView } from "@/hooks/use-library-view";
import { useModalFlow } from "@/hooks/use-modal-flow";
import {
  useScryerAutoSearch,
  useScryerFacets,
  useScryerHistory,
  useScryerImportRefresh,
  useScryerLibrary,
  useScryerMonitor,
  useScryerRequests,
} from "@/hooks/use-scryer";
import { useUiScale } from "@/hooks/use-ui-scale";
import { normalizeScryerGlobalHistory } from "@/lib/arr-history";
import { scryerArrQueueAdapter } from "@/lib/arr-queue-adapters/scryer";
import { mediumHaptic } from "@/lib/haptics";
import { choiceToken, filterTokens } from "@/lib/library-filter-tokens";
import {
  compareScryer,
  scryerFacetOptions,
  scryerFooter,
  scryerIsMissing,
  scryerPosterStatus,
  scryerTitleHref,
  type ScryerItem,
} from "@/lib/scryer-normalize";
import {
  SCRYER_HISTORY_LIMIT,
  SCRYER_LIBRARY_LIMIT,
  type ScryerFacet,
} from "@/services/scryer-api";
import { useSortStore, type ScryerSortKey } from "@/store/sort-store";

type Tab = "library" | "queue" | "wanted" | "requests" | "history";

const TABS: { value: Tab; label: string }[] = [
  { value: "library", label: "Library" },
  { value: "queue", label: "Queue" },
  { value: "wanted", label: "Wanted" },
  { value: "requests", label: "Requests" },
  { value: "history", label: "History" },
];

const SORT_OPTIONS: { key: ScryerSortKey; label: string }[] = [
  { key: "added-desc", label: "Added: Newest First" },
  { key: "added-asc", label: "Added: Oldest First" },
  { key: "title-asc", label: "Title: A → Z" },
  { key: "title-desc", label: "Title: Z → A" },
  { key: "year-desc", label: "Year: Newest First" },
  { key: "year-asc", label: "Year: Oldest First" },
  { key: "size-desc", label: "Size: Largest First" },
  { key: "size-asc", label: "Size: Smallest First" },
];

export default function ScryerScreen() {
  return (
    <WorkspaceServiceGuard kinds={["scryer"]}>
      <ScryerContent />
    </WorkspaceServiceGuard>
  );
}

function ScryerHistory() {
  const query = useScryerHistory();
  return (
    <>
      {(query.data?.length ?? 0) >= SCRYER_HISTORY_LIMIT ? (
        <Text className="text-zinc-500 text-xs mb-2">
          Showing the latest {SCRYER_HISTORY_LIMIT} events.
        </Text>
      ) : null}
      {/* The rows bring their own margin; drop ScreenWrapper's. */}
      <View className="flex-1 -mx-4">
        <ArrHistoryList
          query={query}
          normalize={normalizeScryerGlobalHistory}
          emptyMessage="Nothing has been grabbed or imported yet. Pull to refresh."
        />
      </View>
    </>
  );
}

function ScryerContent() {
  const router = useRouter();
  const { instanceId } = useInstanceTarget("scryer");
  const [tab, setTab] = useState<Tab>("library");
  const [selected, setFacet] = useState<ScryerFacet>("MOVIE");
  const [monitorFilter, setMonitorFilter] = useState<MonitorFilter>("monitored");
  const [filterSortOpen, setFilterSortOpen] = useState(false);
  const sort = useSortStore((s) => s.scryer);
  const setSort = useSortStore((s) => s.setScryer);
  const search = useLibrarySearch();
  const view = useLibraryView("scryer", "poster");
  const theme = useAppTheme();
  const uiScale = useUiScale();
  const bottomPadding = useScreenBottomPadding();
  // Only what is on screen: the whole library is one download.
  const { refreshing, onRefresh } = usePullToRefresh(
    (tab === "library"
      ? ["titles", "facets", "queue", "health"]
      : ["queue", "wanted", "requests", "health"]
    ).map((k) => ["scryer", instanceId, k]),
  );
  // The Requests tab is offered only while something waits, or while it is open.
  const requestCount = useScryerRequests().data?.length ?? 0;
  const tabs = TABS.flatMap((t) => {
    if (t.value !== "requests") return [t];
    return requestCount || tab === t.value ? [{ ...t, label: `${t.label} (${requestCount})` }] : [];
  });

  const { data: viewable } = useScryerFacets();
  const facets = scryerFacetOptions(viewable);
  const facet = facets.some((f) => f.value === selected)
    ? selected
    : (facets[0]?.value ?? selected);
  const noun = scryerFacetOptions().find((f) => f.value === facet)!.label.toLowerCase();

  const { data, isLoading, error } = useScryerLibrary(facet, tab === "library");
  useScryerImportRefresh([["scryer", instanceId, "titles"]]);
  const searchFilter = useLibrarySearchFilter(data?.items, search.applied);
  const monitor = useScryerMonitor();
  const autoSearch = useScryerAutoSearch();

  const flow = useModalFlow<{ actions: ScryerItem }>();
  const target = flow.payload("actions");
  const actions: ActionSheetAction[] = target
    ? [
        {
          label: "Automatic Search",
          icon: <Icon icon={Search} size={18} color="#a1a1aa" />,
          onPress: () => autoSearch.mutate({ titleId: target.id }),
        },
        {
          label: target.monitored ? "Unmonitor" : "Monitor",
          icon: (
            <Icon icon={target.monitored ? EyeOff : Eye} size={18} color="#a1a1aa" />
          ),
          onPress: () =>
            monitor.mutate({ facet, titleId: target.id, monitored: !target.monitored }),
        },
      ]
    : [];
  const openActions = (item: ScryerItem) => {
    mediumHaptic();
    flow.open("actions", item);
  };
  const openAdd = (q?: string) =>
    router.push({ pathname: "/scryer/search", params: { facet, ...(q ? { q } : {}) } });
  const openDetail = (item: ScryerItem) =>
    router.push(scryerTitleHref(item.id, instanceId, facet));

  const tokens = filterTokens([
    choiceToken({
      key: "monitor",
      value: monitorFilter,
      defaultValue: "monitored",
      options: MONITOR_FILTER_OPTIONS,
      reset: () => setMonitorFilter("monitored"),
    }),
  ]);

  const header = (
    <>
      <LibraryToolbar
        title="Scryer"
        serviceId="scryer"
        actions={
          tab === "library" ? (
            <ToolbarIconButton icon={Search} label="Add title" onPress={() => openAdd()} />
          ) : undefined
        }
        view={tab === "library" ? { mode: view.mode, onToggle: view.toggle } : undefined}
      />
      <CachedDataBanner serviceId="scryer" label="Scryer" />
      <HealthIssuesBanner serviceId="scryer" className="mb-4" />
      <QueueIssuesBanner adapter={scryerArrQueueAdapter} className="mb-4" />
      <SegmentedControl
        options={tabs}
        value={tab}
        onChange={(next) => {
          setTab(next);
          search.reset();
        }}
        // It scrolls with four or more tabs; keep the column from squeezing it (#487).
        className="mb-4 grow-0 shrink-0"
      />
    </>
  );

  const libraryHeader = (
    <>
      {header}
      <SegmentedControl
        options={facets}
        value={facet}
        onChange={(next) => {
          setFacet(next);
          search.reset();
        }}
        className="mb-4"
      />
      <LibrarySearchField
        query={search.query}
        onQuery={search.setQuery}
        accessibilityLabel={`Search your ${noun}`}
        filter={{
          onPress: () => setFilterSortOpen(true),
          activeCount: tokens.length,
          sort: {
            icon: librarySortIcon(sort),
            label: SORT_OPTIONS.find((o) => o.key === sort)?.label ?? sort,
          },
        }}
      />
      <FilterTokenRow tokens={tokens} />
      {/* shortcut: one page of the server's maximum, paginate if a facet ever outgrows it */}
      {data?.hasMore ? (
        <Text className="text-zinc-500 text-xs mb-2">
          Showing the first {SCRYER_LIBRARY_LIMIT.toLocaleString()} {noun}.
        </Text>
      ) : null}
    </>
  );

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={onRefresh}
      tintColor="#3b82f6"
      colors={["#3b82f6"]}
      progressBackgroundColor={theme.surface}
    />
  );
  const contentContainerStyle = { paddingTop: 7 * uiScale, paddingBottom: bottomPadding };

  if (tab !== "library") {
    return (
      <ScreenWrapper scrollable={false}>
        {tab === "queue" ? (
          <ScrollView
            className="flex-1"
            contentContainerStyle={contentContainerStyle}
            refreshControl={refreshControl}
            showsVerticalScrollIndicator={false}
          >
            {header}
            <ScryerQueueList />
          </ScrollView>
        ) : tab === "wanted" ? (
          <ScryerWantedList {...{ header, refreshControl, contentContainerStyle }} />
        ) : tab === "requests" ? (
          <ScryerRequestList {...{ header, refreshControl, contentContainerStyle }} />
        ) : (
          // The history list is its own FlatList, so the header sits above it.
          <View className="flex-1" style={{ paddingTop: contentContainerStyle.paddingTop }}>
            {header}
            <ScryerHistory />
          </View>
        )}
      </ScreenWrapper>
    );
  }

  return (
    <ScreenWrapper scrollable={false}>
      <MonitoredLibraryGrid
        data={data?.items}
        isLoading={isLoading}
        error={error}
        monitorFilter={monitorFilter}
        isMissing={scryerIsMissing}
        search={{
          filter: searchFilter,
          query: search.applied,
          onShowAll: () => setMonitorFilter("all"),
          addSearch: { service: "Scryer", onPress: openAdd },
        }}
        sort={sort}
        compare={compareScryer}
        serviceId="scryer"
        placeholderIcon={Clapperboard}
        nounPlural={noun}
        renderFooter={scryerFooter}
        posterStatus={scryerPosterStatus}
        onItemPress={openDetail}
        onItemLongPress={openActions}
        mode={view.mode}
        renderRow={(item) => (
          <ArrLibraryListRow
            images={item.images}
            serviceId="scryer"
            placeholderIcon={Clapperboard}
            title={item.title}
            footer={scryerFooter(item)}
            status={scryerPosterStatus(item)}
            onPress={() => openDetail(item)}
            onLongPress={() => openActions(item)}
          />
        )}
        ListHeaderComponent={libraryHeader}
        refreshControl={refreshControl}
        contentContainerStyle={contentContainerStyle}
      />

      <ActionSheet
        {...flow.bind("actions")}
        title={target?.title}
        subtitle={target?.year ? String(target.year) : undefined}
        actions={actions}
      />

      <FilterSortSheet
        visible={filterSortOpen}
        onClose={() => setFilterSortOpen(false)}
        title={`Filter & sort ${noun}`}
        filterOptions={MONITOR_FILTER_OPTIONS.map((f) => ({ key: f.value, label: f.label }))}
        filterValue={monitorFilter}
        onFilterChange={setMonitorFilter}
        sortOptions={SORT_OPTIONS}
        sortValue={sort}
        onSortChange={setSort}
      />
    </ScreenWrapper>
  );
}
