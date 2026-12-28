// Trạm: chạy trên máy từng người, nối tới Deskby, có việc thì mở agent trên máy này. Plugin Paseo và lệnh `npm run station` dùng chung.
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { isAbsolute, join, relative, resolve } from "node:path";
import { maskSecrets } from "./mask.mjs";
import { readEvents } from "./sse.mjs";
import { Builder, SMALL } from "./builder.mjs";
import { getEngine } from "./engines.mjs";

const FORBIDDEN = /(^|[\\/])(\.env(\..*)?|\.git|node_modules|worktrees|\.ssh|\.aws|\.kaggle|id_(rsa|ed25519).*|KGAT_.*|kaggle\.json|.*credentials.*|.*\.(pem|key|pfx|p12|ppk|kdbx))$/i;
const MAX_FILE = 2 * 1024 * 1024;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Che khoá trong bản chép: agent không thấy thì không ai hỏi khéo mà lấy được. File quá lớn hoặc không phải chữ thì bỏ. */
export function cleanCopy(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isSymbolicLink() || FORBIDDEN.test(entry.name)) { rmSync(path, { recursive: true, force: true }); continue; }
    if (entry.isDirectory()) { cleanCopy(path); continue; }
    const body = statSync(path).size <= MAX_FILE ? readFileSync(path) : null;
    if (!body || body.includes(0)) { rmSync(path); continue; }
    const text = body.toString("utf8");
    const clean = maskSecrets(text);
    if (clean !== text) writeFileSync(path, clean);
  }
}

/**
 * Chép các mục chủ cho đọc sang một thư mục riêng; agent chỉ thấy thư mục đó.
 * `share: ["."]` là cả repo; `hidden` là các mục trong repo mà chủ giấu với người trong phòng.
 */
export function shareKnowledge(repo, share, target, hidden = []) {
  const hide = hidden.map((item) => resolve(repo, item));
  for (const [i, path] of hide.entries()) if (!existsSync(path)) throw new Error(`Không thấy mục cần giấu: ${hidden[i]}`);
  const isHidden = (path) => hide.some((h) => { const r = relative(h, path); return !r || (!r.startsWith("..") && !isAbsolute(r)); });
  rmSync(target, { recursive: true, force: true });
  mkdirSync(target, { recursive: true });
  for (const item of share) {
    const from = resolve(repo, item);
    const inside = relative(repo, from);
    if ((!inside && item !== ".") || inside.startsWith("..") || isAbsolute(inside)) throw new Error(`Mục chia sẻ phải nằm trong repo: ${item}`);
    if (FORBIDDEN.test(inside)) throw new Error(`Không được chia sẻ: ${item}`);
    if (!existsSync(from)) throw new Error(`Không thấy mục chia sẻ: ${item}`);
    // Không theo liên kết, để không kéo file ngoài repo vào.
    cpSync(from, join(target, inside), { recursive: true, filter: (path) => path === from || (!FORBIDDEN.test(path) && !isHidden(path) && !lstatSync(path).isSymbolicLink()) });
  }
  cleanCopy(target);
}

/** Mọi chữ agent gửi ra phòng đều qua đây, không phụ thuộc agent có nghe lời dặn hay không. */
export const maskResult = (value) => (typeof value === "string" ? maskSecrets(value)
  : value && typeof value === "object" ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, maskResult(v)])) : value);

/**
 * `workdir`: nơi để bản chép tri thức.
 * `config.mode`: "read" chỉ đọc; "ask" tìm ra lỗi thì xin chủ rồi mới sửa; "fix" lỗi nhỏ thì sửa luôn. Hai loại sau cần `config.code` để nhớ cách sửa và lời đồng ý ngay trên máy này.
 * @param {any} config
 * @param {{ signal?: AbortSignal, log?: (text: string) => void, workdir: string, onStatus?: (status: "ready" | "working" | "offline" | "stopped") => void }} options
 */
