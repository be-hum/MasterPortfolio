import { describe, it, expect } from "vitest";
import { main } from "../src/cli.js";
import { VERSION } from "../src/version.js";

describe("cli", () => {
  it("prints version and exits 0", async () => {
    const out: string[] = [];
    const orig = process.stdout.write.bind(process.stdout);
    (process.stdout as any).write = (s: string) => { out.push(String(s)); return true; };
    try {
      expect(await main(["node", "mp", "--version"])).toBe(0);
    } finally { (process.stdout as any).write = orig; }
    expect(out.join("")).toContain(VERSION);
  });
});

describe("version", () => {
  it("src/version.ts matches package.json (used by mp --version and /api/ping)", async () => {
    const { readFile } = await import("node:fs/promises");
    const { VERSION } = await import("../src/version.js");
    expect(VERSION).toBe(JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8")).version);
  });
});
