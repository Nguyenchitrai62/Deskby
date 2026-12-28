import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { AgentRun, RunStep } from "../shared/deskby.ts";
import { readJson, writeJson } from "./json-file.ts";
import { maskSecrets } from "./mask.mjs";

const MAX_RUNS = 60;
const MAX_STEPS = 150;
type Step = { type: "text"; text: string } | { type: "tool"; id: string; tool: string; detail: string } | { type: "result"; id: string; output: string; failed: boolean };
type Job = { id: number; run: number; room: string; requester: string; text: string };
type Result = { kind?: string; text?: string; situation?: string; suggestion?: string; reason?: string; detail?: string };

/** Nhật ký từng lượt agent chạy, chỉ nằm trên máy này. Người trong phòng không thấy. */
export class RunLog {
  private readonly file: string;
  private readonly changed: () => void;
  private readonly runs: AgentRun[];

  constructor(file: string, changed: () => void) {
    this.file = file;
    this.changed = changed;
    this.runs = readJson<{ runs: AgentRun[] }>(file, { runs: [] }).runs;
    // App tắt giữa chừng thì lượt đó không còn chạy nữa.
    for (const run of this.runs) if (run.status === "running") { run.status = "failed"; run.answer = "App đã tắt khi agent đang chạy"; }
  }

  list(): Omit<AgentRun, "steps">[] {
    return this.runs.map(({ steps: _, ...run }) => run);
  }

  get(id: string): AgentRun | null {
    return this.runs.find((r) => r.id === id) ?? null;
  }

  start(job: Job, about: { engine: string; machine: boolean }) {
    const run: AgentRun = {
      id: `${job.id}-${job.run}`, room: job.room, requester: job.requester, text: maskSecrets(job.text).slice(0, 2000), at: Date.now(), ms: null,
      status: "running", engine: about.engine, machine: about.machine, count: 0, answer: "", steps: [],
    };
    this.runs.unshift(run);
    this.runs.splice(MAX_RUNS);
    this.save();
    return {
      step: (step: Step) => {
        if (step.type === "result") {
          const tool = run.steps.find((s) => s.id === step.id);
          if (tool) Object.assign(tool, { output: step.output, failed: step.failed });
        } else if (run.steps.length < MAX_STEPS) {
          const next: RunStep = { at: Date.now(), ...(step.type === "tool" ? { id: step.id, tool: step.tool, text: step.detail } : { text: step.text }) };
          run.steps.push(next);
          if (step.type === "tool") run.count += 1;
        }
      },
      end: (result: Result) => {
        run.ms = Date.now() - run.at;
        run.status = result.kind === "error" ? "failed" : result.kind === "owner" ? "owner" : "done";
        run.answer = [result.text, result.situation, result.suggestion, result.reason, result.detail].filter(Boolean).join("\n\n").slice(0, 4000);
        this.save();
      },
    };
  }

  private save(): void {
    // Không ghi được nhật ký thì việc của agent vẫn phải chạy tiếp.
    try { writeJson(this.file, { runs: this.runs }); } catch (error) { console.error("Không ghi được nhật ký agent:", (error as Error).message); }
    this.changed();
  }
}

/** Tên các máy đã khai trong ~/.ssh/config, để chọn máy cho phép mà không phải gõ. Chỉ lấy tên. */
export function sshHosts(file = join(homedir(), ".ssh", "config")): string[] {
  let text = "";
  try { text = readFileSync(file, "utf8"); } catch { return []; }
  const names = [...text.matchAll(/^\s*Host\s+(.+)$/gim)].flatMap((m) => m[1]!.trim().split(/\s+/));
  return [...new Set(names)].filter((n) => /^[\w.@-]+$/.test(n) && !/^(github|gitlab|bitbucket)\./i.test(n)).slice(0, 40);
}
