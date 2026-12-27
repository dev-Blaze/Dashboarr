jest.mock("@tanstack/react-query", () => ({
  useMutation: jest.fn(),
  useQuery: jest.fn((options) => options),
  useQueries: jest.fn(() => []),
  useQueryClient: jest.fn(),
}));
jest.mock("expo-router", () => ({ useIsFocused: () => false }));
jest.mock("@/hooks/use-instance-target", () => ({
  useInstanceTarget: () => ({ instanceId: "i1", enabled: true }),
}));
jest.mock("@/hooks/use-workspace-instances", () => ({
  useWorkspaceScopedInstances: (kind: string) => [{ id: kind, name: kind }],
}));
jest.mock("@/services/arr-health", () => ({ ARR_HEALTH_SERVICE_IDS: [] }));

import { useQueries } from "@tanstack/react-query";
import { useArrHealthSections, useArrInstanceHealth } from "./use-arr-health";

// Shared with the other services: only Scryer stops on a hidden screen.
it("stops only Scryer's health poll on a hidden screen", () => {
  useArrHealthSections();
  const { queries } = jest.mocked(useQueries).mock.calls[0][0] as any;
  expect(queries.filter((q: any) => !q.enabled).map((q: any) => q.queryKey[0])).toEqual(["scryer"]);
  expect((useArrInstanceHealth("scryer") as any).enabled).toBe(false);
  expect((useArrInstanceHealth("sonarr") as any).enabled).toBe(true);
});
