import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { recordWebhook } from "../../db/repos/events.js";
import { dispatchPush } from "../../push/dispatcher.js";
import { formatEpisodeSpan, formatGrabBody } from "../../push/grab-format.js";
import {
  checkWebhookSecret,
  resolveWebhookInstance,
  webhookTitlePrefix,
} from "./shared.js";

/**
 * Body of Scryer's "Webhook" notification plugin; empty fields are omitted and
 * season/episode numbers are strings. We act on `grab`, `import_complete`,
 * `media_request_submitted` and `test`. Scryer's `download` means the download
 * *failed*, and `upgrade` is sent next to `import_complete`, so both are ignored.
 */
interface ScryerWebhookPayload {
  event_type?: string;
  event_id?: string;
  title?: { id?: string; name?: string; facet?: string; year?: number };
  episodes?: { season_number?: string; episode_number?: string; title?: string }[];
  release?: { quality?: string; indexer?: string };
  download?: { size_bytes?: number };
}

type WebhookReq = FastifyRequest<{
  Params: { secret?: string };
  Querystring: { instance?: string };
}>;

export async function scryerWebhook(app: FastifyInstance): Promise<void> {
  const handler = async (request: WebhookReq, reply: FastifyReply) => {
    if (!(await checkWebhookSecret(request, reply))) return;

    const payload = (request.body ?? {}) as ScryerWebhookPayload;
    recordWebhook("scryer", payload);

    const inst = resolveWebhookInstance(request, "scryer");
    const prefix = webhookTitlePrefix(inst, "scryer");

    if (payload.event_type === "test") {
      await dispatchPush({
        category: "radarrDownloaded",
        title: `${prefix}Scryer webhook connected`,
        body: "Test notification received successfully",
        bypassCategory: true,
      });
      return { ok: true, test: true };
    }

    const title = payload.title;
    if (!title?.name) return { ok: true };

    const movie = title.facet === "movie";
    const span = formatEpisodeSpan(
      (payload.episodes ?? []).map((e) => ({
        seasonNumber: e.season_number ? Number(e.season_number) : undefined,
        episodeNumber: e.episode_number ? Number(e.episode_number) : undefined,
        title: e.title,
      })),
    );
    const year = movie && title.year ? ` (${title.year})` : "";
    const subject = `${title.name}${year}${span ? ` ${span}` : ""}`;
    const data = { type: "scryer", titleId: title.id, instanceId: inst?.id };
    const dedupeKey = payload.event_id ? `scryer:${payload.event_id}` : undefined;

    // Scryer shares the Radarr (movies) and Sonarr (series, anime) switches.
    if (payload.event_type === "grab") {
      await dispatchPush({
        category: movie ? "radarrGrabbed" : "sonarrGrabbed",
        title: `${prefix}${movie ? "Movie" : "Episode"} grabbed`,
        body: formatGrabBody({
          subject,
          quality: payload.release?.quality,
          sizeBytes: payload.download?.size_bytes,
          indexer: payload.release?.indexer,
        }),
        data,
        dedupeKey,
      });
    }

    if (payload.event_type === "import_complete") {
      await dispatchPush({
        category: movie ? "radarrDownloaded" : "sonarrDownloaded",
        title: `${prefix}${movie ? "Movie" : "Episode"} downloaded`,
        body: subject,
        data,
        dedupeKey,
      });
    }

    // Also sent for requests a rule approves a moment later, so it says
    // "New request", not "Approval needed".
    if (payload.event_type === "media_request_submitted") {
      await dispatchPush({
        category: "overseerrNewRequest",
        title: `${prefix}New request`,
        body: subject,
        // No title exists yet: the tap opens the Scryer tab.
        data: { type: "scryer", request: true, instanceId: inst?.id },
        dedupeKey,
      });
    }

    return { ok: true };
  };

  app.post<{ Params: { secret?: string }; Querystring: { instance?: string } }>(
    "/webhooks/scryer",
    handler,
  );
  // The plugin can't send headers, so this is the form Scryer users configure.
  app.post<{ Params: { secret?: string }; Querystring: { instance?: string } }>(
    "/webhooks/scryer/:secret",
    handler,
  );
}
