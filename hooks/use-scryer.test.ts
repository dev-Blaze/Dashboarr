jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useMutation: jest.fn((options) => options),
  useQuery: jest.fn((options) => options),
  useQueryClient: () => mockClient,
}));
jest.mock("@/services/scryer-api", () => ({}));
jest.mock("@/lib/arr-queue-adapters/scryer", () => ({ scryerArrQueueAdapter: { queueQueryKey: () => [] } }));
jest.mock("@/hooks/use-instance-target", () => ({
  useInstanceTarget: () => ({ instanceId: "i1", enabled: true }),
}));
jest.mock("@/components/ui/toast", () => ({ toast: jest.fn() }));
jest.mock("expo-router", () => ({ useIsFocused: () => mockFocused }));

import { QueryClient, QueryObserver, useQuery } from "@tanstack/react-query";
import {
  useScryerChildMonitor,
  useScryerEpisodes,
  useScryerFacets,
  useScryerHistory,
  useScryerLibrary,
  useScryerQueue,
  useScryerTitle,
} from "./use-scryer";

let mockClient: QueryClient;
let mockFocused = true;

beforeEach(() => {
  mockFocused = true;
  mockClient = new QueryClient({ defaultOptions: { queries: { gcTime: Infinity } } });
});
afterEach(() => mockClient.clear());

const options = (hook: unknown) => hook as any;

it("asks nothing while its screen is hidden", () => {
  // useScryerQueue returns only the result, so read its options off the mock.
  const queue = () => {
    useScryerQueue();
    return jest.mocked(useQuery).mock.calls.at(-1)![0].enabled;
  };
  expect(queue()).toBe(true);
  mockFocused = false;
  expect(queue()).toBe(false);
  const hooks = [
    useScryerFacets(),
    useScryerLibrary("MOVIE"),
    useScryerTitle("t1"),
    useScryerEpisodes("s1"),
    useScryerHistory(),
  ];
  expect(hooks.map((hook) => options(hook).enabled)).toEqual(hooks.map(() => false));
});

it("copies the open title's progress into its library row", async () => {
  const listKey = ["scryer", "i1", "titles", "SERIES"];
  mockClient.setQueryData(listKey, {
    items: [{ id: "t1", episodesOnDisk: 8, episodesExpected: 16 }],
    hasMore: false,
  });
  const stop = new QueryObserver(mockClient, {
    queryKey: ["scryer", "i1", "title", "t1"],
    queryFn: async () => ({ id: "t1", facet: "SERIES", episodesOnDisk: 8, episodesExpected: 8 }),
    staleTime: Infinity,
  }).subscribe(() => {});

  const refreshed = options(useScryerChildMonitor("t1", "s1")).onSuccess();
  // Leaving the screen mid-refetch must not lose the update.
  stop();
  await refreshed;

  expect(mockClient.getQueryData<any>(listKey).items[0]).toMatchObject({ episodesExpected: 8 });
});
