/**
 * The listing in the MCP Registry (server.json), held to what the registry accepts and to the package.
 * The registry refuses a description of more than 100 characters: one of 102 was refused on 15 December
 * 2026, after the product's name grew by two letters.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

const read = (name) => JSON.parse(readFileSync(new URL(`../${name}`, import.meta.url), "utf8"));

describe("the registry listing", () => {
  it("has a description the registry takes, names the package as npm has it, and carries the package's version", () => {
    const [listing, pkg] = [read("server.json"), read("package.json")];
    assert.ok(listing.description.length <= 100, `the description is ${listing.description.length} characters; the registry takes at most 100`);
    assert.match(listing.description, /^Harrier agent swarm defense/);
    assert.equal(listing.name, pkg.mcpName);
    assert.equal(listing.version, pkg.version);
    for (const p of listing.packages ?? []) assert.equal(p.version, pkg.version, p.identifier);
  });
});
