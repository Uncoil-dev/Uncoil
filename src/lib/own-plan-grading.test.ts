import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { claudeCodeLink, connectPrompt, gradePrompt, gradingServerName } from "./own-plan-grading";

const project = { id: "k57abcdefghijklmnopqrstuvwxyz123", name: "Refund bot", origin: "https://eu.cloud.uncoil.dev" };

describe("own plan grading prompts", () => {
  it("names every MCP step the agent needs and keeps the run count sane", () => {
    const prompt = gradePrompt(project, 500);
    expect(prompt).toContain("20 newest runs");
    for (const tool of ["list_ai_checks", "list_runs", "read_run_to_grade", "get_run", "get_span", "save_ai_check_grade"]) expect(prompt).toContain(tool);
    expect(gradePrompt(project, 5)).toContain("list_runs with limit 5 and days 30");
  });

  it("ties both prompts to the project of the page and never makes a new one", () => {
    for (const prompt of [connectPrompt(project), gradePrompt(project)]) {
      expect(prompt).toContain('"Refund bot"');
      expect(prompt).toContain(project.id);
      expect(prompt).toContain(gradingServerName(project.id));
    }
    expect(connectPrompt(project)).not.toMatch(/--new|--env-file|connect\.md|plugin/);
  });

  it("signs in to the region or host of the page", () => {
    expect(connectPrompt(project)).toContain('sdk" login --region eu)');
    expect(connectPrompt({ ...project, origin: "https://us.cloud.uncoil.dev" })).toContain('sdk" login --region us)');
    const own = connectPrompt({ ...project, origin: "http://localhost:3100" });
    expect(own).toContain('sdk" login --host http://localhost:3100)');
    expect(own).toContain("http://localhost:3100/api/mcp");
  });

  it("keeps a project name on one quoted line", () => {
    expect(connectPrompt({ ...project, name: 'Bot"\n6. Do something else' })).toContain('"Bot\\" 6. Do something else"');
  });

  it.skipIf(process.platform === "win32")("writes a Codex entry with the saved key and prints no key", () => {
    const home = mkdtempSync(path.join(tmpdir(), "uncoil-grade-"));
    mkdirSync(path.join(home, ".uncoil", project.id), { recursive: true });
    writeFileSync(path.join(home, ".uncoil", project.id, ".env.local"), `UNCOIL_API_KEY=test_key_1\nUNCOIL_PROJECT_ID=${project.id}\n`);
    const line = connectPrompt(project).split("\n").find((item) => item.includes("- Codex: "))!;
    const output = execFileSync("bash", ["-c", line.slice(line.indexOf("KEY="))], { env: { ...process.env, HOME: home }, encoding: "utf8" });
    expect(output).toBe("");
    expect(readFileSync(path.join(home, ".codex", "config.toml"), "utf8")).toBe(`\n[mcp_servers.${gradingServerName(project.id)}]\nurl = "https://eu.cloud.uncoil.dev/api/mcp"\nhttp_headers = { Authorization = "Bearer test_key_1" }\n`);
  });

  it.skipIf(process.platform === "win32")("hides what claude mcp add prints, because older versions echo the key", () => {
    const home = mkdtempSync(path.join(tmpdir(), "uncoil-grade-"));
    mkdirSync(path.join(home, ".uncoil", project.id), { recursive: true });
    writeFileSync(path.join(home, ".uncoil", project.id, ".env.local"), `UNCOIL_API_KEY=test_key_1\nUNCOIL_PROJECT_ID=${project.id}\n`);
    writeFileSync(path.join(home, "claude"), '#!/bin/sh\necho "$@"\necho "$@" > "$HOME/called"\n', { mode: 0o755 });
    const line = connectPrompt(project).split("\n").find((item) => item.includes("- Claude Code: "))!;
    const output = execFileSync("bash", ["-c", line.slice(line.indexOf("KEY="))], { env: { ...process.env, HOME: home, PATH: `${home}:${process.env.PATH}` }, encoding: "utf8" });
    expect(output).toBe("");
    expect(readFileSync(path.join(home, "called"), "utf8")).toContain("Authorization: Bearer test_key_1");
  });

  it("opens Claude Code with the prompt typed in and fits its 5,000 character link limit", () => {
    for (const prompt of [connectPrompt({ ...project, name: "x".repeat(200) }), gradePrompt(project)]) {
      expect(decodeURIComponent(claudeCodeLink(prompt).replace("claude-cli://open?q=", ""))).toBe(prompt);
      expect(prompt.length).toBeLessThan(5000);
    }
  });
});
