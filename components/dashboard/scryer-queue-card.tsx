import { ArrQueueCard } from "@/components/dashboard/arr-queue-card";
import { scryerArrQueueAdapter } from "@/lib/arr-queue-adapters/scryer";
import type { WidgetComponentProps } from "@/components/dashboard/widget-registry";

export function ScryerQueueCard(props: WidgetComponentProps) {
  return <ArrQueueCard {...props} adapter={scryerArrQueueAdapter} />;
}
