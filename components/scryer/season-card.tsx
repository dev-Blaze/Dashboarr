import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { Bookmark, Search, UserSearch } from "lucide-react-native";
import { ErrorBanner } from "@/components/common/error-banner";
import { LanguageLines } from "@/components/subtitles/language-lines";
import { CollapsibleCard } from "@/components/ui/collapsible-card";
import { Icon } from "@/components/ui/icon";
import { ProgressBar } from "@/components/ui/progress-bar";
import { SkeletonCardContent } from "@/components/ui/skeleton";
import {
  useScryerAutoSearch,
  useScryerChildMonitor,
  useScryerEpisodes,
  useScryerSubtitles,
} from "@/hooks/use-scryer";
import { lightHaptic } from "@/lib/haptics";
import {
  collectionLabel,
  episodeState,
  scryerLanguages,
  seasonNumberOf,
  sortNumerically,
} from "@/lib/scryer-normalize";
import { localDateKey } from "@/lib/utils";
import type { ScryerCollection, ScryerTitleDetail } from "@/services/scryer-api";

export function ScryerSeasonCard({
  season,
  title,
  instanceId,
}: {
  season: ScryerCollection;
  title: ScryerTitleDetail;
  instanceId?: string;
}) {
  const router = useRouter();
  const monitor = useScryerChildMonitor(title.id, season.id, instanceId);
  const autoSearch = useScryerAutoSearch(instanceId);
  const openReleases = (seasonNumber: number, episode?: string) =>
    router.push({
      pathname: "/scryer-title/releases/[id]",
      params: {
        id: title.id,
        title: title.name,
        season: String(seasonNumber),
        ...(episode ? { episode } : {}),
        ...(instanceId ? { instanceId } : {}),
      },
    });
  const label = collectionLabel(season);
  const number = seasonNumberOf(season);
  const onDisk = season.episodesOnDisk ?? 0;
  const expected = season.episodesExpected ?? 0;

  return (
    <CollapsibleCard
      className="mb-3"
      accessibilityLabel={label}
      title={<Text className="text-zinc-200 text-sm font-medium">{label}</Text>}
      right={
        <View className="flex-row items-center gap-1">
          <MonitorButton
            monitored={season.monitored}
            disabled={monitor.isPending}
            label={label}
            onPress={() =>
              monitor.mutate({ monitored: !season.monitored })
            }
          />
          {number === null ? null : (
            <>
              <RowButton
                icon={Search}
                label={`Automatic search for ${label}`}
                disabled={autoSearch.isPending}
                onPress={() => autoSearch.mutate({ titleId: title.id, seasonNumber: number })}
              />
              <RowButton
                icon={UserSearch}
                label={`Interactive search for ${label}`}
                onPress={() => openReleases(number)}
              />
            </>
          )}
        </View>
      }
      summary={
        expected > 0 ? (
          <View className="mt-2">
            <ProgressBar progress={onDisk / expected} />
            <Text className="text-zinc-500 text-xs mt-1">
              {onDisk}/{expected} episodes
            </Text>
          </View>
        ) : null
      }
    >
      {/* Mounted only while expanded, so episodes load on demand. */}
      <EpisodeList
        titleId={title.id}
        collectionId={season.id}
        seasonNumber={number}
        instanceId={instanceId}
        monitor={monitor}
        autoSearch={autoSearch}
        openReleases={openReleases}
      />
    </CollapsibleCard>
  );
}

function EpisodeList({
  titleId,
  collectionId,
  seasonNumber,
  instanceId,
  monitor,
  autoSearch,
  openReleases,
}: {
  titleId: string;
  collectionId: string;
  seasonNumber: number | null;
  instanceId?: string;
  monitor: ReturnType<typeof useScryerChildMonitor>;
  autoSearch: ReturnType<typeof useScryerAutoSearch>;
  openReleases: (seasonNumber: number, episode?: string) => void;
}) {
  const { data, isLoading, error } = useScryerEpisodes(collectionId, instanceId);
  // Costs search budget: only once an episode here has a file.
  const subtitles = useScryerSubtitles(
    titleId,
    instanceId,
    !!data?.some((e) => e.mediaFiles.length),
  );
  const today = localDateKey();

  if (isLoading) return <SkeletonCardContent rows={3} />;
  if (error) {
    return <ErrorBanner error={error} title="Failed to load episodes" className="mt-3" />;
  }
  if (!data?.length) return <Text className="text-zinc-500 text-xs mt-3">No episodes</Text>;

  return (
    <View className="mt-2">
      {subtitles.isError ? (
        <Text className="text-zinc-500 text-xs mb-2">Couldn't load subtitle files</Text>
      ) : null}
      {sortNumerically(data, (e) => e.episodeNumber).map((e) => {
        const name = [e.episodeNumber, e.title].filter(Boolean).join(". ") || "Episode";
        const languages = scryerLanguages(e.mediaFiles, subtitles.data);
        return (
          <View key={e.id} className="flex-row items-center gap-1 py-2 border-t border-border/60">
            <View className="flex-1">
              <Text className="text-zinc-200 text-sm" numberOfLines={2}>
                {name}
              </Text>
              <Text className="text-zinc-500 text-xs mt-0.5" numberOfLines={1}>
                {[e.airDate, episodeState(e, today)].filter(Boolean).join(" · ")}
              </Text>
              {languages ? <LanguageLines {...languages} stacked /> : null}
            </View>
            <MonitorButton
              monitored={e.monitored}
              disabled={monitor.isPending}
              label={name}
              onPress={() =>
                monitor.mutate({ episodeId: e.id, monitored: !e.monitored })
              }
            />
            <RowButton
              icon={Search}
              label={`Automatic search for ${name}`}
              disabled={autoSearch.isPending}
              onPress={() => autoSearch.mutate({ episodeId: e.id })}
            />
            {seasonNumber === null || !e.episodeNumber ? null : (
              <RowButton
                icon={UserSearch}
                label={`Interactive search for ${name}`}
                onPress={() => openReleases(seasonNumber, e.episodeNumber!)}
              />
            )}
          </View>
        );
      })}
    </View>
  );
}

function MonitorButton({
  monitored,
  label,
  ...props
}: {
  monitored: boolean;
  label: string;
  disabled: boolean;
  onPress: () => void;
}) {
  return (
    <RowButton
      {...props}
      icon={Bookmark}
      filled={monitored}
      label={`${monitored ? "Unmonitor" : "Monitor"} ${label}`}
    />
  );
}

function RowButton({
  icon,
  label,
  onPress,
  disabled = false,
  filled = false,
}: {
  icon: React.ComponentType<any>;
  label: string;
  onPress: () => void;
  disabled?: boolean;
  filled?: boolean;
}) {
  return (
    <Pressable
      onPress={() => {
        lightHaptic();
        onPress();
      }}
      disabled={disabled}
      hitSlop={6}
      className={`p-2 active:opacity-60 ${disabled ? "opacity-50" : ""}`}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <Icon
        icon={icon}
        size={18}
        color={filled ? "#60a5fa" : "#a1a1aa"}
        fill={filled ? "#60a5fa" : "transparent"}
      />
    </Pressable>
  );
}
