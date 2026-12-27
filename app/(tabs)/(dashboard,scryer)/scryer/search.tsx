import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Clapperboard } from "lucide-react-native";
import { BackHeader } from "@/components/common/back-header";
import { ErrorBanner } from "@/components/common/error-banner";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { ScryerAddTitleSheet } from "@/components/scryer/add-title-sheet";
import { ArrLibraryRow } from "@/components/search/arr-library-row";
import { MediaSearchResultCard } from "@/components/search/media-search-result-card";
import { EmptyState } from "@/components/ui/empty-state";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { TextInput } from "@/components/ui/text-input";
import { toast } from "@/components/ui/toast";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import {
  SCRYER_LOOKUP_MIN_CHARS,
  useScryerFacets,
  useScryerLibrary,
  useScryerLookup,
} from "@/hooks/use-scryer";
import { librarySearchIndex } from "@/hooks/use-library-search-filter";
import { matchLibraryIndex, mergeLibraryFirst } from "@/lib/library-search";
import { scryerFacetOptions, scryerTitleHref, scryerTitleKey } from "@/lib/scryer-normalize";
import type { ScryerFacet, ScryerMetadata } from "@/services/scryer-api";

// Longer than the *arr search screens: Scryer allows 30 lookups a minute.
const DEBOUNCE_MS = 600;

export default function ScryerSearchScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ q?: string; facet?: ScryerFacet }>();
  const { instanceId } = useInstanceTarget("scryer");
  const [facet, setFacet] = useState<ScryerFacet>(params.facet ?? "MOVIE");
  const [query, setQuery] = useState(params.q ?? "");
  const [target, setTarget] = useState<ScryerMetadata | null>(null);
  const trimmed = query.trim();
  const debounced = useDebouncedValue(trimmed, DEBOUNCE_MS);
  const { data: viewable } = useScryerFacets();
  const { data: library } = useScryerLibrary(facet);
  const lookup = useScryerLookup(debounced, facet);

  const searchable = trimmed.length >= SCRYER_LOOKUP_MIN_CHARS;
  const isLoading = searchable && (lookup.isFetching || debounced !== trimmed);

  const index = useMemo(() => librarySearchIndex(library?.items), [library]);
  // Titles already in the library match locally, on the keystroke.
  const rows = useMemo(
    () =>
      mergeLibraryFirst({
        libraryMatches: trimmed.length >= 2 ? matchLibraryIndex(index, trimmed) : [],
        lookupResults: debounced.length >= SCRYER_LOOKUP_MIN_CHARS ? lookup.data : undefined,
        libraryKey: (i) => scryerTitleKey(i.title, i.year),
        lookupKey: (r) =>
          r.presentInLibraryIds.length
            ? scryerTitleKey(r.name, r.year)
            : `new:${r.smgId}:${r.tvdbId}`,
      }),
    [index, trimmed, debounced, lookup.data],
  );

  const open = (id: string) => router.push(scryerTitleHref(id, instanceId, facet));
  const openExisting = (r: ScryerMetadata) => {
    const key = scryerTitleKey(r.name, r.year);
    const item = library?.items.find((i) => scryerTitleKey(i.title, i.year) === key);
    if (item) open(item.id);
    else toast("Already in your library", "info");
  };

  return (
    <ScreenWrapper>
      <BackHeader title="Add to Scryer" />

      <SegmentedControl
        options={scryerFacetOptions(viewable)}
        value={facet}
        onChange={setFacet}
        className="mb-4"
      />

      <TextInput
        placeholder="Search for a title..."
        value={query}
        onChangeText={setQuery}
        autoFocus
        containerClassName="mb-4"
      />

      {isLoading && <Text className="text-zinc-500 mb-3">Searching...</Text>}
      {lookup.isError && (
        <ErrorBanner error={lookup.error} title="Couldn't search Scryer" className="mb-4" />
      )}
      {searchable && !isLoading && !lookup.isError && rows.length === 0 && (
        <EmptyState title="No results" message={`Nothing found for "${trimmed}"`} />
      )}

      <View className="gap-3">
        {rows.map((row) =>
          row.kind === "library" ? (
            <ArrLibraryRow
              key={`lib:${row.item.id}`}
              serviceId="scryer"
              fallbackIcon={Clapperboard}
              display={{
                poster: row.item.images[0],
                title: row.item.title,
                metaLine: row.item.year ? String(row.item.year) : undefined,
              }}
              onOpen={() => open(row.item.id)}
            />
          ) : (
            <MediaSearchResultCard
              key={`new:${row.item.smgId}:${row.item.tvdbId}`}
              serviceId="scryer"
              poster={{ url: row.item.posterUrl ?? "", remoteUrl: "" }}
              fallbackIcon={Clapperboard}
              title={row.item.name}
              metaLine={row.item.year ? String(row.item.year) : undefined}
              overview={row.item.overview ?? undefined}
              alreadyAdded={row.item.presentInLibraryIds.length > 0}
              onSelect={() => setTarget(row.item)}
              onQuickAdd={() => setTarget(row.item)}
              onOpenExisting={() => openExisting(row.item)}
            />
          ),
        )}
      </View>

      <ScryerAddTitleSheet
        key={facet}
        facet={facet}
        result={target}
        onClose={() => setTarget(null)}
      />
    </ScreenWrapper>
  );
}
