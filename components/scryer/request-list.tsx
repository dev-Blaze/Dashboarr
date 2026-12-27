import { Text } from "react-native";
import { Check, Clapperboard, X } from "lucide-react-native";
import { ArrLibraryListRow } from "@/components/common/arr-library-list-row";
import { LibraryCollection } from "@/components/common/library-collection";
import type { ScryerListProps } from "@/components/scryer/wanted-list";
import { ActionSheet, type ActionSheetAction } from "@/components/ui/action-sheet";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { useModalFlow } from "@/hooks/use-modal-flow";
import { useScryerRequestAction, useScryerRequests } from "@/hooks/use-scryer";
import { mediumHaptic } from "@/lib/haptics";
import { scryerCanApprove, scryerRequestFooter } from "@/lib/scryer-normalize";
import { SCRYER_REQUEST_LIMIT, type ScryerRequest } from "@/services/scryer-api";

function approveHint(request: ScryerRequest): string | undefined {
  if (!scryerCanApprove(request)) return "Approve this one in Scryer";
  if (request.decision === null) return "Any rule suggestion is no longer known";
}

export function ScryerRequestList({ header, ...list }: ScryerListProps) {
  const { data, isLoading, error } = useScryerRequests();
  const action = useScryerRequestAction();
  const flow = useModalFlow<{ actions: ScryerRequest }>();
  const target = flow.payload("actions");

  const openActions = (item: ScryerRequest) => {
    mediumHaptic();
    flow.open("actions", item);
  };
  const footer = (item: ScryerRequest) =>
    action.isPending && action.variables.request.id === item.id
      ? action.variables.approve
        ? "Approving…"
        : "Dismissing…"
      : scryerRequestFooter(item);
  const actions: ActionSheetAction[] = target
    ? [
        {
          label: "Approve",
          subtitle: approveHint(target),
          icon: <Icon icon={Check} size={18} color="#a1a1aa" />,
          disabled: action.isPending || !scryerCanApprove(target),
          onPress: () => action.mutate({ request: target, approve: true }),
        },
        {
          label: "Dismiss",
          icon: <Icon icon={X} size={18} color="#ef4444" />,
          variant: "danger",
          disabled: action.isPending,
          onPress: () => action.mutate({ request: target, approve: false }),
        },
      ]
    : [];

  return (
    <>
      <LibraryCollection
        mode="list"
        data={data ?? []}
        keyOf={(item) => item.id}
        renderRow={(item) => (
          <ArrLibraryListRow
            images={[{ coverType: "poster", url: item.posterUrl ?? "", remoteUrl: "" }]}
            serviceId="scryer"
            placeholderIcon={Clapperboard}
            title={item.title}
            footer={footer(item)}
            onPress={() => openActions(item)}
            onLongPress={() => openActions(item)}
          />
        )}
        isLoading={isLoading}
        error={error}
        errorTitle="Failed to load requests"
        // The server leaves out, without an error, what the key cannot manage.
        empty={
          <EmptyState
            title="No pending requests"
            message="Requests for libraries your API key cannot manage are not shown."
          />
        }
        ListHeaderComponent={
          <>
            {header}
            {data && data.length >= SCRYER_REQUEST_LIMIT ? (
              <Text className="text-zinc-500 text-xs mb-2">
                Showing the oldest {SCRYER_REQUEST_LIMIT} requests.
              </Text>
            ) : null}
          </>
        }
        {...list}
      />
      <ActionSheet
        {...flow.bind("actions")}
        title={target?.title}
        subtitle={target ? scryerRequestFooter(target) : undefined}
        actions={actions}
      />
    </>
  );
}