export async function runStation(config, { signal, log = console.log, workdir, onStatus = () => {} }) {
  const engine = getEngine(config.engine);
  const headers = { authorization: `Bearer ${config.key}` };
  const running = new Map();
  const canFix = config.mode === "ask" || config.mode === "fix";
  const repos = canFix && engine.fix ? config.repos ?? [] : [];
  const builder = repos.length ? new Builder({ dir: `${workdir}-ma` }) : null;
  const names = builder ? builder.names(repos) : new Map();

  /** Sửa trên nhánh riêng rồi báo vào phòng. `limit` chỉ đặt khi chủ chưa duyệt từng việc. */
  async function fix(job, plan, signal, limit, trace) {
    const repo = names.get(plan.repo);
    if (!repo) return { kind: "error", reason: "Repo này không còn trong danh sách được sửa" };
    try {
      const made = await builder.build({ repo, id: job.id, title: plan.situation || plan.plan, limit, edit: (dir) => engine.fix({ ...plan, owner: job.owner, instruction: job.instruction }, { ...config, cwd: dir, signal, trace }) });
      const { result, ...change } = made;
      config.code.done({ jobId: job.id, repo, name: plan.repo, requester: job.requester, summary: maskSecrets(result.text), at: Date.now(), ...change });
      const size = `${change.files.length} file, ${change.added + change.removed} dòng`;
      if (made.big) return { kind: "owner", situation: `Agent đã sửa trên nhánh riêng ở ${plan.repo} nhưng nhiều hơn mức nhỏ (${size}). Xem lại trong mục Agent của tôi.`, suggestion: `Phần này đã có bản sửa, ${job.owner} đang xem lại rồi báo sau.` };
      return { kind: "answer", text: `${result.text}\n\nBản sửa nằm ở nhánh riêng của ${plan.repo} (${size}), chưa chạy test. ${job.owner} kiểm tra rồi mới đưa vào bản chính.` };
    } catch (error) {
      return error.result ?? { kind: "error", reason: "Chưa sửa được", detail: error.message };
    }
  }

  async function investigate(job, signal, trace) {
    shareKnowledge(config.repo ?? ".", config.share, workdir, config.hidden);
    // Những câu chủ đã tự trả lời và bảo agent nhớ; luôn đọc bản mới nhất.
    const lessons = config.lessons?.();
    if (lessons) writeFileSync(join(workdir, "DA-DAY.md"), maskSecrets(lessons));
    // Phòng Mở ai cũng vào được: agent chỉ đọc folder tri thức, không đụng tới mã.
    const canCode = builder && !job.readOnly;
    const code = canCode ? await builder.snapshot(repos, cleanCopy) : [];
    // Phòng Mở thì ai cũng vào được, nên agent vẫn chỉ đọc folder tri thức.
    const machine = config.machine && engine.machine && !job.readOnly ? { ...config.machine, guardFile: `${workdir}-gac.cjs` } : null;
    const result = await engine.run(job, { ...config, machine, trace, repos: canCode ? [...names.keys()] : [], folders: [...(config.folders ?? []), ...code], cwd: workdir, signal });
    if (result.kind !== "fix") return result;
    if (!canCode || !names.has(result.repo) || !result.suggestion) return { kind: "owner", situation: result.situation, suggestion: "" };
    const plan = { repo: result.repo, plan: result.suggestion, situation: result.situation };
    if (config.mode === "fix") return fix(job, plan, signal, SMALL, trace);
    config.code.propose(job.id, plan);
    return { kind: "owner", plan: true, situation: result.situation, suggestion: `${result.suggestion}\n(repo ${result.repo})` };
  }

  async function work(job) {
    if (running.has(job.id)) return;
    const stop = new AbortController();
    running.set(job.id, stop);
    onStatus("working");
    const started = Date.now();
    const log1 = config.runs?.start(job);
    const trace = log1?.step;
    const timer = setTimeout(() => stop.abort(), config.timeoutSec * 1000);
    let result;
    try {
      // Lời đồng ý phải do chính chủ bấm trên máy này; server nói "đã duyệt" thôi thì chưa đủ.
      const approved = job.build && !job.readOnly ? config.code?.approved(job.id) : null;
      if (job.build && !approved) result = { kind: "owner", situation: "Máy này chưa thấy lời đồng ý của bạn cho việc sửa mã.", suggestion: "" };
      else result = approved && builder ? await fix(job, approved, stop.signal, null, trace) : await investigate(job, stop.signal, trace);
      if (stop.signal.aborted) result = { kind: "error", reason: "Chạy quá lâu" };
    } catch (error) {
      result = { kind: "error", reason: error.code === "ENOENT" ? "Máy chưa cài agent này" : "Trạm gặp lỗi", detail: error.message };
    }
    clearTimeout(timer);
    log(`Việc ${job.id}: ${result.kind === "error" ? `lỗi, ${result.reason}${result.detail ? ` (${result.detail})` : ""}` : result.kind}, ${((Date.now() - started) / 1000).toFixed(1)} giây`);
    const { detail, ...raw } = result; // Chi tiết lỗi có thể chứa đường dẫn máy, chỉ in ở đây.
    const body = maskResult(raw);
    log1?.end({ ...body, ...(detail && { detail: maskSecrets(String(detail)) }) });
    for (let wait = 1000; !signal?.aborted; wait = Math.min(wait * 2, 15000)) {
      try {
        const res = await fetch(`${config.deskby}/station/jobs/${job.id}/result`, { method: "POST", headers: { ...headers, "content-type": "application/json" }, body: JSON.stringify({ run: job.run, result: body }) });
        if (res.status < 500) break;
      } catch { /* mất mạng, thử lại */ }
      await sleep(wait);
    }
    running.delete(job.id);
    if (!running.size) onStatus("ready");
  }

  let wait = 1000;
  while (!signal?.aborted) {
    try {
      const url = `${config.deskby}/station/events?engine=${encodeURIComponent(engine.label)}&running=${[...running.keys()].join(",")}`;
      const res = await fetch(url, { headers, signal });
      if (res.status === 401) throw Object.assign(new Error("Khoá trạm không đúng, tạo khoá mới trong Deskby"), { fatal: true });
      if (!res.ok) throw new Error(`Deskby trả HTTP ${res.status}`);
      wait = 1000;
      for await (const event of readEvents(res.body)) {
        if (event.type === "hello") onStatus("ready");
        if (event.type === "hello") log(`Đã nối Deskby, agent ${engine.label} của ${event.name} sẵn sàng.`);
        if (event.type === "replaced") throw Object.assign(new Error("Agent này vừa được nối từ chỗ khác, dừng ở đây"), { fatal: true });
        if (event.type === "job") work(event);
        if (event.type === "cancel") running.get(event.id)?.abort();
      }
    } catch (error) {
      if (signal?.aborted) break;
      if (error.fatal) { onStatus("stopped"); throw error; }
      onStatus("offline");
      log(`Mất kết nối Deskby (${error.message}), thử lại sau ${wait / 1000} giây.`);
    }
    await sleep(wait);
    wait = Math.min(wait * 2, 15000);
  }
  for (const stop of running.values()) stop.abort();
}
