import { Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Bookmark, Clapperboard, History, Search } from "lucide-react-native";
import { BackHeader } from "@/components/common/back-header";
import { ErrorBanner } from "@/components/common/error-banner";
import { ExpandableText } from "@/components/common/expandable-text";
import { MediaActionBar } from "@/components/common/media-action-bar";
import { MediaDetailHero } from "@/components/common/media-detail-hero";
import { MediaDetailSkeleton } from "@/components/common/media-detail-skeleton";
import { MediaStatsStrip } from "@/components/common/media-stats-strip";
import { usePullToRefresh } from "@/components/common/pull-to-refresh";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { ScryerSeasonCard } from "@/components/scryer/season-card";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { SectionLabel } from "@/components/ui/section-label";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import {
  useScryerAutoSearch,
  useScryerMonitor,
  useScryerTitle,
} from "@/hooks/use-scryer";
import { useServiceImage } from "@/hooks/use-service-image";
import {
  scryerMetaLine,
  scryerRatings,
  scryerStats,
  scryerStatusBadge,
  sortNumerically,
} from "@/lib/scryer-normalize";
import { formatBytes } from "@/lib/utils";
import type { ScryerFacet } from "@/services/scryer-api";

export default function ScryerTitleScreen() {
  const { id, instanceId, facet } = useLocalSearchParams<{
    id: string;
    instanceId?: string;
    facet?: ScryerFacet;
  }>();
  const router = useRouter();
  const { data: title, isLoading, error } = useScryerTitle(id, instanceId, facet);
  const monitor = useScryerMonitor(instanceId);
  const autoSearch = useScryerAutoSearch(instanceId);
  const { instanceId: target } = useInstanceTarget("scryer", instanceId);
  const { refreshing, onRefresh } = usePullToRefresh([
    ["scryer", target, "title", id],
    ["scryer", target, "season"],
  ]);
  const poster = useServiceImage(
    title?.posterUrl ? { url: title.posterUrl, remoteUrl: "" } : undefined,
    "scryer",
    instanceId,
  );
  const backdrop = useServiceImage(
    title?.backgroundUrl ? { url: title.backgroundUrl, remoteUrl: "" } : undefined,
    "scryer",
    instanceId,
  );

  if (!title) {
    if (isLoading) return <MediaDetailSkeleton />;
    return (
      <ScreenWrapper>
        <BackHeader />
        {error ? (
          <ErrorBanner error={error} title="Failed to load title" />
        ) : (
          <EmptyState
            title="Title not found"
            message="It may have been deleted, or this API key cannot see it."
          />
        )}
      </ScreenWrapper>
    );
  }

  const { ratings, links } = scryerRatings(title);
  const badge = scryerStatusBadge(title);
  const isMovie = title.facet === "MOVIE";

  return (
    <ScreenWrapper edgeToEdge refreshing={refreshing} onRefresh={onRefresh}>
      <MediaDetailHero
        backdropUrl={backdrop.src}
        posterUrl={poster.src}
        onBackdropError={backdrop.onError}
        onPosterError={poster.onError}
        title={title.name}
        metaLine={scryerMetaLine(title)}
        ratings={ratings}
        ratingLinks={links}
        posterFallbackIcon={Clapperboard}
        badges={
          <>
            <Badge label={badge.label} variant={badge.variant} />
            {title.certificationLabel ? <Badge label={title.certificationLabel} /> : null}
          </>
        }
      />

      <View className="px-4 mt-6">
        <MediaActionBar
          className="mb-4"
          actions={[
            {
              key: "monitor",
              icon: Bookmark,
              label: title.monitored ? "Monitored" : "Monitor",
              active: title.monitored,
              loading: monitor.isPending,
              onPress: () =>
                monitor.mutate({
                  facet: title.facet,
                  titleId: title.id,
                  monitored: !title.monitored,
                }),
            },
            {
              key: "search",
              icon: Search,
              label: "Search",
              loading: autoSearch.isPending,
              onPress: () => autoSearch.mutate({ titleId: title.id }),
            },
            {
              key: "history",
              icon: History,
              label: "History",
              onPress: () =>
                router.push({
                  pathname: "/scryer-title/history/[id]",
                  params: { id, title: title.name, ...(instanceId ? { instanceId } : {}) },
                }),
            },
          ]}
        />

        <MediaStatsStrip stats={scryerStats(title)} className="mb-5" />

        {title.overview ? (
          <View className="mb-5">
            <SectionLabel>Overview</SectionLabel>
            <ExpandableText text={title.overview} numberOfLines={4} />
          </View>
        ) : null}

        {isMovie ? (
          title.mediaFiles?.length ? (
            <View className="mb-5">
              <SectionLabel>File</SectionLabel>
              {title.mediaFiles.map((f) => (
                <Card key={f.id} className="mb-2">
                  <Text className="text-zinc-200 text-sm">
                    {f.filePath.split(/[\\/]/).pop()}
                  </Text>
                  <Text className="text-zinc-500 text-xs mt-1">
                    {[f.resolution, f.sourceType, f.videoCodec, f.audioCodec, formatBytes(f.sizeBytes)]
                      .filter(Boolean)
                      .join(" · ")}
                  </Text>
                </Card>
              ))}
            </View>
          ) : null
        ) : (
          <View className="mb-5">
            <SectionLabel>Seasons</SectionLabel>
            {sortNumerically(title.collections, (c) => c.collectionIndex).map((season) => (
              <ScryerSeasonCard
                key={season.id}
                season={season}
                title={title}
                instanceId={instanceId}
              />
            ))}
          </View>
        )}
      </View>
    </ScreenWrapper>
  );
}
