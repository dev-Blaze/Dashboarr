import { View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import { BackHeader } from "@/components/common/back-header";
import { ReleasesPicker } from "@/components/common/releases-picker";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { useGrabScryerRelease, useScryerReleases } from "@/hooks/use-scryer";
import { scryerEpisodeCode } from "@/lib/scryer-normalize";

export default function ScryerReleasesScreen() {
  const { id, title, instanceId, season, episode } = useLocalSearchParams<{
    id: string;
    title?: string;
    instanceId?: string;
    season?: string;
    episode?: string;
  }>();
  const query = useScryerReleases({ titleId: id, season, episode }, instanceId);
  const grab = useGrabScryerRelease(id, instanceId);
  const part = episode ? scryerEpisodeCode(season, episode) : season ? `Season ${season}` : null;

  return (
    <ScreenWrapper scrollable={false}>
      <BackHeader title={["Releases", title, part].filter(Boolean).join(" · ")} />
      <View className="flex-1">
        <ReleasesPicker service="scryer" query={query} onGrab={grab} instanceId={instanceId} />
      </View>
    </ScreenWrapper>
  );
}
