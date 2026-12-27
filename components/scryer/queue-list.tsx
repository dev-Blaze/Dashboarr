import { Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Info, Pause, Play, Trash2 } from "lucide-react-native";
import { ConfirmModal } from "@/components/common/confirm-modal";
import { ErrorBanner } from "@/components/common/error-banner";
import { ActionSheet, type ActionSheetAction } from "@/components/ui/action-sheet";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { ProgressBar } from "@/components/ui/progress-bar";
import { SkeletonCardContent } from "@/components/ui/skeleton";
import { useRemoveFromArrQueue } from "@/hooks/use-arr-queue-issues";
import { useModalFlow } from "@/hooks/use-modal-flow";
import { useScryerPause, useScryerQueue } from "@/hooks/use-scryer";
import type { ArrQueueItem } from "@/lib/arr-queue-adapter";
import { scryerArrQueueAdapter as adapter } from "@/lib/arr-queue-adapters/scryer";
import { BAR_KIND_COLOR, DOWNLOAD_INDICATOR_COLOR } from "@/lib/arr-poster-status";
import { mediumHaptic } from "@/lib/haptics";

function barColor({ severity, client }: ArrQueueItem): string {
  if (severity === "error") return BAR_KIND_COLOR.danger;
  if (severity === "warning" || client?.canResume) return BAR_KIND_COLOR.warning;
  return DOWNLOAD_INDICATOR_COLOR.downloading;
}

export function ScryerQueueList() {
  const router = useRouter();
  const { data, isLoading, error, instanceId } = useScryerQueue();
  const pause = useScryerPause();
  const remove = useRemoveFromArrQueue(adapter);
  const flow = useModalFlow<{ actions: ArrQueueItem; confirmRemove: ArrQueueItem }>();

  const items = data && instanceId ? adapter.toItems(data, instanceId) : [];
  const target = flow.payload("actions");
  const removing = flow.payload("confirmRemove");

  const openActions = (item: ArrQueueItem) => {
    mediumHaptic();
    flow.open("actions", item);
  };

  const client = target?.client;
  const actions: ActionSheetAction[] =
    target && client
      ? [
          ...(target.detailPath
            ? [
                {
                  label: "Open title",
                  icon: <Icon icon={Info} size={18} color="#a1a1aa" />,
                  onPress: () => flow.whenClear(() => router.push(target.detailPath!)),
                },
              ]
            : []),
          ...(client.canPause || client.canResume
            ? [
                {
                  label: client.canPause ? "Pause" : "Resume",
                  icon: <Icon icon={client.canPause ? Pause : Play} size={18} color="#a1a1aa" />,
                  onPress: () => pause.mutate({ item: client, paused: client.canPause }),
                },
              ]
            : []),
          {
            label: "Remove from queue",
            icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
            variant: "danger",
            disabled: client.removing,
            onPress: () => flow.open("confirmRemove", target),
          },
        ]
      : [];

  // Not ready means the server has not polled its clients yet, not "empty".
  const loading = isLoading || (data && !data.downloadQueuePage.ready && !items.length);
  const total = data ? data.downloadQueuePage.totalCount + data.downloadImport.totalCount : 0;

  return (
    <View className="gap-2">
      {error ? <ErrorBanner error={error} title="Failed to load queue" /> : null}
      {loading ? (
        <SkeletonCardContent rows={3} />
      ) : data && !items.length ? (
        <EmptyState title="Queue empty" message={adapter.emptyQueueLabel} />
      ) : null}
      {data?.downloadQueuePage.stale ? (
        <Text className="text-zinc-500 text-xs">The queue may be out of date.</Text>
      ) : null}

      {items.map((item) => (
        <Card
          key={item.id}
          onPress={() =>
            item.detailPath ? router.push(item.detailPath) : openActions(item)
          }
          onLongPress={() => openActions(item)}
        >
          <View className="flex-row items-center justify-between gap-2">
            <Text className="text-zinc-200 text-sm flex-1" numberOfLines={1}>
              {item.releaseTitle}
            </Text>
            <Badge label={item.qualityLabel} />
          </View>
          <ProgressBar progress={item.progress} fillColor={barColor(item)} className="mt-2" />
          <Text className="text-zinc-500 text-xs mt-1">
            {[item.statusLabel, `${Math.round(item.progress * 100)}%`, item.subtitle]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        </Card>
      ))}

      {total > items.length ? (
        <Text className="text-zinc-500 text-xs">
          Showing {items.length} of {total} downloads.
        </Text>
      ) : null}

      <ActionSheet
        {...flow.bind("actions")}
        title={target?.releaseTitle}
        subtitle={target?.statusLabel}
        actions={actions}
      />
      <ConfirmModal
        {...flow.bind("confirmRemove")}
        title="Remove from queue?"
        message={`${adapter.removeDescription}\n\n${removing?.releaseTitle ?? ""}`}
        icon={Trash2}
        tone="danger"
        confirmLabel="Remove"
        onConfirm={() => {
          flow.close();
          if (removing) remove.mutate({ item: removing, mode: "remove" });
        }}
      />
    </View>
  );
}
