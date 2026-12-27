// lib/graphql is a thin wrapper over serviceRequest; mocking the module here
// also keeps the config-store import chain out of the test environment.
jest.mock("@/lib/http-client", () => ({
  serviceRequest: jest.fn(),
}));

import { GraphqlError, graphqlRequest } from "@/lib/graphql";
import { serviceRequest } from "@/lib/http-client";
import { retryQuery } from "@/lib/query-client";

const mockRequest = serviceRequest as jest.Mock;

beforeEach(() => mockRequest.mockReset());

const partial = { data: { thing: null }, errors: [{ message: "Nope" }] };

const failure = (code: string) =>
  new GraphqlError([{ message: code, extensions: { code } }], code);

describe("graphqlRequest", () => {
  it("returns partial data unless strict", async () => {
    mockRequest.mockResolvedValue(partial);
    await expect(graphqlRequest("scryer", "query Q { thing }")).resolves.toEqual({ thing: null });
    await expect(
      graphqlRequest("scryer", "mutation M { thing }", undefined, { strict: true }),
    ).rejects.toThrow("Nope");
  });

  it("forwards the request options but not the strict flag", async () => {
    mockRequest.mockResolvedValue({ data: {} });
    const { signal } = new AbortController();
    await graphqlRequest("scryer", "query Q { a }", { x: 1 }, { instanceId: "i", signal, strict: true });
    expect(mockRequest.mock.calls[0]).toEqual([
      "scryer",
      "/graphql",
      { method: "POST", body: '{"query":"query Q { a }","variables":{"x":1}}', instanceId: "i", signal },
    ]);
  });

  it("names the service when the response carries nothing", async () => {
    mockRequest.mockResolvedValue({});
    await expect(graphqlRequest("scryer", "query Q { a }")).rejects.toThrow(
      "Empty Scryer GraphQL response",
    );
  });
});

describe("GraphqlError retry rules", () => {
  it("does not retry refusals", () => {
    expect(failure("UNAUTHORIZED").status).toBe(403);
    expect(retryQuery(0, failure("UNAUTHORIZED"))).toBe(false);
    expect(retryQuery(0, failure("AUTHENTICATION_REQUIRED"))).toBe(false);
  });

  it("retries other errors", () => {
    expect(retryQuery(0, failure("INTERNAL"))).toBe(true);
  });
});
