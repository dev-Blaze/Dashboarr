import { useState } from "react";
import { Text, type RefreshControlProps, type StyleProp, type ViewStyle } from "react-native";
import { useRouter } from "expo-router";
import { Clapperboard, Info, Search } from "lucide-react-native";
import { ArrLibraryListRow } from "@/components/common/arr-library-list-row";
import { LibraryCollection } from "@/components/common/library-collection";
import { ActionSheet, type ActionSheetAction } from "@/components/ui/action-sheet";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { SegmentedControl } from "@/components/ui/segmented-control";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { useModalFlow } from "@/hooks/use-modal-flow";
import { useScryerAutoSearch, useScryerWanted } from "@/hooks/use-scryer";
import { mediumHaptic } from "@/lib/haptics";
import { scryerTitleHref, scryerWantedEpisode } from "@/lib/scryer-normalize";
import {
  SCRYER_WANTED_LIMIT,
  type ScryerWantedItem,
  type ScryerWantedKind,
} from "@/services/scryer-api";

const KINDS: { value: ScryerWantedKind; label: string }[] = [
  { value: "MISSING", label: "Missing" },
  { value: "CUTOFF_UPGRADE", label: "Upgrades" },
];

const name = (item?: ScryerWantedItem) => item?.titleName ?? "Unknown title";

/** What the Scryer tab gives each of its lists. */
export interface ScryerListProps {
  header: React.ReactNode;
  refreshControl: React.ReactElement<RefreshControlProps>;
  contentContainerStyle: StyleProp<ViewStyle>;
}

export function ScryerWantedList({ header, ...list }: ScryerListProps) {
  const router = useRouter();
  const { instanceId } = useInstanceTarget("scryer");
  const [kind, setKind] = useState<ScryerWantedKind>("MISSING");
  const { data, isLoading, error } = useScryerWanted(kind);
  const autoSearch = useScryerAutoSearch();
  const flow = useModalFlow<{ actions: ScryerWantedItem }>();
  const target = flow.payload("actions");

  const openActions = (item: ScryerWantedItem) => {
    mediumHaptic();
    flow.open("actions", item);
  };
  const actions: ActionSheetAction[] = target
    ? [
        {
          label: "Automatic Search",
          icon: <Icon icon={Search} size={18} color="#a1a1aa" />,
          // By row id: searching by title could search a whole series.
          onPress: () => autoSearch.mutate({ wantedItemId: target.id }),
        },
        {
          label: "Open title",
          icon: <Icon icon={Info} size={18} color="#a1a1aa" />,
          onPress: () =>
            flow.whenClear(() => router.push(scryerTitleHref(target.titleId, instanceId))),
        },
      ]
    : [];

  return (
    <>
      <LibraryCollection
        mode="list"
        data={data?.items ?? []}
        keyOf={(item) => item.id}
        renderRow={(item) => (
          <ArrLibraryListRow
            images={[{ coverType: "poster", url: item.title?.posterUrl ?? "", remoteUrl: "" }]}
            serviceId="scryer"
            placeholderIcon={Clapperboard}
            title={name(item)}
            footer={scryerWantedEpisode(item)}
            onPress={() => openActions(item)}
            onLongPress={() => openActions(item)}
          />
        )}
        isLoading={isLoading}
        error={error}
        errorTitle="Failed to load wanted items"
        empty={
          <EmptyState
            title={kind === "MISSING" ? "Nothing missing" : "Nothing to upgrade"}
            message="Items already downloading are not listed."
          />
        }
        ListHeaderComponent={
          <>
            {header}
            <SegmentedControl options={KINDS} value={kind} onChange={setKind} className="mb-4" />
            {data && data.totalCount > data.items.length ? (
              <Text className="text-zinc-500 text-xs mb-2">
                Showing the first {SCRYER_WANTED_LIMIT} of {data.totalCount.toLocaleString()}.
              </Text>
            ) : null}
          </>
        }
        {...list}
      />
      <ActionSheet
        {...flow.bind("actions")}
        title={name(target)}
        subtitle={target ? scryerWantedEpisode(target) : undefined}
        actions={actions}
      />
    </>
  );
}
