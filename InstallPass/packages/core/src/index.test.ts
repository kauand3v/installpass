import { describe, expect, it } from "vitest";
import { VERSION } from "./index.js";

describe("core package", () => {
  it("exports the bootstrap version", () => {
    expect(VERSION).toBe("0.0.0");
  });
});
