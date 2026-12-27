import { useConfigStore } from "@/store/config-store";
import { detectVpnActive } from "@/lib/vpn";
import { getJSON, setJSON } from "@/store/storage";
import { getDateOffset } from "@/lib/utils";
import { getCalendar as getSonarrCalendar } from "@/services/sonarr-api";
import { getCalendar as getRadarrCalendar } from "@/services/radarr-api";
import { getScryerCalendar } from "@/services/scryer-api";
import { toScryerCalendar } from "@/lib/scryer-calendar";
import { buildAgenda, type AgendaItem, type InstanceCalendar } from "@/lib/calendar-agenda";
import {
  DAYS_AHEAD,
  INCLUDE_UNMONITORED,
  LAST_AGENDA_KEY,
  MAX_ITEMS,
  RADARR_RELEASE_TYPE,
} from "@/widgets/widget-config";
import { getWidgetSources, WIDGET_SOURCE_KINDS, type WidgetSource } from "@/widgets/widget-sources";

export type WidgetState =
  | "ok"
  | "empty"
  | "not_configured"
  | "unavailable"
  | "error";

export interface WidgetViewModel {
  state: WidgetState;
  items: AgendaItem[];
  // Set on ok/empty when some enabled instance didn't contribute: its request
  // failed, or it has no URL on this network. The items are what the others
  // returned, so an empty list doesn't mean nothing is releasing.
  partial?: boolean;
}

interface CachedAgenda {
  sourceKey: string;
  items: AgendaItem[];
}

function readLastAgenda(sourceKey: string | undefined): AgendaItem[] {
  const cached = getJSON<CachedAgenda>(LAST_AGENDA_KEY);
  return cached && cached.sourceKey === sourceKey ? cached.items : [];
}

function resolveSources() {
  const store = useConfigStore.getState();
  const selected = getWidgetSources();
  const sources = WIDGET_SOURCE_KINDS.flatMap((kind) =>
    store
      .getEnabledInstances(kind)
      .filter(({ id }) => store.demoMode || selected[kind] === "all" || selected[kind].includes(id))
      .map(({ id }) => ({ kind, id })),
  );
  const ids = sources.map(({ kind, id }) => `${kind}:${id}`).sort();
  return { sources, sourceKey: JSON.stringify([store.demoMode === true, ids]) };
}

/**
 * Build the widget's view-model. Runs in BOTH the headless widget task (app
 * killed → fresh JS context) and the in-app foreground refresh, so it must
 * bootstrap the store itself and never throw.
 *
 * Security invariant: it reuses the exact same service layer + getActiveUrl the
 * app uses, so the local-only-when-home / remote-otherwise / never-leak-the-key
 * rules hold for free. In a fresh headless context `networkAwayFromHome`
 * defaults to `true` (safe → remote-only); the only way it serves a local URL
 * headless is the user's explicit VPN-as-home opt-in (below) or an auto-switch
 * that's turned off (in which case getActiveUrl returns local by the user's own
 * choice, exactly as the app does). We deliberately do NOT run background SSID
 * detection — Android restricts it and it would weaken the guard.
 */
export async function fetchAgenda(): Promise<WidgetViewModel> {
  let sourceKey: string | undefined;
  try {
    if (!useConfigStore.getState().hydrated) {
      await useConfigStore.getState().hydrate();
    }

    const store = useConfigStore.getState();

    // VPN-as-home: the only safe way to permit a local URL headless. The tunnel
    // routes the private range to the user's own LAN, so there's no foreign-LAN
    // exposure — but only when they opted in and a tunnel is actually up.
    const vpn = detectVpnActive();
    store.setIsVpnActive(vpn);
    if (store.autoSwitchNetwork && store.treatVpnAsHome && vpn) {
      store.setNetworkAwayFromHome(false);
    }

    const { sources, sourceKey: key } = resolveSources();
    sourceKey = key;

    if (sources.length === 0) return { state: "not_configured", items: [] };

    // Only query instances that resolve to a non-empty URL in the current
    // network posture. When every instance resolves to "" (e.g. a LAN-only
    // setup while away, with no remote URL) the honest result is "unavailable"
    // — not an error and not a leak.
    const reachable = sources.filter(({ kind, id }) => store.getActiveUrl(kind, id));
    if (reachable.length === 0) return { state: "unavailable", items: [] };

    const start = getDateOffset(-1);
    const end = getDateOffset(DAYS_AHEAD + 1);
    const opts = { unmonitored: INCLUDE_UNMONITORED };

    // What the instances of one kind answered; a failed one is left out.
    const load = async <T>(
      kind: WidgetSource,
      request: (id: string) => Promise<T[]>,
    ): Promise<InstanceCalendar<T>[]> => {
      const settled = await Promise.allSettled(
        reachable
          .filter((s) => s.kind === kind)
          .map(async ({ id }) => ({ instanceId: id, entries: await request(id) })),
      );
      return settled.flatMap((r) => (r.status === "fulfilled" ? [r.value] : []));
    };
    const [sonarr, radarr, scryer] = await Promise.all([
      load("sonarr", (id) => getSonarrCalendar(start, end, opts, id)),
      load("radarr", (id) => getRadarrCalendar(start, end, opts, id)),
      load("scryer", async (id) =>
        toScryerCalendar(await getScryerCalendar(start, end, id), id, INCLUDE_UNMONITORED),
      ),
    ]);
    const answered = sonarr.length + radarr.length + scryer.length;

    // A selection or an enabled integration can change while the requests run.
    // Publish the new selection's agenda instead of reviving old rows.
    if (resolveSources().sourceKey !== sourceKey) return fetchAgenda();

    // Every reachable instance failed → keep the last-known agenda rather than
    // blanking the widget on a transient blip.
    if (answered === 0) return { state: "error", items: readLastAgenda(sourceKey) };

    const items = buildAgenda({
      sonarr,
      radarr,
      scryer,
      daysAhead: DAYS_AHEAD,
      radarrReleaseType: RADARR_RELEASE_TYPE,
      maxItems: MAX_ITEMS,
    });

    if (!store.demoMode) setJSON(LAST_AGENDA_KEY, { sourceKey, items });
    return { state: items.length ? "ok" : "empty", items, partial: answered < sources.length };
  } catch {
    return { state: "error", items: readLastAgenda(sourceKey) };
  }
}
