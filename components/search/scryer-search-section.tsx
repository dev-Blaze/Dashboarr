import { useRouter } from "expo-router";
import { Pressable, Text } from "react-native";
import { Clapperboard } from "lucide-react-native";
import { ArrLibraryRow } from "@/components/search/arr-library-row";
import { SearchSection } from "@/components/search/search-section";
import { useInstanceTarget } from "@/hooks/use-instance-target";
import { useScryerFind } from "@/hooks/use-scryer";
import { scryerTitleHref } from "@/lib/scryer-normalize";

/**
 * Scryer titles already there. Adding stays on the add screen, so global search
 * never spends Scryer's lookup budget by itself.
 */
export function ScryerSearchSection({ query }: { query: string }) {
  const router = useRouter();
  const { instanceId } = useInstanceTarget("scryer");
  const { data, isLoading, isError, error } = useScryerFind(query);
  const titles = data ?? [];

  return (
    <SearchSection
      title="Movies & TV"
      icon={Clapperboard}
      serviceLabel="Scryer"
      total={titles.length}
      isLoading={isLoading}
      isError={isError}
      error={error}
      footer={
        <Pressable
          onPress={() => router.push({ pathname: "/scryer/search", params: { q: query } })}
          accessibilityRole="button"
          className="py-1.5 active:opacity-70"
          hitSlop={4}
        >
          <Text className="text-primary text-sm font-medium">Find new titles →</Text>
        </Pressable>
      }
    >
      {titles.map((t) => (
        <ArrLibraryRow
          key={t.id}
          serviceId="scryer"
          fallbackIcon={Clapperboard}
          display={{
            poster: { url: t.posterUrl ?? "", remoteUrl: "" },
            title: t.name,
            metaLine: t.year ? String(t.year) : undefined,
          }}
          onOpen={() => router.push(scryerTitleHref(t.id, instanceId, t.facet))}
        />
      ))}
    </SearchSection>
  );
}
