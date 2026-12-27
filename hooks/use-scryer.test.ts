jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useQuery: jest.fn((options) => options),
}));
jest.mock("@/services/scryer-api", () => ({}));
jest.mock("@/hooks/use-instance-target", () => ({
  useInstanceTarget: () => ({ instanceId: "i1", enabled: true }),
}));
jest.mock("@/components/ui/toast", () => ({ toast: jest.fn() }));
jest.mock("expo-router", () => ({ useIsFocused: () => mockFocused }));

import { useScryerFacets, useScryerLibrary } from "./use-scryer";

let mockFocused = true;

const options = (hook: unknown) => hook as any;

it("asks nothing while its screen is hidden", () => {
  const enabled = () =>
    [useScryerFacets(), useScryerLibrary("MOVIE")].map((hook) => options(hook).enabled);
  expect(enabled()).toEqual([true, true]);
  mockFocused = false;
  expect(enabled()).toEqual([false, false]);
});
