import { act, createElement, type ComponentType } from "react";
import { CalendarSettings } from "./calendar-settings";
import ReleasingSoonSettingsScreen from "@/app/(tabs)/(settings)/settings/releasing-soon";

// A devDependency, no type declarations.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require("react-test-renderer");

let mockScryer = false;
jest.mock("@/store/config-store", () => ({
  useConfigStore: (select: (s: unknown) => unknown) =>
    select({
      demoMode: false,
      services: {
        sonarr: { enabled: true },
        radarr: { enabled: true },
        scryer: { enabled: mockScryer },
      },
    }),
}));
jest.mock("@/hooks/use-instance-target", () => ({
  useEnabledInstances: (kind: string) => (kind !== "scryer" || mockScryer ? [{ id: kind }] : []),
}));
jest.mock("@/hooks/use-widget-settings", () => ({
  useWidgetSettings: (_: string, defaults: unknown) => ({ settings: defaults, update: jest.fn() }),
}));
jest.mock("@/widgets/widget-sources", () => ({
  getWidgetSources: () => ({ sonarr: "all", radarr: "all", scryer: "all" }),
  subscribeToWidgetSources: () => () => {},
}));
jest.mock("@/components/dashboard/widget-settings/instance-picker-row", () => ({
  InstancePickerRow: () => null,
  INSTANCE_BINDING_ALL: "all",
}));
jest.mock("@/components/dashboard/widget-settings/widget-settings-blocks", () => ({
  ChipGroup: () => null,
  HideWhenEmptyToggle: () => null,
  SettingsSection: ({ children }: any) => children,
  ToggleCard: ({ children }: any) => children,
}));
jest.mock("@/components/ui/toggle", () => ({ Toggle: () => null }));
jest.mock("@/components/common/back-header", () => ({ BackHeader: () => null }));
jest.mock("@/components/common/screen-wrapper", () => ({
  ScreenWrapper: ({ children }: any) => children,
}));
jest.mock("@/components/settings/settings-group", () => ({
  SettingsGroup: ({ children }: any) => children,
}));

it.each([
  ["calendar widget", CalendarSettings],
  ["Releasing Soon", ReleasingSoonSettingsScreen],
])("shows Scryer in %s settings only with an enabled Scryer", (_, Screen) => {
  const count = () => {
    let root: any;
    act(() => {
      root = create(createElement(Screen as ComponentType<any>, { slotId: "s" }));
    });
    const found = root.root.findAll(
      (n: any) => n.props.serviceId === "scryer" || n.props.label?.startsWith("Scryer"),
    ).length;
    act(() => root.unmount());
    return found;
  };

  mockScryer = false;
  expect(count()).toBe(0);
  mockScryer = true;
  expect(count()).toBeGreaterThan(0);
});
