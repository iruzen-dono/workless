import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { executionsApi } from "./api";
import { getToken, setToken } from "./session";

describe("api — a refused token", () => {
  beforeEach(() => {
    setToken("tok-1");
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("clears the session and fires workless:unauthorized on a 401", async () => {
    const listener = vi.fn();
    window.addEventListener("workless:unauthorized", listener);

    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(JSON.stringify({ message: "Unauthenticated." }), {
            status: 401,
            headers: { "Content-Type": "application/json" },
          })
      )
    );

    await expect(executionsApi.get(1)).rejects.toThrow();

    expect(getToken()).toBeNull();
    expect(listener).toHaveBeenCalledTimes(1);

    window.removeEventListener("workless:unauthorized", listener);
  });

  it("sends the session token as a bearer header", async () => {
    const fetchMock = vi.fn(
      async (_url: string, _init: RequestInit) =>
        new Response(JSON.stringify({ data: { id: 1, status: "completed" } }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    await executionsApi.get(1);

    const [, init] = fetchMock.mock.calls[0];
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer tok-1");
  });
});
