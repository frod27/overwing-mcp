/**
 * The whole list of tools, and what every tool does with an id before it reaches a path.
 *
 * As in harrier.test.mjs, the built server (dist/index.js) is started over stdio and pointed at an API that runs
 * inside this test on 127.0.0.1. Nothing here reaches overwing.ai or any other host.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";

const REFUSAL = /^400: The id is not one this tool can look up: it may not be empty, "\." or "\.\."\.$/;

/** Every request the server under test made to the API, in order. */
let requests = [];
let api;
let client;
let tools;

const text = (result) => result.content.map((c) => c.text).join("\n");

async function call(name, args = {}) {
  requests = [];
  try {
    return await client.callTool({ name, arguments: args });
  } catch (err) {
    return { isError: true, content: [{ type: "text", text: String(err?.message ?? err) }] };
  }
}

/** The call is refused, and nothing was sent to the API. */
async function refused(name, args, why) {
  const result = await call(name, args);
  assert.equal(result.isError, true, `${name}: ${why}`);
  assert.deepEqual(requests, [], `${name}: ${why}: nothing is sent`);
  return text(result);
}

/** The one request a call made, as the API received it. */
async function sent(name, args) {
  const result = await call(name, args);
  assert.notEqual(result.isError, true, `${name}: ${text(result)}`);
  assert.equal(requests.length, 1, `${name} makes one call`);
  return requests[0];
}

before(async () => {
  api = createServer((req, res) => {
    req.resume();
    req.on("end", () => {
      requests.push({ method: req.method, url: req.url, authorization: req.headers.authorization });
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ status: "running" }));
    });
  });
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  const env = { ...process.env, OVERWING_API_KEY: "ow_live_test", OVERWING_BASE_URL: `http://127.0.0.1:${api.address().port}` };
  client = new Client({ name: "tools-test", version: "0" });
  await client.connect(new StdioClientTransport({ command: process.execPath, args: [fileURLToPath(new URL("../dist/index.js", import.meta.url))], env }));
  tools = (await client.listTools()).tools;
});

after(async () => {
  await client?.close();
  await new Promise((resolve) => api.close(resolve));
});

describe("the tools this package offers", () => {
  it("are forty-five, and none of them is Tower's: that product is no longer offered", () => {
    assert.equal(tools.length, 45);
    assert.equal(new Set(tools.map((t) => t.name)).size, 45);
    assert.deepEqual(tools.filter((t) => t.name.startsWith("tower_")).map((t) => t.name), []);
    assert.equal(tools.filter((t) => t.name.startsWith("harrier_")).length, 15);
    for (const said of [client.getInstructions(), ...tools.map((t) => `${t.title} ${t.description}`)]) assert.doesNotMatch(said, /tower|OVERWING_AGENT_KEY|legacy system/i);
    assert.doesNotMatch(readFileSync(new URL("../src/index.ts", import.meta.url), "utf8"), /tower|AGENT_KEY/i);
  });
});

