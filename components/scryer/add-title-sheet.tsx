import { useEffect, useState } from "react";
import { Clapperboard } from "lucide-react-native";
import { AddMediaSheet } from "@/components/common/add-media-sheet";
import { ErrorBanner } from "@/components/common/error-banner";
import { Select } from "@/components/ui/select";
import { useScryerAddOptions, useScryerAddTitle } from "@/hooks/use-scryer";
import { scryerAddInput, scryerMonitorOptions } from "@/lib/scryer-normalize";
import type { ScryerFacet, ScryerMetadata, ScryerMonitorType } from "@/services/scryer-api";

/** Mount with `key={facet}`: the library and monitor picks belong to one facet. */
export function ScryerAddTitleSheet({
  result,
  facet,
  onClose,
}: {
  result: ScryerMetadata | null;
  facet: ScryerFacet;
  onClose: () => void;
}) {
  const { data, error } = useScryerAddOptions(facet, result !== null);
  const add = useScryerAddTitle();
  const [libraryId, setLibraryId] = useState<string>();
  const [monitor, setMonitor] = useState<ScryerMonitorType>();
  useEffect(() => setMonitor(undefined), [result]);

  const libraries = data?.libraries ?? [];
  const library =
    libraries.find((l) => l.id === libraryId) ??
    libraries.find((l) => l.isDefault) ??
    libraries[0];
  const monitorOptions = scryerMonitorOptions(facet);
  const monitorType =
    monitor ??
    monitorOptions.find((o) => o.value === library?.defaultMonitorType)?.value ??
    monitorOptions[0].value;
  // The sheet preselects the first of each, so put the library's own first.
  const profiles =
    library &&
    [...(data?.profiles ?? [])].sort(
      (a, b) =>
        Number(b.id === library.qualityProfileId) - Number(a.id === library.qualityProfileId),
    );
  const folders =
    library && [...library.roots].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));

  return (
    <AddMediaSheet<string>
      visible={result !== null}
      onClose={onClose}
      result={
        result && {
          title: result.name,
          year: result.year ?? undefined,
          overview: result.overview ?? undefined,
          images: [{ coverType: "poster", url: result.posterUrl ?? "", remoteUrl: "" }],
        }
      }
      serviceId="scryer"
      memoryScope={library?.id}
      sheetTitle="Add to Scryer"
      submitLabel="Add"
      placeholderIcon={Clapperboard}
      profiles={profiles}
      folders={folders}
      tags={[]}
      isSubmitting={add.isPending}
      onSubmit={({ qualityProfileId, rootFolderPath }) => {
        const root = library?.roots.find((r) => r.path === rootFolderPath);
        if (!result || !library || !root) return;
        add.mutate(
          scryerAddInput(result, facet, {
            libraryId: library.id,
            rootFolderId: root.id,
            // Left unset, the title keeps following its library's profile.
            qualityProfileId:
              qualityProfileId === library.qualityProfileId ? undefined : qualityProfileId,
            monitorType,
          }),
          { onSuccess: onClose },
        );
      }}
    >
      {error ? (
        <ErrorBanner error={error} title="Failed to load libraries" className="mb-4" />
      ) : null}
      {libraries.length > 1 ? (
        <Select
          label="Library"
          value={library?.id}
          options={libraries.map((l) => ({ value: l.id, label: l.name }))}
          onChange={setLibraryId}
          containerClassName="mb-4"
        />
      ) : null}
      <Select
        label="Monitor"
        value={monitorType}
        options={monitorOptions}
        onChange={setMonitor}
        containerClassName="mb-4"
      />
    </AddMediaSheet>
  );
}
