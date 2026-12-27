jest.mock("@/services/radarr-api", () => ({ removeFromQueue: jest.fn() }));
jest.mock("@/services/sonarr-api", () => ({ removeFromQueue: jest.fn() }));
jest.mock("@/services/lidarr-api", () => ({ removeFromQueue: jest.fn() }));
jest.mock("@/services/bindery-api", () => ({ removeFromQueue: jest.fn() }));
jest.mock("@/lib/arr-queue-query", () => ({}));

import type { ArrQueueItem } from "@/lib/arr-queue-adapter";
import { binderyArrQueueAdapter } from "@/lib/arr-queue-adapters/bindery";
import { lidarrArrQueueAdapter } from "@/lib/arr-queue-adapters/lidarr";
import { radarrArrQueueAdapter } from "@/lib/arr-queue-adapters/radarr";
import { sonarrArrQueueAdapter } from "@/lib/arr-queue-adapters/sonarr";
import * as bindery from "@/services/bindery-api";
import * as lidarr from "@/services/lidarr-api";
import * as radarr from "@/services/radarr-api";
import * as sonarr from "@/services/sonarr-api";

const item = { id: 7 } as ArrQueueItem;
const opts = { blocklist: true, skipRedownload: false };

describe("removeFromQueue takes the item and sends its numeric id", () => {
  it.each([
    ["radarr", radarrArrQueueAdapter, radarr],
    ["sonarr", sonarrArrQueueAdapter, sonarr],
    ["lidarr", lidarrArrQueueAdapter, lidarr],
  ])("%s", async (_name, adapter, api) => {
    await adapter.removeFromQueue("i1", item, opts);
    expect(api.removeFromQueue).toHaveBeenCalledWith(7, opts, "i1");
  });

  it("bindery", async () => {
    await binderyArrQueueAdapter.removeFromQueue("i1", item, opts);
    expect(bindery.removeFromQueue).toHaveBeenCalledWith([7], { unmonitorBooks: true }, "i1");
  });
});
