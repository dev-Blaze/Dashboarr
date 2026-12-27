import { useRouter } from "expo-router";
import { CalendarEventRow } from "@/components/common/calendar-event-row";
import type { ScryerCalendarItem } from "@/lib/scryer-calendar";
import { PREMIERE_BADGE } from "@/lib/season-premiere";

/** Scryer's row in the Calendar tab and the Releasing Soon card. */
export function ScryerCalendarRow({
  item,
  instanceId,
}: {
  item: ScryerCalendarItem;
  instanceId: string;
}) {
  const router = useRouter();
  return (
    <CalendarEventRow
      images={item.images}
      service="scryer"
      instanceId={instanceId}
      title={item.title}
      subtitle={item.subtitle}
      badge={item.premiere ? PREMIERE_BADGE : undefined}
      hasFile={item.hasFile}
      barColor={item.barColor}
      onPress={() => router.push(item.route)}
    />
  );
}
