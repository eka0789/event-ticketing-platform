import { afterEach, describe, expect, it, vi } from "vitest";
import { demoRouteUnavailable, isProduction } from "../src/lib/demo-guard";

afterEach(() => vi.unstubAllEnvs());

describe("demo route guard", () => {
  it("allows demo routes outside production", () => {
    vi.stubEnv("NODE_ENV", "test");
    expect(demoRouteUnavailable()).toBeNull();
    expect(isProduction()).toBe(false);
  });

  it("fails closed in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const response = demoRouteUnavailable();
    expect(response?.status).toBe(503);
    await expect(response?.json()).resolves.toMatchObject({ error: "AUTH_NOT_CONFIGURED" });
    expect(isProduction()).toBe(true);
  });
});