describe("an id is checked before it reaches a path", () => {
  /** Every tool that puts something a caller gave into a path: the argument, a value it takes, and the call that value makes. */
  const WITH_AN_ID = [
    ["get_rule_set", "slug", "content-safety", "GET", "/api/v1/rule-sets/content-safety"],
    ["get_evaluation", "id", "eval_0123456789", "GET", "/api/v1/evaluations/eval_0123456789"],
    ["atlas_verify_registration", "id", "areg_AbCdEfGh01234567", "POST", "/api/v1/atlas/registrations/areg_AbCdEfGh01234567/verify"],
    ["atlas_withdraw_registration", "id", "areg_AbCdEfGh01234567", "DELETE", "/api/v1/atlas/registrations/areg_AbCdEfGh01234567"],
    ["beacon_report", "id", "bcn_AbCdEfGh01234567", "GET", "/api/v1/beacon/checks/bcn_AbCdEfGh01234567"],
    ["preflight_verdict", "id", "pfc_AbCdEfGh01234567", "GET", "/api/v1/preflight/checks/pfc_AbCdEfGh01234567"],
    ["preflight_report", "id", "pfc_AbCdEfGh01234567", "POST", "/api/v1/preflight/checks/pfc_AbCdEfGh01234567/reports", { signature: "5".repeat(88) }],
    ["harrier_get_incident", "id", "swi_AbCdEfGhIj0123456789", "GET", "/api/v1/swarm/incidents/swi_AbCdEfGhIj0123456789"],
    ["harrier_close_incident", "id", "swi_AbCdEfGhIj0123456789", "POST", "/api/v1/swarm/incidents/swi_AbCdEfGhIj0123456789/close"],
    ["harrier_list_responses", "id", "swi_AbCdEfGhIj0123456789", "GET", "/api/v1/swarm/incidents/swi_AbCdEfGhIj0123456789/responses"],
    ["harrier_report_response", "id", "swi_AbCdEfGhIj0123456789", "POST", "/api/v1/swarm/incidents/swi_AbCdEfGhIj0123456789/responses", { action: "revoke_identity", target: "agent-17", status: "done" }],
    ["harrier_retire_decoy", "id", "swd_AbCdEfGhIj0123456789", "DELETE", "/api/v1/swarm/decoys/swd_AbCdEfGhIj0123456789"],
  ];

  it("no tool takes an empty id, \".\" or \"..\", and none of them sends anything when given one", async () => {
    for (const [name, arg, good, method, url, rest = {}] of WITH_AN_ID) {
      for (const bad of ["", ".", ".."]) await refused(name, { ...rest, [arg]: bad }, `${arg} ${JSON.stringify(bad)}`);
      await refused(name, rest, `no ${arg}`);
      const request = await sent(name, { ...rest, [arg]: good });
      assert.deepEqual([request.method, request.url], [method, url], name);
    }
  });

  it("the one helper refuses a dot segment and escapes everything else, on the two older tools whose ids have no fixed shape", async () => {
    for (const [name, arg, prefix] of [["get_rule_set", "slug", "/api/v1/rule-sets/"], ["get_evaluation", "id", "/api/v1/evaluations/"]]) {
      // A dot segment passes the schema (it is a string of the right length) and is stopped by the helper, in the hosted server's words.
      for (const bad of [".", ".."]) assert.match(await refused(name, { [arg]: bad }, JSON.stringify(bad)), REFUSAL, name);
      // Everything else is one segment under the tool's own route, whatever it holds.
      const cases = [
        ["a/b", "a%2Fb"],
        ["../usage", "..%2Fusage"],
        ["..\\usage", "..%5Cusage"],
        ["%2e%2e", "%252e%252e"],
        ["%2E%2E/api-keys", "%252E%252E%2Fapi-keys"],
        ["x?scope=full#y", "x%3Fscope%3Dfull%23y"],
        [" ..", "%20.."],
        ["...", "..."],
        [".hidden", ".hidden"],
        ["名前", "%E5%90%8D%E5%89%8D"],
      ];
      for (const [value, segment] of cases) {
        const request = await sent(name, { [arg]: value });
        assert.equal(request.url, prefix + segment, `${name} ${JSON.stringify(value)}`);
        assert.equal(request.method, "GET");
        assert.equal(request.authorization, "Bearer ow_live_test");
      }
    }
    // The lengths are the hosted server's: a slug of at most 100 characters, an evaluation id of at most 128.
    await sent("get_rule_set", { slug: "s".repeat(100) });
    await refused("get_rule_set", { slug: "s".repeat(101) }, "a slug of 101 characters");
    await sent("get_evaluation", { id: "e".repeat(128) });
    await refused("get_evaluation", { id: "e".repeat(129) }, "an id of 129 characters");
  });

  it("an id with a fixed shape is refused in any other shape", async () => {
    for (const [name, arg, good, , , rest = {}] of WITH_AN_ID.filter(([name]) => name !== "get_rule_set" && name !== "get_evaluation")) {
      for (const bad of ["../config", `${good}/..`, `${good}x`, good.slice(0, -1), `x${good}`, good.replace("_", "-")]) await refused(name, { ...rest, [arg]: bad }, `${arg} ${JSON.stringify(bad)}`);
    }
  });

  it("no tool builds a path from a caller's value except through that helper", () => {
    const source = readFileSync(new URL("../src/index.ts", import.meta.url), "utf8");
    // Escaping happens in two places: the helper, and the one value that goes into a query string.
    const escaping = source.match(/^.*encodeURIComponent\(.*$/gm).map((l) => l.trim());
    assert.equal(escaping.length, 2);
    assert.equal(escaping[0], "return encodeURIComponent(value);");
    assert.ok(escaping[1].includes("`/api/v1/atlas/lookup?user_agent=${encodeURIComponent(user_agent)}`"));
    // No path is written with a value after a slash, and no route with a placeholder is handed to api() itself.
    assert.doesNotMatch(source, /`\/api\/v1\/[^`]*\/\$\{/);
    assert.doesNotMatch(source, /[^a-zA-Z]api\("[A-Z]+", "[^"]*\{/);
    // Every tool with a placeholder in its route is in the table above.
    const routes = [...source.matchAll(/(?:apiAt|harrier)\("([A-Z]+)", "([^"]*\{[a-z]+\}[^"]*)"/g)].map((m) => `${m[1]} ${m[2].replace(/\{[a-z]+\}/, "*")}`).sort();
    assert.deepEqual(routes, WITH_AN_ID.map(([, , good, method, url]) => `${method} ${url.replace(good, "*")}`).sort());
  });
});
