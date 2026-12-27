import { Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import {
  Bookmark,
  Clapperboard,
  History,
  MoreHorizontal,
  Search,
  Trash2,
} from "lucide-react-native";
import { BackHeader } from "@/components/common/back-header";
import { ConfirmModal } from "@/components/common/confirm-modal";
import { ReleaseSearchSheet } from "@/components/common/release-search-sheet";
import { ErrorBanner } from "@/components/common/error-banner";
import { ExpandableText } from "@/components/common/expandable-text";
import { MediaActionBar } from "@/components/common/media-action-bar";
import { MediaDetailHero } from "@/components/common/media-detail-hero";
import { MediaDetailSkeleton } from "@/components/common/media-detail-skeleton";
import { MediaStatsStrip } from "@/components/common/media-stats-strip";
import { usePullToRefresh } from "@/components/common/pull-to-refresh";
import { ScreenWrapper } from "@/components/common/screen-wrapper";
import { ScryerSeasonCard } from "@/components/scryer/season-card";
import { LanguageLines } from "@/components/subtitles/language-lines";
import { ActionSheet } from "@/components/ui/action-sheet";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Icon } from "@/components/ui/icon";
import { SectionLabel } from "@/components/ui/section-label";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { useModalFlow } from "@/hooks/use-modal-flow";
import {
  useScryerAutoSearch,
  useScryerDelete,
  useScryerDeletePreview,
  useScryerImportRefresh,
  useScryerMonitor,
  useScryerSubtitles,
  useScryerTitle,
} from "@/hooks/use-scryer";
import { useServiceImage } from "@/hooks/use-service-image";
import {
  scryerDeleteConfirm,
  scryerLanguages,
  scryerMetaLine,
  scryerRatings,
  scryerStats,
  scryerStatusBadge,
  sortNumerically,
} from "@/lib/scryer-normalize";
import { formatBytes } from "@/lib/utils";
import { isStaleDeletePreview, type ScryerFacet } from "@/services/scryer-api";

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
  const remove = useScryerDelete(instanceId);
  const flow = useModalFlow<{
    search: void;
    actions: void;
    confirmDelete: "keep" | "withFiles";
  }>();
  const withFiles = flow.payload("confirmDelete") === "withFiles";
  const preview = useScryerDeletePreview(
    id,
    withFiles && flow.isOpen("confirmDelete"),
    instanceId,
  );
  // Costs search budget: a movie only once it has a file; seasons ask themselves.
  const subtitles = useScryerSubtitles(
    id,
    instanceId,
    title?.facet === "MOVIE" && !!title.mediaFiles?.length,
  );
  const { instanceId: target } = useInstanceTarget("scryer", instanceId);
  const queryKeys = [
    ["scryer", target, "title", id],
    ["scryer", target, "season"],
    ["scryer", target, "subtitles", id],
  ];
  const { refreshing, onRefresh } = usePullToRefresh(queryKeys);
  useScryerImportRefresh(queryKeys, id, instanceId);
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
  const confirm = scryerDeleteConfirm(title.name, withFiles, preview);

  const handleDelete = () => {
    const fingerprint = withFiles ? preview.data?.fingerprint : undefined;
    // Never fall back to a keep-files delete when the user chose files.
    if (withFiles && !fingerprint) return;
    flow.close();
    remove.mutate(
      { titleId: title.id, facet: title.facet, fingerprint },
      {
        onSuccess: () => flow.back(),
        onError: (err) => {
          if (isStaleDeletePreview(err)) flow.open("confirmDelete", "withFiles");
        },
      },
    );
  };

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
              onPress: () => flow.open("search"),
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
            {
              key: "more",
              icon: MoreHorizontal,
              label: "More",
              loading: remove.isPending,
              onPress: () => flow.open("actions"),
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
              {subtitles.isError ? (
                <Text className="text-zinc-500 text-xs mb-2">Couldn't load subtitle files</Text>
              ) : null}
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
                  <LanguageLines {...scryerLanguages([f], subtitles.data)!} />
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

      <ReleaseSearchSheet
        {...flow.bind("search")}
        subtitle={title.name}
        onAutomaticSearch={() => autoSearch.mutate({ titleId: title.id })}
        onInteractiveSearch={() =>
          flow.whenClear(() =>
            router.push({
              pathname: "/scryer-title/releases/[id]",
              params: { id, title: title.name, ...(instanceId ? { instanceId } : {}) },
            }),
          )
        }
      />

      <ActionSheet
        {...flow.bind("actions")}
        title={title.name}
        actions={[
          {
            label: "Delete",
            subtitle: "Keep the files on disk",
            icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
            variant: "danger",
            onPress: () => flow.open("confirmDelete", "keep"),
          },
          {
            label: "Delete + Files",
            icon: <Icon icon={Trash2} size={18} color="#ef4444" />,
            variant: "danger",
            onPress: () => flow.open("confirmDelete", "withFiles"),
          },
        ]}
      />

      <ConfirmModal
        {...flow.bind("confirmDelete")}
        title={withFiles ? "Delete title + files?" : "Delete title?"}
        message={confirm.message}
        confirmDisabled={confirm.disabled}
        tone="danger"
        icon={Trash2}
        onConfirm={handleDelete}
      />
    </ScreenWrapper>
  );
}
