import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";

// Same setup as arr-grab.test.ts: env before imports. No device is paired; the
// Apprise sink below is how the test reads the push text.
process.env.DATA_DIR = mkdtempSync(join(tmpdir(), "dashboarr-scryer-"));
process.env.NODE_ENV = "test";
process.env.LOG_LEVEL = "fatal";

const { default: Fastify } = await import("fastify");
const { scryerWebhook } = await import("./scryer.js");
const { getWebhookSecret } = await import("../../db/repos/settings.js");
const { saveNotificationSettings } = await import("../../db/repos/config.js");
const { DEFAULT_NOTIFICATION_SETTINGS } = await import("../../types.js");

const pushes: string[] = [];
let received = () => {};

// Bodies as Scryer 0.24.0 with Webhook plugin 1.2.3 delivered them, trimmed,
// with made-up names.
const app_ = { name: "Scryer", version: "0.24.0" };
const title = (facet: string, name: string, year: number) => ({
  id: "0b8f4a52-9d1e-4c7a-8e21-6f3b5d9a1c04",
  name,
  facet,
  year,
  path: "/data/movies/private",
});
const testBody = {
  schema_version: 1,
  event_type: "test",
  is_test: true,
  summary_title: "Scryer Test Notification",
  app: app_,
};
const movieGrab = {
  schema_version: 1,
  event_type: "grab",
  event_id: "grab-movie",
  app: app_,
  title: title("movie", "The Paper Lantern", 1924),
  release: { quality: "1080p", protocol: "torrent", indexer: "Indexer A" },
  download: { download_id: "abc", client_name: "qBit", size_bytes: 4_500_000_000 },
};
// Season packs arrive as one event, episodes unordered, numbers as strings.
const packGrab = {
  schema_version: 1,
  event_type: "grab",
  event_id: "grab-pack",
  app: app_,
  title: title("series", "Harbor Lights", 1982),
  episodes: [2, 1, 3].map((n) => ({ season_number: "2", episode_number: String(n), title: `Part ${n}` })),
  release: { quality: "1080p", indexer: "Indexer A" },
  download: { size_bytes: 17_337_525 },
};
const episodeImport = {
  schema_version: 1,
  event_type: "import_complete",
  event_id: "import-episode",
  app: app_,
  title: title("anime", "Sky Courier", 1998),
  episodes: [{ season_number: "1", episode_number: "5", title: "Homeward" }],
  release: { quality: "1080p" },
  download: { client_name: "qbittorrent" },
  import: { imported_count: 1, status: "completed", upgrade: false },
};
const movieImport = {
  ...episodeImport,
  event_id: "import-movie",
  title: title("movie", "The Paper Lantern", 1924),
  episodes: undefined,
};

const request = {
  schema_version: 1,
  event_type: "media_request_submitted",
  event_id: "request-1",
  app: app_,
  // No title id: nothing has been added yet.
  title: { facet: "movie", name: "The Glass Orchard", year: 1921 },
  media_request: { request_id: "r1", status: "pending", facet: "movie" },
};

const sink = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", () => {
    const push = JSON.parse(body) as { title: string; body: string };
    pushes.push(`${push.title}: ${push.body}`);
    res.end();
    received();
  });
});

const app = Fastify({ logger: false });
await scryerWebhook(app);
await new Promise<void>((resolve) => sink.listen(0, "127.0.0.1", resolve));
const apprise = {
  enabled: true,
  url: `http://127.0.0.1:${(sink.address() as { port: number }).port}/notify`,
};
const allOn = { ...DEFAULT_NOTIFICATION_SETTINGS, radarrGrabbed: true, sonarrGrabbed: true, apprise };

/** Delivers the body and returns the push it caused, or null for none. */
async function post(payload: object, secret = getWebhookSecret()) {
  const before = pushes.length;
  // Apprise is fire-and-forget, so wait for it; silence after 100ms = no push.
  const delivered = new Promise<void>((resolve) => {
    received = resolve;
  });
  const res = await app.inject({ method: "POST", url: `/webhooks/scryer/${secret}`, payload });
  await Promise.race([delivered, new Promise((r) => setTimeout(r, 100))]);
  return { status: res.statusCode, push: pushes.length > before ? pushes.at(-1)! : null };
}

test.after(async () => {
  await app.close();
  sink.close();
});

test("a wrong secret is rejected", async () => {
  saveNotificationSettings(allOn);
  assert.deepEqual(await post(movieGrab, "nope"), { status: 401, push: null });
});

test("test events push even with the category off", async () => {
  saveNotificationSettings({ ...allOn, radarrDownloaded: false });
  assert.equal((await post(testBody)).push, "Scryer webhook connected: Test notification received successfully");
});

test("a switched-off category stays quiet: movies follow Radarr, series and anime Sonarr", async () => {
  saveNotificationSettings({ ...allOn, radarrGrabbed: false, sonarrDownloaded: false });
  assert.equal((await post(movieGrab)).push, null);
  assert.equal((await post(episodeImport)).push, null);
});

test("grab and import_complete push once each, per event_id", async () => {
  saveNotificationSettings(allOn);
  assert.equal(
    (await post(movieGrab)).push,
    "Movie grabbed: The Paper Lantern (1924) · 1080p · 4.2 GB · Indexer A",
  );
  assert.equal(
    (await post(packGrab)).push,
    "Episode grabbed: Harbor Lights S02E01-E03 · 1080p · 16.5 MB · Indexer A",
  );
  assert.equal((await post(episodeImport)).push, "Episode downloaded: Sky Courier S01E05 - Homeward");
  assert.equal((await post(movieImport)).push, "Movie downloaded: The Paper Lantern (1924)");
  assert.equal((await post(movieImport)).push, null);
});

test("a submitted request pushes New request, under Seerr's switch", async () => {
  saveNotificationSettings({ ...allOn, overseerrNewRequest: false });
  assert.equal((await post(request)).push, null);
  saveNotificationSettings(allOn);
  assert.equal((await post(request)).push, "New request: The Glass Orchard (1921)");
});

test("failed downloads, upgrades and unknown events are ignored", async () => {
  saveNotificationSettings(allOn);
  for (const event_type of ["download", "upgrade", "rename", "something_new"]) {
    assert.deepEqual(await post({ ...movieImport, event_id: event_type, event_type }), {
      status: 200,
      push: null,
    });
  }
});
