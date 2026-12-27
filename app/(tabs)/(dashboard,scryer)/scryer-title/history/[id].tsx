import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { ArrHistoryList } from "@/components/common/arr-history-list";
import { BackHeader } from "@/components/common/back-header";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { useScryerHistory } from "@/hooks/use-scryer";
import { normalizeScryerHistory } from "@/lib/arr-history";

export default function ScryerTitleHistoryScreen() {
  const { id, title, instanceId } = useLocalSearchParams<{
    id: string;
    title?: string;
    instanceId?: string;
  }>();
  const query = useScryerHistory(id, instanceId);

  return (
    <ScreenWrapper scrollable={false}>
      <BackHeader title={title ? `History · ${title}` : "History"} />
      {/* The rows bring their own margin; drop ScreenWrapper's. */}
      <View className="flex-1 -mx-4">
        <ArrHistoryList query={query} normalize={normalizeScryerHistory} />
      </View>
    </ScreenWrapper>
  );
}
