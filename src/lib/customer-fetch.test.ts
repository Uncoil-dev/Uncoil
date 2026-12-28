import { execFileSync } from "node:child_process";
import type { lookup } from "node:dns";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { Agent, createServer, type Server } from "node:https";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, expect, it } from "vitest";
import { customerFetch, publicLookup } from "./customer-fetch";

/** A name server that answers with these addresses, one set per question. */
function answers(...sets: string[][]) {
  const asked: string[] = [];
  const resolve = ((host: string, _options: unknown, done: (error: null, found: { address: string; family: number }[]) => void) => {
    asked.push(host);
    done(null, (sets.shift() ?? []).map((address) => ({ address, family: address.includes(":") ? 6 : 4 })));
  }) as unknown as typeof lookup;
  return { asked, agent: new Agent({ lookup: publicLookup(resolve) }) };
}

const send = (agent: Agent, url = "https://models.example.com/v1/chat/completions") => customerFetch(url, { headers: {}, body: "{}" }, agent);

it.each([["127.0.0.1"], ["10.0.1.4"], ["169.254.169.254"], ["::1"], ["fd00::1"], ["::ffff:10.0.0.1"]])("sends nothing to a public name that points at %s", async (address) => {
  await expect(send(answers([address]).agent)).rejects.toThrow(/private network/);
  await expect(send(answers(["203.0.113.5", address]).agent)).rejects.toThrow(/private network/);
});

it("sends nothing to a private numeric address, which is never looked up", async () => {
  const { agent, asked } = answers();
  for (const host of ["127.0.0.1", "[::1]", "2130706433", "0x7f.1"]) await expect(send(agent, `https://${host}/v1`)).rejects.toThrow(/private network/);
  expect(asked).toEqual([]);
});

it("hands the connection the address it checked, without asking again", () => {
  const asked: string[] = [];
  const sets = [["203.0.113.5"], ["127.0.0.1"]];
  const resolve = ((host: string, _options: unknown, done: (error: null, found: { address: string; family: number }[]) => void) => { asked.push(host); done(null, sets.shift()!.map((address) => ({ address, family: 4 }))); }) as unknown as typeof lookup;
  const connected: unknown[] = [];
  publicLookup(resolve)("models.example.com", {}, (error, address, family) => { connected.push(error, address, family); });
  expect(connected).toEqual([null, "203.0.113.5", 4]);
  expect(asked).toEqual(["models.example.com"]);
});

let server: Server;
let folder: string;
beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), "customer-fetch-"));
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "1", "-subj", "/CN=models.example.com", "-addext", "subjectAltName=DNS:models.example.com", "-keyout", join(folder, "key"), "-out", join(folder, "cert")], { stdio: "ignore" });
  server = createServer({ key: readFileSync(join(folder, "key")), cert: readFileSync(join(folder, "cert")) }, (request, response) => {
    if (request.url === "/moved") return void response.writeHead(302, { location: "https://10.0.0.1/" }).end();
    if (request.url === "/odd") return void response.writeHead(999).end();
    let body = "";
    request.on("data", (chunk) => { body += chunk; });
    request.on("end", () => response.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ method: request.method, key: request.headers.authorization, body })));
  });
  await new Promise<void>((ready) => { server.listen(0, "127.0.0.1", ready); });
  return () => { server.close(); rmSync(folder, { recursive: true }); };
});

it("otherwise answers like fetch, and does not follow a redirect", async () => {
  // Our own test server, so this agent goes to it whatever the name says.
  const local = new Agent({ ca: readFileSync(join(folder, "cert")), lookup: (_host, options, done) => (options.all ? done(null, [{ address: "127.0.0.1", family: 4 }]) : done(null, "127.0.0.1", 4)) });
  const base = `https://models.example.com:${(server.address() as AddressInfo).port}`;
  const answer = await customerFetch(`${base}/v1`, { headers: { authorization: "Bearer k" }, body: "hei på deg" }, local);
  expect([answer.status, answer.ok, answer.headers.get("content-type")]).toEqual([201, true, "application/json"]);
  expect(await answer.json()).toEqual({ method: "POST", key: "Bearer k", body: "hei på deg" });
  await expect(customerFetch(`${base}/moved`, { headers: {} }, local)).rejects.toThrow(/redirect/);
  await expect(customerFetch(`${base}/odd`, { headers: {} }, local)).rejects.toThrow(/could not be read/);
});
