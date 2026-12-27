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
jest.mock("@/lib/post-grab-refresh", () => ({}));
jest.mock("expo-router", () => ({ useIsFocused: () => mockFocused }));

import { QueryClient, QueryObserver, useQuery } from "@tanstack/react-query";
import {
  useScryerAddTitle,
  useScryerChildMonitor,
  useScryerDelete,
  useScryerEpisodes,
  useScryerFacets,
  useScryerFind,
  useScryerHistory,
  useScryerLibrary,
  useScryerLookup,
  useScryerMonitor,
  useScryerQueue,
  useScryerReleases,
  useScryerRequestAction,
  useScryerRequests,
  useScryerSubtitles,
  useScryerTitle,
  useScryerWanted,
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
    useScryerSubtitles("t1", undefined, true),
    useScryerHistory(),
    useScryerLookup("dune", "MOVIE"),
    useScryerFind("dune"),
    useScryerReleases({ titleId: "t1" }),
    useScryerWanted("MISSING"),
    useScryerRequests(),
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

it("marks only the added title, not a namesake", () => {
  const lookupKey = ["scryer", "i1", "lookup", "MOVIE", "dune"];
  const found = { name: "Dune", year: 2021, tvdbId: "", tmdbId: null, presentInLibraryIds: [] };
  mockClient.setQueryData(lookupKey, [
    { ...found, smgId: 1 },
    { ...found, smgId: 2 },
  ]);

  const input = { name: "Dune", year: 2021, facet: "MOVIE", libraryId: "lib", smgId: 1 };
  options(useScryerAddTitle()).onSuccess(false, input);

  expect(mockClient.getQueryData<any>(lookupKey).map((r: any) => r.presentInLibraryIds)).toEqual([
    ["lib"],
    [],
  ]);
});

it("keeps lookup rows only for the same instance and facet", () => {
  const { placeholderData } = options(useScryerLookup("dune", "MOVIE"));
  const from = (id: string, facet: string) => ({ queryKey: ["scryer", id, "lookup", facet, "dun"] });
  expect(placeholderData("rows", from("i1", "MOVIE"))).toBe("rows");
  expect(placeholderData("rows", from("i2", "MOVIE"))).toBeUndefined();
  expect(placeholderData("rows", from("i1", "SERIES"))).toBeUndefined();
});

it("never searches with a blank or one-letter query", () => {
  const enabled = (query: string) => options(useScryerFind(query)).enabled;
  expect([enabled(""), enabled("   "), enabled(" a "), enabled("du")]).toEqual([
    false,
    false,
    false,
    true,
  ]);
});

it("reloads Wanted and the calendar after a title action", async () => {
  const invalidate = jest.spyOn(mockClient, "invalidateQueries");
  const vars = { facet: "MOVIE", titleId: "t1", monitored: false };
  const lists = ["wanted", "calendar"].map((list) => ({ queryKey: ["scryer", "i1", list] }));

  for (const run of [
    () => options(useScryerMonitor()).onSuccess(undefined, vars),
    () => options(useScryerChildMonitor("t1", "s1")).onSuccess(),
    () => options(useScryerDelete()).onSuccess(undefined, vars),
  ]) {
    invalidate.mockClear();
    await run();
    expect(invalidate.mock.calls.map(([f]) => f)).toEqual(expect.arrayContaining(lists));
  }
});

it("drops the acted request and reloads what the approval changed", () => {
  const listKey = ["scryer", "i1", "requests"];
  mockClient.setQueryData(listKey, [{ id: "r1" }, { id: "r2" }]);
  const invalidate = jest.spyOn(mockClient, "invalidateQueries");
  const action = options(useScryerRequestAction());

  action.onSuccess(null, { request: { id: "r1", facet: "MOVIE", title: "x" }, approve: true });
  action.onSettled();

  expect(mockClient.getQueryData(listKey)).toEqual([{ id: "r2" }]);
  expect(invalidate.mock.calls.map(([f]) => f!.queryKey)).toEqual([
    ["scryer", "i1", "titles", "MOVIE"],
    ["scryer", "i1", "find"],
    ["scryer", "i1", "wanted"],
    ["scryer", "i1", "calendar"],
    listKey,
  ]);
});
