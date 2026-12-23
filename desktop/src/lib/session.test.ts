import { beforeEach, describe, expect, it } from "vitest";
import {
  authHeader,
  clearSession,
  DEFAULT_SERVER,
  getServerUrl,
  getToken,
  getUser,
  hydrateTokenFromKeychain,
  isAuthenticated,
  setServerUrl,
  setToken,
  setUser,
} from "./session";

describe("session", () => {
  beforeEach(() => {
    window.localStorage.clear();
  });

  it("defaults to the local instance", () => {
    expect(getServerUrl()).toBe(DEFAULT_SERVER);
  });

  it("strips trailing slashes from the server url and an empty value resets it", () => {
    setServerUrl("https://workless.example.com///");
    expect(getServerUrl()).toBe("https://workless.example.com");

    setServerUrl("");
    expect(getServerUrl()).toBe(DEFAULT_SERVER);
  });

  it("keeps the token and the user snapshot; clearSession drops both and leaves the server", () => {
    setServerUrl("http://box:8000");
    setToken("tok-123");
    setUser({ id: 1, name: "Fresh", email: "fresh@workless.test" });

    expect(isAuthenticated()).toBe(true);
    expect(getToken()).toBe("tok-123");
    expect(getUser()?.email).toBe("fresh@workless.test");

    clearSession();
    expect(isAuthenticated()).toBe(false);
    expect(getToken()).toBeNull();
    expect(getUser()).toBeNull();
    expect(getServerUrl()).toBe("http://box:8000");
  });

  it("authHeader is empty without a token and a bearer header with one", () => {
    expect(authHeader()).toEqual({});

    setToken("tok-abc");
    expect(authHeader()).toEqual({ Authorization: "Bearer tok-abc" });
  });

  it("hydrateTokenFromKeychain keeps the localStorage mirror and never throws outside Tauri", async () => {
    setToken("tok-mirror");
    await hydrateTokenFromKeychain();
    expect(getToken()).toBe("tok-mirror");
  });

  it("hydrateTokenFromKeychain leaves the session empty when the vault is unavailable", async () => {
    await hydrateTokenFromKeychain();
    expect(getToken()).toBeNull();
  });
});
