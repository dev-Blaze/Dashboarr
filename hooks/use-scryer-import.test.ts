import { act, createContext, createElement, Fragment, useContext, type ReactNode } from "react";
import { QueryClient, QueryClientProvider, useQuery } from "@tanstack/react-query";
import {
  useGrabScryerRelease,
  useScryerAutoSearch,
  useScryerImportRefresh,
  useScryerLibrary,
  useScryerMonitor,
  useScryerTitle,
} from "./use-scryer";

// A devDependency, no type declarations.
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { create } = require("react-test-renderer");

const mockApi = { queue: jest.fn(), title: jest.fn(), titles: jest.fn() };
jest.mock("@/services/scryer-api", () => ({
  getScryerQueue: () => mockApi.queue(),
  getScryerTitle: () => mockApi.title(),
  getScryerTitles: () => mockApi.titles(),
  grabScryerRelease: async () => {},
  searchScryer: async () => 1,
  setScryerMonitored: async () => {},
}));
jest.mock("@/hooks/use-instance-target", () => ({
  useInstanceTarget: () => ({ instanceId: "i1", enabled: true }),
}));
jest.mock("@/components/ui/toast", () => ({ toast: jest.fn(), toastError: jest.fn() }));
const Focus = createContext(true);
const mockUseIsFocused = () => useContext(Focus);
jest.mock("expo-router", () => ({ useIsFocused: () => mockUseIsFocused() }));

const LIBRARY = ["scryer", "i1", "titles"];
const QUEUE = ["scryer", "i1", "queue"];

let client: QueryClient;
let grab: ReturnType<typeof useGrabScryerRelease>;
let search: ReturnType<typeof useScryerAutoSearch>;
let monitor: ReturnType<typeof useScryerMonitor>;

function TitleScreen() {
  useScryerTitle("t1");
  useScryerImportRefresh([["scryer", "i1", "title", "t1"]], "t1");
  grab = useGrabScryerRelease("t1");
  search = useScryerAutoSearch();
  monitor = useScryerMonitor();
  return null;
}
function Tab() {
  useScryerLibrary("MOVIE");
  useScryerImportRefresh([LIBRARY]);
  // The queue banner, which polls on every segment of the tab.
  useQuery({
    queryKey: QUEUE,
    queryFn: mockApi.queue,
    enabled: useContext(Focus),
    refetchInterval: 30_000,
  });
  return null;
}

/** The queue the server reports from now on. */
const queue = (...states: string[]) =>
  mockApi.queue.mockResolvedValue({
    downloadQueuePage: { items: states.map((displayState) => ({ id: "d1", titleId: "t1", displayState })) },
    downloadImport: { items: [] },
  });
const screen = (focused: boolean, child: ReactNode) =>
  createElement(Focus.Provider, { value: focused }, child);
const pass = (seconds: number) => act(() => jest.advanceTimersByTimeAsync(seconds * 1000));

let root: { update: (tree: ReactNode) => void; unmount: () => void } | undefined;
async function show(title: boolean | null, tab: boolean | null) {
  const tree = createElement(
    QueryClientProvider,
    { client },
    createElement(
      Fragment,
      null,
      title === null ? null : screen(title, createElement(TitleScreen)),
      tab === null ? null : screen(tab, createElement(Tab)),
    ),
  );
  act(() => {
    if (root) root.update(tree);
    else root = create(tree);
  });
  await pass(0);
}

beforeEach(() => {
  jest.useFakeTimers();
  client = new QueryClient({ defaultOptions: { queries: { staleTime: 5000, retry: false } } });
  queue();
  mockApi.title.mockResolvedValue({ id: "t1" });
  mockApi.titles.mockResolvedValue({ items: [{ id: "t1", createdAt: "" }], hasMore: false });
  jest.clearAllMocks();
});
afterEach(() => {
  act(() => root?.unmount());
  root = undefined;
  client.clear();
  jest.useRealTimers();
});

it.each([
  ["a grab", () => grab.mutate({ guid: "g", scope: { title: true } } as never)],
  ["an automatic search", () => search.mutate({ titleId: "t1" })],
])("after %s, polls the queue until the import is over, then reloads the title", async (_, start) => {
  await show(true, null);
  await pass(600);
  expect(mockApi.queue).toHaveBeenCalledTimes(1);

  await act(async () => start());
  queue("DOWNLOADING");
  await pass(15);
  const beforeImport = mockApi.title.mock.calls.length;
  await pass(300);
  expect(mockApi.title).toHaveBeenCalledTimes(beforeImport);

  // A torrent stays in the queue to seed after its import.
  queue("IMPORTED_SEEDING");
  await pass(30);
  expect(mockApi.title).toHaveBeenCalledTimes(beforeImport + 1);
  const polls = mockApi.queue.mock.calls.length;
  await pass(600);
  expect(mockApi.queue).toHaveBeenCalledTimes(polls);
});

it("asks nothing once the title screen is hidden, even mid-download", async () => {
  queue("DOWNLOADING");
  await show(true, null);
  await show(false, null);
  jest.clearAllMocks();
  await pass(600);
  expect(mockApi.queue).not.toHaveBeenCalled();
  expect(mockApi.title).not.toHaveBeenCalled();
});

it("reloads the library on screen when a download leaves the queue", async () => {
  queue("DOWNLOADING");
  await show(null, true);
  expect(mockApi.titles).toHaveBeenCalledTimes(1);
  queue();
  await pass(31);
  expect(mockApi.titles).toHaveBeenCalledTimes(2);
});

it("reloads a hidden library when it is shown again, also after a row was patched", async () => {
  await show(null, true);
  await show(true, false);
  // Imported before the queue ever showed it.
  await act(async () => grab.mutate({ guid: "g", scope: { title: true } } as never));
  await pass(15);
  await act(async () => monitor.mutate({ facet: "MOVIE", titleId: "t1", monitored: false }));
  expect(client.getQueryData<any>([...LIBRARY, "MOVIE"]).items[0].monitored).toBe(false);
  expect(mockApi.titles).toHaveBeenCalledTimes(1);

  await show(null, true);
  expect(mockApi.titles).toHaveBeenCalledTimes(2);
});
