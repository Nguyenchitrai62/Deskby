import { appendFileSync, mkdirSync, readFileSync } from "node:fs";
import * as path from "node:path";
import pino from "pino";
import { expect, onTestFinished, test, vi } from "vitest";

import { AgentManager } from "../../agent-manager.js";
import { TestAgentStorage as AgentStorage } from "../../../test-utils/agent-storage.js";
import { createStoredAgentTimeline } from "../../timeline/index.js";
import { openTestTimelineDatabase } from "../../timeline/testing.js";
import { createTempDirSync, removeTempDirSync } from "../../../../test-utils/temp-dir.js";
import { ClaudeAgentClient } from "./agent.js";
import { claudeProjectDirSync } from "./project-dir.js";
import type { ClaudeQueryFactory, ClaudeQueryInput } from "./query.js";

/** A session imported while the Claude app is still running it. */

const SESSION_ID = "33333333-3333-4333-8333-333333333333";
const logger = pino({ level: "silent" });

let root: string;
let cwd: string;
let transcript: string;
let resumed: (string | undefined)[];

function setup(): void {
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  root = createTempDirSync("claude-follow-");
  cwd = path.join(root, "repo");
  const configDir = path.join(root, "claude-config");
  mkdirSync(cwd, { recursive: true });
  vi.stubEnv("CLAUDE_CONFIG_DIR", configDir);
  transcript = path.join(claudeProjectDirSync(cwd, { configDir }), `${SESSION_ID}.jsonl`);
  mkdirSync(path.dirname(transcript), { recursive: true });
  resumed = [];
  // Registered first, so it runs after the databases inside are closed.
  onTestFinished(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
    removeTempDirSync(root);
  });
}

function claudeAppWrites(type: "user" | "assistant", id: string, text: string): void {
  const content = type === "user" ? text : [{ type: "text", text }];
  const entry = { type, uuid: id, entrypoint: "claude-desktop", message: { role: type, content } };
  appendFileSync(transcript, `${JSON.stringify(entry)}\n`);
}

/** Claude started only to list its commands. */
function commandListQuery(input: ClaudeQueryInput) {
  resumed.push(input.options?.resume);
  let end: (() => void) | undefined;
  const ended = new Promise<void>((resolve) => (end = resolve));
  return {
    async next() {
      await ended;
      return { done: true, value: undefined };
    },
    close: () => end?.(),
    async return() {
      end?.();
      return { done: true, value: undefined };
    },
    async supportedCommands() {
      return [{ name: "review", description: "Review", argumentHint: "" }];
    },
    async applyFlagSettings() {},
    [Symbol.asyncIterator]() {
      return this;
    },
  };
}

function openManager(): AgentManager {
  return new AgentManager({
    clients: {
      claude: new ClaudeAgentClient({
        logger,
        queryFactory: commandListQuery as unknown as ClaudeQueryFactory,
        resolveBinary: async () => process.execPath,
        resolveVersion: async () => "2.1.358",
      }),
    },
    registry: new AgentStorage(path.join(root, "agents"), logger),
    timeline: createStoredAgentTimeline(openTestTimelineDatabase()),
    logger,
  });
}

function importSession(manager: AgentManager) {
  return manager.importProviderSession({
    provider: "claude",
    providerHandleId: SESSION_ID,
    cwd,
    workspaceId: "ws",
    assertWorkspaceActive: async () => {},
  });
}

async function shown(manager: AgentManager, agentId: string): Promise<string[]> {
  const { rows } = await manager.fetchTimeline(agentId);
  return rows.map(({ item }) => ("text" in item ? item.text : item.type));
}

async function expectShown(manager: AgentManager, agentId: string, texts: string[]) {
  await vi.waitFor(async () => {
    await vi.advanceTimersByTimeAsync(3_000);
    expect(await shown(manager, agentId)).toEqual(texts);
  });
}

test("an imported session keeps up with the Claude app, the turn in progress included", async () => {
  setup();
  claudeAppWrites("user", "u1", "first");
  claudeAppWrites("assistant", "a1", "working. ");
  const manager = openManager();
  const { id } = await importSession(manager);
  const live: string[] = [];
  manager.subscribe((event) => {
    if (event.type === "agent_stream" && event.event.type === "timeline") {
      live.push("text" in event.event.item ? event.event.item.text : "");
    }
  });
  try {
    expect(await shown(manager, id)).toEqual(["first", "working. "]);

    claudeAppWrites("assistant", "a2", "still working. ");
    await expectShown(manager, id, ["first", "working. ", "still working. "]);
    claudeAppWrites("assistant", "a3", "done");
    claudeAppWrites("user", "u2", "second");
    claudeAppWrites("assistant", "a4", "second reply");
    await expectShown(manager, id, [
      "first",
      "working. ",
      "still working. ",
      "done",
      "second",
      "second reply",
    ]);
    expect(live).toEqual(["still working. ", "done", "second", "second reply"]);
  } finally {
    await manager.closeAgent(id).catch(() => undefined);
  }
});

test("opening an imported session does not resume it or change its transcript", async () => {
  setup();
  claudeAppWrites("user", "u1", "first");
  claudeAppWrites("assistant", "a1", "reply");
  const before = readFileSync(transcript, "utf8");
  const manager = openManager();
  const { id } = await importSession(manager);
  try {
    const commands = await manager.queryLiveAgentCommands(id);
    expect(commands).toMatchObject({ kind: "commands" });
    expect(resumed).toEqual([undefined]);
    expect(readFileSync(transcript, "utf8")).toBe(before);
  } finally {
    await manager.closeAgent(id).catch(() => undefined);
  }
});
