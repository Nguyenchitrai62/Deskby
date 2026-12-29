import test from "node:test";
import assert from "node:assert/strict";
import { closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { dirForInstaller } from "../../scripts/bo-cai.mjs";
import { packUpdate } from "../../scripts/goi-cap-nhat.mjs";

const require = createRequire(import.meta.url);
const { Updates } = require("../../deskby-desktop/ban-moi.cjs");
const { swap } = require("../../deskby-desktop/trao.cjs");
const { packed, unpack } = require("../../deskby-desktop/bung.cjs");

const put = (root, files) => { for (const [name, body] of Object.entries(files)) { mkdirSync(dirname(join(root, name)), { recursive: true }); writeFileSync(join(root, name), body); } };
const OLD = { "Deskby.exe": "exe", "resources/app.asar": "asar 30", "resources/nen/a.js": "như cũ", "resources/nen/b.js": "b cũ", "resources/nen/bo.js": "bản mới không còn", "resources/web/ban.json": '{"build":30}', "Uninstall Deskby.exe": "gỡ" };
const NEW = { "Deskby.exe": "exe", "resources/app.asar": "asar 31", "resources/nen/a.js": "như cũ", "resources/nen/b.js": "b mới".repeat(9000), "resources/nen/rong.js": "", "resources/web/ban.json": '{"build":31}' };

/** Máy đang có bản 30, và một GitHub giả đang phát bản 31. */
async function setUp(t, { retry = [1, 1] } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "deskby-cap-nhat-")), at = (name) => join(dir, name);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  put(at("deskby"), OLD);
  put(at("ban31"), NEW);
  const update = await packUpdate(at("ban31"), at("phat"), 31);
  const release = { version: "0.0.6", build: 31, notes: "mới", windows: { file: "Deskby-Setup-0.0.6.exe", update } };
  const asked = [], net = { fail: 0, range: true };
  const web = async (url, { headers } = {}) => {
    asked.push([url.split("/").at(-1), headers?.range]);
    if (url.endsWith(".json")) return Response.json(release);
    assert.ok(url.startsWith("https://github.com/Nguyenchitrai62/Deskby/releases/download/v0.0.6/"));
    const body = readFileSync(join(at("phat"), url.split("/").at(-1)));
    if (!headers?.range) return new Response(body);
    if (net.fail-- > 0) throw new Error("mất mạng");
    const [, from, to] = /^bytes=(\d+)-(\d+)$/.exec(headers.range);
    return net.range ? new Response(body.subarray(Number(from), Number(to) + 1), { status: 206 }) : new Response(body);
  };
  const open = (installed = 30) => new Updates({ installDir: at("deskby"), installed, stateFile: at("ban-moi.json"), home: at("khong-co"), web, retry });
  return { at, asked, net, release, open, update };
}
const readAll = (root) => Object.fromEntries(readdirSync(root, { recursive: true }).map((n) => String(n).replaceAll("\\", "/")).filter((n) => statSync(join(root, n)).isFile()).map((n) => [n, readFileSync(join(root, n), "utf8")]));

test("chỉ tải file đã đổi, file như cũ thì dùng chung với bản đang chạy, bản đang chạy không bị đụng", async (t) => {
  const { at, asked, open, update } = await setUp(t);
  const u = open(), seen = [];
  u.onChange(({ phase }) => { if (seen.at(-1) !== phase) seen.push(phase); });
  assert.equal(await u.ready(), null);
  await u.check();
  assert.deepEqual([u.state.phase, u.state.error, seen], ["ready", "", ["loading", "ready"]]);
  assert.deepEqual(readAll(at("deskby-moi")), { ...NEW, "Uninstall Deskby.exe": "gỡ" });
  assert.deepEqual(readAll(at("deskby")), OLD);
  assert.equal(statSync(join(at("deskby-moi"), "resources/nen/a.js")).ino, statSync(join(at("deskby"), "resources/nen/a.js")).ino);
  assert.ok(u.state.size < update.pack.size);
  assert.equal((await u.ready()).build, 31);

  asked.length = 0; // mở lại app: nhận ra bản đã dựng, không tải gì
  const again = open();
  await again.clean();
  await again.check();
  assert.deepEqual([again.state.phase, again.state.notes, asked.map(([name]) => name)], ["ready", "mới", ["deskby-update.json"]]);
});

test("mất mạng thì thử lại; hết lượt thì báo, lần sau chỉ tải phần còn thiếu", async (t) => {
  const { net, open, at } = await setUp(t);
  net.fail = 2;
  const u = open();
  await u.check();
  assert.equal(u.state.phase, "ready");

  const other = await setUp(t);
  other.net.fail = 99;
  const v = other.open();
  await v.check();
  assert.deepEqual([v.state.phase, v.state.error, await v.ready()], ["failed", "mất mạng", null]);
  other.net.fail = 0;
  const later = other.open();
  await later.clean(); // bản dựng dở phải còn
  assert.ok(existsSync(join(other.at("deskby-moi"), "Deskby.exe")));
  await later.check();
  assert.equal(later.state.phase, "ready");
  assert.deepEqual(readAll(other.at("deskby-moi")), readAll(at("deskby-moi")));
});

