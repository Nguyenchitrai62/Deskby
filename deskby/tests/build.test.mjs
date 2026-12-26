import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Builder } from "../../plugins/paseo-office/server/builder.mjs";
import { OfficeLink } from "../../plugins/paseo-office/server/link.ts";
import { cleanCopy } from "../../plugins/paseo-office/server/station.mjs";
import { openDb } from "../lib/db.mjs";
import { Office } from "../lib/office.mjs";
import { createSlack } from "../lib/slack.mjs";
import { createApp } from "../server.mjs";

const until = async (check, ms = 15000) => {
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => { setTimeout(r, 40); })) { const v = await check(); if (v) return v; }
  throw new Error("đợi quá lâu");
};
const KEY = `KGAT_${"a".repeat(24)}`;
function setup(t) {
  const dir = mkdtempSync(join(tmpdir(), "office-sua-"));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const repo = join(dir, "Thu_repo");
  mkdirSync(repo);
  const git = (...a) => execFileSync("git", ["-C", repo, ...a], { encoding: "utf8" }).trim();
  git("init", "-q", "-b", "main"); git("config", "user.email", "a@b.c"); git("config", "user.name", "a"); git("config", "core.autocrlf", "false");
  writeFileSync(join(repo, "a.txt"), `mot\nkhoa ${KEY}\n`);
  writeFileSync(join(repo, "AGENTS.md"), "luật\n");
  git("add", "-A"); git("commit", "-q", "-m", "dau");
  writeFileSync(join(repo, ".env"), "BI_MAT=1");
  // Hook của repo không được chạy khi lưu bản sửa của agent.
  writeFileSync(join(repo, ".git/hooks/pre-commit"), "#!/bin/sh\necho x > ../da-chay-hook\nexit 1\n", { mode: 0o755 });
  return { dir, repo, git, b: new Builder({ dir: join(dir, "ma") }) };
}

test("bản chép mã: chỉ file trong git, đã che khoá, repo đổi thì chép lại", async (t) => {
  const { repo, git, b } = setup(t);
  const [out] = await b.snapshot([repo], cleanCopy);
  assert.equal(readFileSync(join(out, "a.txt"), "utf8"), "mot\nkhoa [đã che]\n");
  assert.ok(!existsSync(join(out, ".env")));
  writeFileSync(join(repo, "b.txt"), "hai"); git("add", "b.txt"); git("commit", "-q", "--no-verify", "-m", "b");
  await b.snapshot([repo], cleanCopy);
  assert.ok(existsSync(join(out, "b.txt")));
});

test("sửa trên nhánh riêng: bản chính không đổi, hook không chạy, vượt mức nhỏ thì báo", async (t) => {
  const { dir, repo, git, b } = setup(t);
  const head = git("rev-parse", "main");
  const r = await b.build({ repo, id: 7, title: "Sửa a", limit: { files: 5, lines: 3 }, edit: async (d) => { writeFileSync(join(d, "a.txt"), "mot\nhai\n"); return { kind: "answer", text: "xong" }; } });
  assert.deepEqual([r.branch, r.from, r.files, r.big], ["office/viec-7", "main", ["a.txt"], false]);
  assert.equal(git("rev-parse", "main"), head);
  assert.equal(git("status", "--porcelain", "-uno"), "");
  assert.equal(git("show", "office/viec-7:a.txt"), "mot\nhai");
  assert.ok(!existsSync(join(dir, "da-chay-hook")) && !existsSync(join(dir, "ma/nhanh/da-chay-hook")));
  const big = await b.build({ repo, id: 8, title: "Lớn", limit: { files: 5, lines: 3 }, edit: async (d) => { writeFileSync(join(d, "c.txt"), "x\n".repeat(9)); return { kind: "answer", text: "xong" }; } });
  assert.equal(big.big, true);
  await b.drop({ repo, ...r });
  assert.equal(git("branch", "--list", "office/viec-7"), "");
  await assert.rejects(b.drop({ repo, branch: "main", dir: r.dir }), /Không phải nhánh của Deskby/);
});

