import { deleteKey, getJSON, getString, setJSON } from "@/store/storage";
import type { InstanceBindingValue } from "@/components/dashboard/widget-settings/instance-picker-row";

export const WIDGET_SOURCE_KINDS = ["sonarr", "radarr", "scryer"] as const;
export type WidgetSource = (typeof WIDGET_SOURCE_KINDS)[number];
export type WidgetSources = Record<WidgetSource, InstanceBindingValue>;

const SOURCES_KEY = "widget.calendar.sources";
const listeners = new Set<() => void>();

export function getWidgetSources(): WidgetSources {
  const stored = getJSON<Partial<WidgetSources>>(SOURCES_KEY);
  return {
    sonarr: stored?.sonarr ?? "all",
    radarr: stored?.radarr ?? "all",
    scryer: stored?.scryer ?? "all",
  };
}

export function setWidgetSource(kind: WidgetSource, selection: InstanceBindingValue): WidgetSources {
  const next = { ...getWidgetSources(), [kind]: selection };
  setJSON(SOURCES_KEY, next);
  for (const listener of listeners) listener();
  return next;
}

export function subscribeToWidgetSources(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function discardLegacyWidgetAgenda(): void {
  const key = "widget.calendar.lastAgenda";
  if (getString(key) !== undefined) deleteKey(key);
}

export function reconcileWidgetSources(
  instances: Record<WidgetSource, readonly { id: string }[]>,
): void {
  const previous = getWidgetSources();
  const next = { ...previous };
  let changed = false;
  for (const kind of WIDGET_SOURCE_KINDS) {
    const selection = previous[kind];
    if (selection === "all") continue;
    const knownIds = new Set(instances[kind].map(({ id }) => id));
    const remaining = selection.filter((id) => knownIds.has(id));
    // Keep an empty explicit selection until the user picks new sources.
    if (remaining.length !== selection.length) {
      next[kind] = remaining;
      changed = true;
    }
  }
  if (!changed) return;
  setJSON(SOURCES_KEY, next);
  for (const listener of listeners) listener();
}