test("file sai mã băm, máy chủ trả cả gói, hay danh sách trỏ ra ngoài thư mục đều không thành bản mới", async (t) => {
  const { at, net, release, open, update } = await setUp(t);
  net.range = false;
  const u = open();
  await u.check();
  assert.deepEqual([u.state.phase, u.state.error, await u.ready()], ["failed", "HTTP 200", null]);
  net.range = true;

  const list = join(at("phat"), update.list.file), good = readFileSync(list), pack = join(at("phat"), update.pack.file), packed = readFileSync(pack);
  writeFileSync(pack, Buffer.alloc(packed.length, 1));
  await u.check();
  assert.deepEqual([u.state.phase, await u.ready()], ["failed", null]);
  writeFileSync(pack, packed);

  writeFileSync(list, gzipSync("{}"));
  await u.check();
  assert.equal(u.state.error, "Danh sách file tải về không khớp");
  for (const bad of ["../ngoai.js", "C:/ngoai.js", "a\\..\\b.js", "/goc.js", ""]) {
    const files = JSON.parse(gunzipSync(good)).files;
    files[0].path = bad;
    const body = gzipSync(JSON.stringify({ files }));
    writeFileSync(list, body);
    release.windows.update = { ...update, list: { ...update.list, sha256: createHash("sha256").update(body).digest("hex") } };
    await u.check();
    assert.deepEqual([u.state.error, await u.ready()], ["Danh sách file không đúng", null], bad);
  }
  assert.deepEqual(readAll(at("deskby")), OLD);
});

test("không hạ bản, không nhận bản phát thiếu gói cập nhật; có bản mới hơn thì dựng lại", async (t) => {
  const { at, release, open } = await setUp(t);
  const same = open(31);
  await same.check();
  assert.equal(same.state.phase, "idle");
  const u = open();
  await u.check();
  put(at("ban32"), { ...NEW, "resources/web/ban.json": '{"build":32}' });
  Object.assign(release, { build: 32 });
  release.windows.update = await packUpdate(at("ban32"), at("phat"), 32);
  await u.check();
  assert.deepEqual([u.state.phase, u.state.build, (await u.ready()).build], ["ready", 32, 32]);
  assert.equal(readAll(at("deskby-moi"))["resources/web/ban.json"], '{"build":32}');
  release.build = 33;
  delete release.windows.update;
  await u.check();
  assert.equal(u.state.build, 32);
});

test("chưa tráo được vì có chương trình giữ thư mục: bản cũ về đúng chỗ, lần sau vẫn vào được", { skip: process.platform !== "win32" }, async (t) => {
  const { at, open } = await setUp(t);
  const u = open();
  await u.check();
  for (const held of ["deskby/resources/app.asar", "deskby-moi/resources/app.asar"]) {
    const fd = openSync(at(held), "r");
    try { await assert.rejects(swap(u.places, { stop: async () => 0, tries: 2 })); } finally { closeSync(fd); }
    assert.deepEqual(readAll(at("deskby")), OLD, held);
    assert.equal((await u.ready()).build, 31);
  }
  await swap(u.places, { stop: async () => 0, tries: 2 });
  assert.equal(readAll(at("deskby"))["resources/app.asar"], "asar 31");
});

test("tráo bản: vào bản mới, dọn bản cũ ở lần mở sau", async (t) => {
  const { at, open } = await setUp(t);
  const u = open(), stopped = [];
  await assert.rejects(swap(u.places, { stop: async () => 0, tries: 1 }), /chưa đủ/);
  await u.check();
  await swap(u.places, { stop: async (dir) => { stopped.push(dir); return stopped.length < 3 ? 1 : 0; }, tries: 1 });
  assert.equal(stopped.length, 3);
  assert.equal(readAll(at("deskby"))["resources/web/ban.json"], '{"build":31}');
  assert.deepEqual(readAll(at("deskby-cu")), OLD);
  const after = open(31);
  assert.equal(await after.ready(), null);
  await after.clean();
  assert.deepEqual(readdirSync(at(".")).filter((n) => n.startsWith("deskby")), ["deskby"]);
  assert.deepEqual(readAll(at("deskby")), { ...NEW, "Uninstall Deskby.exe": "gỡ" });
});

test("bộ cài mang phần nền trong một gói, bung ra thành đúng thư mục app ban đầu; bung dở thì làm lại được", async (t) => {
  const { at } = await setUp(t);
  await dirForInstaller(at("ban31"), at("cai"), 31);
  const resources = join(at("cai"), "resources");
  assert.ok(!existsSync(join(resources, "nen")));
  put(resources, { "nen/b.js": "dở" });
  assert.ok(packed(resources));
  await unpack(resources);
  assert.ok(!packed(resources));
  assert.deepEqual(readAll(at("cai")), NEW);
  await unpack(resources); // đã bung rồi thì thôi
  assert.deepEqual(readAll(at("cai")), NEW);
});

test("dọn cả những bản cũ mà lần trước chưa dọn được", async (t) => {
  const { at, open } = await setUp(t);
  for (const name of ["deskby-cu", "deskby-cu-1", "deskby-trao", "ban-moi"]) put(at(name), { "a/b.js": "x" });
  await open().clean();
  assert.deepEqual(readdirSync(at(".")).sort(), ["ban31", "deskby", "phat"]);
});
