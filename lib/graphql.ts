import { serviceRequest } from "@/lib/http-client";
import { SERVICE_DEFAULTS, type ServiceId } from "@/lib/constants";

export interface GraphqlErrorEntry {
  message?: string;
  extensions?: { code?: string; reason?: string };
}

export interface GraphqlEnvelope<T> {
  data?: T;
  errors?: GraphqlErrorEntry[];
}

// Refusals arrive as HTTP 200, so map their code to the status that
// lib/query-client.ts duck-types to stop retrying.
const CODE_STATUS: Record<string, number> = {
  UNAUTHENTICATED: 401,
  AUTHENTICATION_REQUIRED: 401,
  UNAUTHORIZED: 403,
  FORBIDDEN: 403,
};

export class GraphqlError extends Error {
  readonly status?: number;

  constructor(
    public readonly errors: GraphqlErrorEntry[],
    message: string,
  ) {
    super(message);
    this.name = "GraphqlError";
    this.status = CODE_STATUS[errors[0]?.extensions?.code ?? ""];
  }
}

/**
 * POST /graphql through serviceRequest and unwrap the envelope. GraphQL failures
 * arrive as HTTP 200 with errors[] (HttpError already covers non-2xx), and the
 * first message is surfaced so toasts and banners show something actionable.
 *
 * Partial data is returned unless `strict`: a mutation must set it, or a failed
 * nullable field reads as success.
 */
export async function graphqlRequest<T>(
  serviceId: ServiceId,
  query: string,
  variables?: Record<string, unknown>,
  options: {
    instanceId?: string;
    timeout?: number;
    signal?: AbortSignal;
    strict?: boolean;
  } = {},
): Promise<T> {
  const { strict, ...request } = options;
  const label = SERVICE_DEFAULTS[serviceId].name;
  const res = await serviceRequest<GraphqlEnvelope<T>>(serviceId, "/graphql", {
    method: "POST",
    body: JSON.stringify(variables ? { query, variables } : { query }),
    ...request,
  });
  if (res?.errors?.length && (strict || !res.data)) {
    throw new GraphqlError(res.errors, res.errors[0]?.message || `${label} API error`);
  }
  if (!res?.data) throw new Error(`Empty ${label} GraphQL response`);
  return res.data;
}