test("agent đụng file cấm, .git, hoặc không sửa gì thì bỏ hết, không để lại nhánh", async (t) => {
  const { repo, git, b } = setup(t);
  const edits = [
    [(d) => writeFileSync(join(d, "AGENTS.md"), "x"), /không được phép: AGENTS\.md/],
    [(d) => { mkdirSync(join(d, ".claude")); writeFileSync(join(d, ".claude/settings.json"), "{}"); }, /không được phép/],
    [(d) => { mkdirSync(join(d, ".github/workflows"), { recursive: true }); writeFileSync(join(d, ".github/workflows/x.yml"), "a"); }, /không được phép/],
    [(d) => { rmSync(join(d, ".git")); writeFileSync(join(d, ".git"), "gitdir: C:/khac"); }, /phần của git/],
    [() => {}, /không sửa được gì/],
  ];
  for (const [edit, message] of edits) await assert.rejects(b.build({ repo, id: 9, title: "x", edit: async (d) => { edit(d); return { kind: "answer", text: "" }; } }), message);
  assert.equal(git("branch", "--list", "office/*"), "");
});

async function online(t, mode) {
  const { dir, repo, git } = setup(t);
  const office = new Office({ db: openDb(), slack: createSlack() });
  const server = createApp(office);
  await new Promise((ok) => { server.listen(0, "127.0.0.1", ok); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const code = office.addMember({ id: "an", name: "An", admin: true });
  office.addMember({ id: "binh", name: "Bình" });
  const link = new OfficeLink({ dataDir: join(dir, "an"), engine: "fake" });
  t.after(() => { link.stop(); office.close(); server.closeAllConnections(); server.close(); });
  await link.connect(`${url}/#vao-${code}`, "");
  await assert.rejects(link.saveAgent({ on: true, repo, hidden: [], mode, repos: [] }), /Chọn ít nhất một repo/);
  await link.saveAgent({ on: true, repo, hidden: [], mode, repos: [repo] });
  await until(async () => (await link.view()).agent.status === "ready");
  const room = office.createRoom("an", "p", ["binh"]);
  office.setAgentJoined("an", room, true);
  return { office, link, room, git };
}

test("hỏi rồi mới làm: chưa đồng ý thì không có nhánh nào; server tự nhận là đã duyệt cũng không được", async (t) => {
  const { office, link, room, git } = await online(t, "ask");
  office.post("binh", room, "sửa mã giúp");
  const item = await until(() => office.view("an").inbox[0]);
  assert.deepEqual([item.plan, item.situation], [1, "Sai ở a.txt"]);
  assert.throws(() => office.decide("an", item.id, "approve"), /đề xuất sửa mã/);
  office.decide("an", item.id, "build"); // không qua app của chủ
  await until(() => office.view("an").inbox[0]?.situation.includes("chưa thấy lời đồng ý"));
  assert.equal(git("branch", "--list", "office/*"), "");

  office.post("binh", room, "sửa mã lần nữa");
  const next = await until(() => office.view("an").inbox.find((i) => i.plan));
  await link.decide(next.id, "build", "", false);
  const [work] = await until(async () => { const { works } = (await link.view()).agent; return works.length && works; });
  assert.deepEqual([work.jobId, work.files, work.requester], [next.id, ["sua.txt"], "Bình"]);
  assert.match((await until(() => office.viewRoom("an", room).messages.find((m) => m.role === "agent"))).text, /nhánh riêng.*chưa chạy test/s);
  await link.dropWork(next.id);
  assert.equal(git("branch", "--list", "office/*"), "");
});

test("tự sửa lỗi nhỏ: sửa luôn; đụng file cấm thì báo chưa làm được", async (t) => {
  const { office, link, room, git } = await online(t, "fix");
  office.post("binh", room, "sửa mã giúp");
  await until(async () => (await link.view()).agent.works.length);
  assert.match(git("branch", "--list", "office/*"), /office\/viec-1/);
  office.post("binh", room, "sửa mã cấm");
  assert.equal((await until(() => office.view("an").inbox[0])).status, "dead");
  assert.equal(git("branch", "--list", "office/viec-2"), "");
});
