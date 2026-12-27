import {
  getScryerImageUrl,
  getScryerQueue,
  getScryerWantedCount,
  removeScryerDownload,
  type ScryerQueue,
  type ScryerQueueRow,
} from "@/services/scryer-api";
import type { ArrQueueAdapter } from "@/lib/arr-queue-adapter";
import type { ArrQueueSeverity } from "@/lib/arr-queue-issues";
import { scryerTitleHref, sentenceCase } from "@/lib/scryer-normalize";
import { formatEta } from "@/lib/utils";

const ERROR_STATES = new Set(["IMPORT_FAILED", "REMOVE_FAILED"]);
const WARNING_STATES = new Set(["IMPORT_BLOCKED", "WARNING"]);
// The server reports supportsPause on import rows too, where it means nothing.
const PAUSABLE_STATES = new Set(["QUEUED", "DOWNLOADING", "WARNING", "IMPORTED_SEEDING"]);

function severityOf(state: string, attention: boolean): ArrQueueSeverity | null {
  if (ERROR_STATES.has(state)) return "error";
  return attention || WARNING_STATES.has(state) ? "warning" : null;
}

// The server orders by torrent hash: problems first, finished seeding last.
function rank(row: ScryerQueueRow): number {
  if (severityOf(row.displayState, row.attentionRequired)) return 0;
  return row.displayState === "IMPORTED_SEEDING" ? 2 : 1;
}

export const scryerArrQueueAdapter: ArrQueueAdapter = {
  serviceId: "scryer",
  displayName: "Scryer",
  listRoute: "/(tabs)/scryer",
  emptyQueueLabel: "Nothing in the queue",
  badgeColor: "rgba(79, 70, 229, 0.9)",

  queueQueryKey: (instanceId) => ["scryer", instanceId, "queue"] as const,
  wantedQueryKey: (instanceId) => ["scryer", instanceId, "wanted"] as const,

  fetchQueue: (instanceId) => getScryerQueue(instanceId),

  toItems: (data, instanceId) => {
    const { downloadQueuePage, downloadImport } = data as ScryerQueue;
    const rows = new Map(
      [...downloadQueuePage.items, ...downloadImport.items].map((r) => [r.id, r]),
    );
    return [...rows.values()].sort((a, b) => rank(a) - rank(b)).map((row) => ({
      id: row.id,
      posterUrl: getScryerImageUrl(row.title?.posterUrl, instanceId),
      title: row.title?.name || row.titleName,
      subtitle: row.remainingSeconds ? `ETA ${formatEta(row.remainingSeconds)}` : undefined,
      qualityLabel: row.clientName,
      progress: row.progressPercent / 100,
      detailPath: row.titleId ? scryerTitleHref(row.titleId, instanceId) : null,
      releaseTitle: row.titleName,
      severity: severityOf(row.displayState, row.attentionRequired),
      statusLabel: sentenceCase(row.displayState),
      messages: [
        ...new Set(
          [row.attentionReason, row.importErrorMessage, ...row.trackedStatusMessages].filter(
            (m): m is string => !!m,
          ),
        ),
      ],
      client: {
        clientId: row.clientId,
        clientType: row.clientType,
        downloadClientItemId: row.downloadClientItemId,
        canPause: row.supportsPause && PAUSABLE_STATES.has(row.displayState),
        canResume: row.supportsResume && row.displayState === "PAUSED",
        removing: row.displayState === "REMOVING",
      },
    }));
  },

  fetchWanted: (instanceId) => getScryerWantedCount(instanceId),
  wantedCount: (data) => data as number,
  // To count, the server rebuilds the whole Missing list, at most once a minute.
  wantedIntervalMs: 5 * 60_000,

  removeFromQueue: (instanceId, item) => removeScryerDownload(item.client!, instanceId),
  asyncRemoval: true,
  removeDescription:
    "Scryer asks the download client to drop this download. Downloaded files stay on disk.",

  supportsBlocklist: false,
};
