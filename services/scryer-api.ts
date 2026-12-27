import { graphqlRequest } from "@/lib/graphql";

// Scryer is GraphQL-only (POST /graphql, Bearer key injected by the http
// client). It is pre-1.0 and one unknown field fails a whole document, so
// select only what is rendered.

export type ScryerFacet = "MOVIE" | "SERIES" | "ANIME";

export interface ScryerTitle {
  id: string;
  name: string;
  sortTitle: string | null;
  year: number | null;
  createdAt: string;
  monitored: boolean;
  contentStatus: string | null;
  posterUrl: string | null;
  sizeBytes: number | null;
  // Both null for movies.
  episodesOnDisk: number | null;
  episodesExpected: number | null;
}

export interface ScryerTitles {
  hasMore: boolean;
  items: ScryerTitle[];
}

// The server's maximum page. Its default is 300 and it truncates silently.
export const SCRYER_LIBRARY_LIMIT = 10000;

const FACETS_QUERY = `query ScryerFacets {
  instanceFeatures { viewableFacets }
}`;

// Never add movieAvailability here: the server resolves it per title.
const LIBRARY_QUERY = `query ScryerLibrary($facet: MediaFacetValue!, $limit: Int!) {
  titles(facet: $facet, limit: $limit) {
    hasMore
    items {
      id name sortTitle year createdAt monitored contentStatus posterUrl
      sizeBytes episodesOnDisk episodesExpected
    }
  }
}`;

const MONITOR_MUTATION = `mutation ScryerMonitorTitle($input: SetTitleMonitoredInput!) {
  setTitleMonitored(input: $input) { id monitored }
}`;

const AUTO_SEARCH_MUTATION = `mutation ScryerAutoSearch($input: TriggerAcquisitionSearchInput!) {
  triggerAcquisitionSearch(input: $input) { id total }
}`;

const read = <T>(
  query: string,
  variables?: Record<string, unknown>,
  instanceId?: string,
  options?: { signal?: AbortSignal; timeout?: number },
) => graphqlRequest<T>("scryer", query, variables, { instanceId, ...options });

/** For a document with one root field: that field's value. */
const readRoot = async <T>(...args: Parameters<typeof read>): Promise<T> =>
  Object.values(await read<Record<string, T>>(...args))[0];

/** Every mutation has one root field too. strict: a failed nullable one reads as success. */
const write = async <T>(
  query: string,
  input: object,
  instanceId?: string,
  timeout?: number,
): Promise<T> => {
  const options = { instanceId, strict: true, timeout };
  return Object.values(await graphqlRequest<Record<string, T>>("scryer", query, { input }, options))[0];
};

export async function getScryerFacets(instanceId?: string) {
  type Features = { viewableFacets: ScryerFacet[] };
  return (await readRoot<Features>(FACETS_QUERY, undefined, instanceId)).viewableFacets;
}

export function getScryerTitles(facet: ScryerFacet, instanceId?: string, signal?: AbortSignal) {
  const variables = { facet, limit: SCRYER_LIBRARY_LIMIT };
  return readRoot<ScryerTitles>(LIBRARY_QUERY, variables, instanceId, { signal, timeout: 30000 });
}

const MONITOR_MUTATIONS = {
  titleId: MONITOR_MUTATION,
};

export function setScryerMonitored(
  kind: keyof typeof MONITOR_MUTATIONS,
  id: string,
  monitored: boolean,
  instanceId?: string,
) {
  return write(MONITOR_MUTATIONS[kind], { [kind]: id, monitored }, instanceId);
}

export type ScryerSearchTarget = { titleId: string };

/** Returns how many targets the server queued; 0 means nothing to search for. */
export async function searchScryer(
  target: ScryerSearchTarget,
  instanceId?: string,
): Promise<number> {
  const { total } = await write<{ total: number }>(
    AUTO_SEARCH_MUTATION,
    // AUTOMATIC covers missing content and permitted upgrades; without it a
    // title that already has a file silently resolves to no targets.
    { ...target, intent: "AUTOMATIC" },
    instanceId,
    30000,
  );
  return total;
}
