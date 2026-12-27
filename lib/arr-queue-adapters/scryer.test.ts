jest.mock("@/services/scryer-api", () => ({
  getScryerImageUrl: jest.fn((path, instanceId) => (path ? `http://${instanceId}${path}` : null)),
  getScryerQueue: jest.fn(),
  removeScryerDownload: jest.fn(),
}));

import { scryerArrQueueAdapter } from "@/lib/arr-queue-adapters/scryer";
import {
  removeScryerDownload,
  type ScryerQueue,
  type ScryerQueueRow,
} from "@/services/scryer-api";

const row = (id: string, over: Partial<ScryerQueueRow> = {}): ScryerQueueRow => ({
  id,
  downloadClientItemId: `item-${id}`,
  clientId: "c1",
  clientName: "Client",
  clientType: "qbittorrent",
  titleId: "t1",
  titleName: "The.Paper.Lighthouse.2025.1080p",
  title: { name: "The Paper Lighthouse", posterUrl: "/images/p/w250" },
  displayState: "DOWNLOADING",
  progressPercent: 40,
  remainingSeconds: null,
  supportsPause: true,
  supportsResume: true,
  attentionRequired: false,
  attentionReason: null,
  importErrorMessage: null,
  trackedStatusMessages: [],
  ...over,
});

const items = (active: ScryerQueueRow[], importing: ScryerQueueRow[] = []) => {
  const data: ScryerQueue = {
    downloadQueuePage: { ready: true, stale: false, totalCount: active.length, items: active },
    downloadImport: { totalCount: importing.length, items: importing },
  };
  return scryerArrQueueAdapter.toItems(data, "i1");
};

describe("scryerArrQueueAdapter", () => {
  it("merges both queue roots and dedupes by id", () => {
    expect(items([row("a"), row("b")], [row("b"), row("c")]).map((i) => i.id)).toEqual([
      "a",
      "b",
      "c",
    ]);
  });

  it("titles a row by its media, falling back to the release name", () => {
    expect(items([row("a")])[0]).toMatchObject({
      title: "The Paper Lighthouse",
      releaseTitle: "The.Paper.Lighthouse.2025.1080p",
      posterUrl: "http://i1/images/p/w250",
    });
    expect(items([row("a", { title: null })])[0]).toMatchObject({
      title: "The.Paper.Lighthouse.2025.1080p",
      posterUrl: null,
    });
  });

  it("puts problems first and finished seeding last", () => {
    const active = [row("seed", { displayState: "IMPORTED_SEEDING" }), row("run")];
    const importing = [row("blocked", { displayState: "IMPORT_BLOCKED" })];
    expect(items(active, importing).map((i) => i.id)).toEqual(["blocked", "run", "seed"]);
  });

  it("maps progress, the detail link and the client reference", () => {
    const [item] = items([row("a")]);
    expect(item).toMatchObject({
      progress: 0.4,
      statusLabel: "Downloading",
      detailPath: "/scryer-title/t1?instanceId=i1",
      severity: null,
      client: { clientId: "c1", clientType: "qbittorrent", downloadClientItemId: "item-a" },
    });
    expect(items([row("a", { titleId: null })])[0].detailPath).toBeNull();
  });

  it.each([
    ["IMPORT_FAILED", "error"],
    ["REMOVE_FAILED", "error"],
    ["IMPORT_BLOCKED", "warning"],
    ["WARNING", "warning"],
    ["IMPORT_PENDING", null],
    ["REMOVING", null],
  ])("grades %s as %s", (displayState, severity) => {
    expect(items([row("a", { displayState })])[0].severity).toBe(severity);
  });

  it("flags rows that need attention and dedupes their messages", () => {
    const [item] = items([
      row("a", {
        attentionRequired: true,
        attentionReason: "No match",
        trackedStatusMessages: ["No match", "Check the files"],
      }),
    ]);
    expect(item.severity).toBe("warning");
    expect(item.messages).toEqual(["No match", "Check the files"]);
  });

  it("offers pause and resume only where they mean something", () => {
    const flags = (displayState: string) => {
      const { canPause, canResume } = items([row("a", { displayState })])[0].client!;
      return [canPause, canResume];
    };
    expect(flags("DOWNLOADING")).toEqual([true, false]);
    expect(flags("PAUSED")).toEqual([false, true]);
    // The server still reports supportsPause on import rows.
    expect(flags("IMPORT_BLOCKED")).toEqual([false, false]);
    expect(items([row("a", { supportsPause: false })])[0].client!.canPause).toBe(false);
  });

  it("removes through the download client, asynchronously and keeping files", async () => {
    const [item] = items([row("a")]);
    await scryerArrQueueAdapter.removeFromQueue("i1", item, {
      blocklist: false,
      skipRedownload: false,
    });
    expect(removeScryerDownload).toHaveBeenCalledWith(item.client, "i1");
    expect(scryerArrQueueAdapter.asyncRemoval).toBe(true);
    expect(scryerArrQueueAdapter.supportsBlocklist).toBe(false);
    expect(scryerArrQueueAdapter.removeDescription).toMatch(/stay on disk/);
  });
});
