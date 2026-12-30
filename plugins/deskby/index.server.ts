import type { PluginServerContext } from "@getpaseo/plugin/server";
import { join } from "node:path";
import { readJson, writeJson } from "./server/json-file";
import { CallError, DeskbyLink } from "./server/link";
import { setLocale } from "./shared/text.ts";
import { maskSecrets } from "./server/mask.mjs";
import { AutoResume } from "./server/resume";
import { Schedule, type Result } from "./server/schedule";
import { AppUpdates } from "./server/app-update";
import { Startup } from "./server/startup";
import { listFolder as readFolder } from "./server/folders";
import { sshHosts } from "./server/runs";
import { getUpdate, getUpdatePart, getLook, getWork, listFolder, lookChanges, removeChat, saveLook, useLocale, workAct, workChanges, type Look, type Place } from "./shared/work";
import { act, changes, checkServer, claimDevice, connect, getDevices, getDirectory, getMcps, getRoom, getRoomFile, getRun, getRuns, getSshHosts, getView, register, saveAgent, searchRoom, type Attachment } from "./shared/deskby";

export default function contribute(server: PluginServerContext) {
  const link = new DeskbyLink({
    dataDir: server.dataDir,
    log: (text) => console.log(text),
    notify: ({ title, body, key, roomId, room }) => {
      server.notifications.send({ title, body, key, open: { type: "screen", screenId: "deskby", params: roomId ? { room: String(roomId), name: room } : room === "moi" ? {} : { tab: "agent" } } })
        .catch((error: Error) => console.error("Không gửi được thông báo:", error.message));
    },
  });

  const localeFile = join(server.dataDir, "ngon-ngu.json");
  setLocale(readJson(localeFile, { locale: "vi" }).locale);
  server.handle(useLocale, ({ locale }) => { setLocale(locale); writeJson(localeFile, { locale }); return {}; });

  const lookFile = join(server.dataDir, "giao-dien.json");
  const lookWatchers = new Set<(look: Look) => void>();
  server.handle(getLook, () => ({ look: readJson<Look | null>(lookFile, null) }));
  server.handle(saveLook, (look) => {
    // Máy đổi sau cùng thắng; bản cũ hơn tới muộn thì bỏ.
    if (look.at <= (readJson<Look | null>(lookFile, null)?.at ?? 0)) return {};
    writeJson(lookFile, look);
    for (const tell of lookWatchers) tell(look);
    return {};
  });
  server.handle(lookChanges, (_, { push }) => { const tell = (look: Look) => { void push(look); }; lookWatchers.add(tell); return () => { lookWatchers.delete(tell); }; });

  server.handle(getView, () => link.view());
  server.handle(getRoom, ({ roomId }) => link.room(roomId));
  server.handle(searchRoom, ({ roomId, q }) => link.searchRoom(roomId, q));
  server.handle(getRoomFile, async ({ roomId, fileId }) => ({ dataUrl: await link.readFile(roomId, fileId) }));
  server.handle(getDirectory, () => link.directory());
  server.handle(checkServer, ({ text }) => link.check(text));
  server.handle(register, async ({ url, name, password }) => { await link.register(url, name, password); return { ok: true as const }; });
  server.handle(claimDevice, async ({ url, code, keep, name }) => { await link.claim(url, code, keep, name); return { ok: true as const }; });
  server.handle(getDevices, () => link.devices());
  /** Trùng tên không phải lỗi: trả về lời nhắc để màn hình hỏi đổi tên hay giữ. */
  const askSameName = async <T extends object>(work: () => Promise<T>, otherwise: T): Promise<T & { sameName?: string }> => {
    try { return await work(); } catch (error) {
      if (error instanceof CallError && error.code === "same_name") return { ...otherwise, sameName: error.message };
      throw error;
    }
  };
  server.handle(connect, ({ link: text, name, keepName }) => askSameName<{ roomId: number | null }>(async () => ({ roomId: await link.connect(text, name, keepName) }), { roomId: null }));
  server.handle(getRuns, () => ({ runs: link.runs.list() }));
  server.handle(getRun, ({ id }) => ({ run: link.runs.get(id) }));
  server.handle(getSshHosts, () => ({ hosts: sshHosts() }));
  server.handle(getMcps, () => ({ mcps: link.mcps() }));
  server.handle(saveAgent, async (agent) => { await link.saveAgent(agent); return { ok: true as const }; });
  server.handle(act, async (a) => {
    switch (a.type) {
      case "post": return link.request<{ id: number }>(`/api/rooms/${a.roomId}/messages`, { text: a.text, ...(a.attachments?.length ? { attachments: a.attachments } : {}) });
      case "uploadImage": {
        const file = await link.request<Attachment>(`/api/rooms/${a.roomId}/files`, { data: a.data, name: a.name });
        return { file };
      }
      case "pin": await link.request(`/api/rooms/${a.roomId}/messages/${a.messageId}/pin`, { pinned: a.pinned }); return {};
      case "share": return link.request<{ id: number }>(`/api/rooms/${a.roomId}/messages`, { text: maskSecrets(a.text) });
      case "createRoom": return link.request<{ id: number }>("/api/rooms", { name: a.name, visibility: a.visibility });
      case "visibility": await link.request(`/api/rooms/${a.roomId}/visibility`, { visibility: a.visibility }); return {};
      case "fromJoin": await link.request(`/api/rooms/${a.roomId}/from-join`, { fromJoin: a.fromJoin }); return {};
      case "join": return askSameName<{ id?: number }>(async () => { await link.request(`/api/rooms/${a.roomId}/join`, { keepName: a.keepName }); return { id: a.roomId }; }, {});
      case "askIn": return askSameName(async () => { await link.request(`/api/rooms/${a.roomId}/ask`, { note: a.note, keepName: a.keepName }); return {}; }, {});
      case "cancelAsk": await link.request(`/api/rooms/${a.roomId}/ask/cancel`, {}); return {};
      case "unlock": await link.request("/api/unlock", { password: a.password }); return {};
      case "roomAdmin": await link.request(`/api/rooms/${a.roomId}/admin`, { memberId: a.memberId, admin: a.admin }); return {};
      case "unban": await link.request(`/api/rooms/${a.roomId}/unban`, { memberId: a.memberId }); return {};
      case "deleteMessage": await link.request(`/api/rooms/${a.roomId}/messages/${a.messageId}/delete`, {}); return {};
      case "deviceCode": return link.request<{ code: string; link: string }>("/api/devices/code", {}).then((r) => ({ code: r.code, link: r.link }));
      case "removeDevice": await link.request("/api/devices/remove", { id: a.deviceId }); return {};
      case "answerDevice": await link.request(`/api/devices/requests/${a.requestId}`, { accept: a.accept }); return {};
      case "cancelClaim": link.cancelClaim(); return {};
      case "reconnect": link.reconnect(); return {};
      case "leaveServer": await link.leaveServer(); return {};
      case "answerAsk": await link.request(`/api/asks/${a.askId}`, { accept: a.accept }); return {};
      case "block": await link.request(`/api/members/${a.memberId}/block`, { blocked: true }); return {};
      case "deleteMember": await link.request(`/api/members/${a.memberId}/delete`, {}); return {};
      case "resetPassword": {
        const res = await link.request<{ code: string }>(`/api/members/${a.memberId}/reset-password`, {});
        return { link: `${link.url}/#vao-${res.code}` };
      }
      case "deleteRoom": await link.request(`/api/rooms/${a.roomId}/delete`, {}); return {};
      case "agentJoined": await link.request(`/api/rooms/${a.roomId}/agent`, { joined: a.joined }); return {};
      case "invite": return link.request<{ links: string[] }>(`/api/rooms/${a.roomId}/invites`, { count: a.count });
      case "revokeInvites": await link.request(`/api/rooms/${a.roomId}/invites/revoke`, { id: a.inviteId }); return {};
      case "onlyCalled": await link.request(`/api/rooms/${a.roomId}/only-called`, { onlyCalled: a.onlyCalled }); return {};
      case "remove": await link.request(`/api/rooms/${a.roomId}/remove`, { memberId: a.memberId }); return {};
      case "rename": await link.request(`/api/rooms/${a.roomId}/name`, { name: a.name }); return {};
      case "renameMe": await link.request("/api/me/name", { name: a.name }); return {};
      case "closed": await link.request(`/api/rooms/${a.roomId}/closed`, { closed: a.closed }); return {};
      case "read": await link.request(`/api/rooms/${a.roomId}/read`, { messageId: a.messageId }); return {};
      case "mute": await link.request(`/api/rooms/${a.roomId}/mute`, { muted: a.muted }); return {};
      case "forget": link.forget(a.index); return {};
      case "wake": await link.request("/api/agent/wake", {}); return {};
      case "openWork": {
        const w = link.work(a.jobId);
        const all = await places();
        const place = all.find((p) => p.cwd === w.repo) ?? all[0];
        if (!place) throw new Error("Hãy mở ít nhất một chat trước để biết dùng agent nào");
        const chat = await agents.create({
          config: { provider: await withModel(place.provider, w.dir), ...(place.modeId && { modeId: place.modeId }) }, cwd: w.dir, title: `Kiểm bản sửa: ${w.name}`,
          prompt: `Agent của tôi vừa sửa lỗi trên nhánh ${w.branch} (tách từ ${w.from}), chưa chạy test. Xem thay đổi bằng git show HEAD, chạy các test liên quan, rồi báo tôi: sửa đúng chưa, có rủi ro gì, nên gộp không. Đừng gộp hay đẩy khi tôi chưa bảo.\n\nMô tả bản sửa: ${w.summary}`,
        });
        return { agentId: chat.id };
      }
      case "dropWork": await link.dropWork(a.jobId); return {};
      case "decide": await link.decide(a.jobId, a.action, a.text, a.remember); return {};
    }
  });
  server.handle(changes, (_, { push }) => link.watch((roomId) => { void push({ roomId }); }));

  // ---- Lịch chạy và tự chạy tiếp ----

  const { agents } = server.paseo;
  const startup = new Startup();
  const watchers = new Set<() => void>();
  const changed = () => { for (const fn of watchers) fn(); };
  const tell = (n: Parameters<typeof server.notifications.send>[0]) => { server.notifications.send(n).catch((error: Error) => console.error("Không gửi được thông báo:", error.message)); };
  const read = async (id: string) => (await agents.ref(id).refresh().catch(() => null))?.agent ?? null;

  const resume = new AutoResume({
    dataDir: server.dataDir, changed, log: (text) => console.log(text),
    notify: ({ title, body, key, agentId }) => tell({ title, body, key, open: { type: "agent", agentId } }),
    agents: {
      async status(id) { const a = await read(id); return !a || a.archivedAt ? null : a.status; },
      send: (id, text) => agents.ref(id).send(text),
    },
  });
  const wait = async (id: string): Promise<Result> => {
    const r = await agents.ref(id).waitForFinish(6 * 36e5);
    return { status: r.status, text: r.lastMessage ?? "", error: r.error };
  };
  /** Chat dùng model mặc định thì không ghi tên model, mà tạo chat mới lại bắt buộc có. */
  const withModel = async (provider: string, cwd: string) => {
    if (provider.includes("/")) return provider;
    const { models = [] } = await server.paseo.providers.listModels(provider, { cwd });
    return `${provider}/${(models.find((m) => m.isDefault) ?? models[0])?.id ?? "default"}`;
  };
  const schedule = new Schedule({
    dataDir: server.dataDir, changed, limits: resume, log: (text) => console.log(text),
    notify: ({ title, body, key, jobId }) => tell({ title, body, key, open: { type: "screen", screenId: "lich", params: { job: jobId } } }),
    runner: {
      async create(job, prompt) { return (await agents.create({ config: { provider: await withModel(job.provider, job.cwd), ...(job.modeId && { modeId: job.modeId }) }, cwd: job.cwd, title: job.title, prompt })).id; },
      async exists(id) { const a = await read(id); return !!a && !a.archivedAt; },
      send: (id, prompt) => agents.ref(id).send(prompt),
      wait,
    },
  });
  /** Các cặp dự án và agent dùng gần đây, để tạo lịch mà không phải chọn gì. Dự án chưa có chat thì dùng agent gần nhất, hoặc agent có sẵn trên máy. */
  const places = async (): Promise<Place[]> => {
    const { entries } = await agents.list();
    const found = new Map<string, Place>();
    for (const { agent: a, project } of [...entries].sort((x, y) => y.agent.updatedAt.localeCompare(x.agent.updatedAt))) {
      const model = a.model ?? a.runtimeInfo?.model;
      const place: Place = { cwd: a.cwd, place: project?.projectName || a.cwd.split(/[\\/]/).at(-1) || a.cwd, provider: model ? `${a.provider}/${model}` : a.provider, modeId: a.currentModeId ?? null };
      const key = `${place.cwd}|${place.provider}`;
      if (!found.has(key)) found.set(key, place);
    }
    const { projects } = await server.paseo.projects.list().catch(() => ({ projects: [] }));
    const known = new Set([...found.values()].map((p) => p.cwd.toLowerCase()));
    const rest = projects.filter((p) => !known.has(p.projectRootPath.toLowerCase()));
    const recent = [...found.values()][0];
    const ready = recent || !rest.length ? [] : (await server.paseo.providers.listAvailable()).providers.filter((p) => p.available).map((p) => p.provider);
    const provider = recent?.provider ?? ready.find((id) => id === "claude") ?? ready[0];
    if (provider) for (const p of rest) found.set(p.projectRootPath, { cwd: p.projectRootPath, place: p.projectDisplayName, provider, modeId: recent?.modeId ?? null });
    return [...found.values()].slice(0, 8);
  };

  server.handle(listFolder, async ({ path, files }) => {
    const [view, recent] = await Promise.all([readFolder(path, files), path.trim() ? [] : places()]);
    return { ...view, recent: [...new Set(recent.map((p) => p.cwd))] };
  });
  server.handle(removeChat, async ({ agentId }) => {
    const place = (await read(agentId))?.workspaceId;
    if (resume.isWaiting(agentId)) resume.cancel(agentId);
    await agents.ref(agentId).delete();
    // Chỗ làm trống thì cất luôn cho khỏi còn một dòng rỗng. Worktree thì để lại, vì cất là xoá thư mục mã.
    if (!place) return {};
    const { workspaces, terminals } = server.paseo;
    const [{ entries }, open, workspace] = await Promise.all([agents.list(), terminals.list({ workspaceId: place }), workspaces.ref(place).refresh()]);
    const empty = !entries.some((e) => e.agent.workspaceId === place && !e.agent.archivedAt) && !open.entries.length;
    if (empty && workspace && workspace.workspaceKind !== "worktree") await workspaces.ref(place).archive({ force: true });
    return {};
  });
  server.addHook("agent.turn.after", async ({ agent, outcome }) => { resume.onTurnEnd(agent, outcome); });
  server.addHook("agent.archive.after", async ({ agent }) => { if (resume.isWaiting(agent.id)) resume.cancel(agent.id); });
  const updates = new AppUpdates({ dir: server.dataDir, remote: { get: (path) => link.raw(path) } });
  server.handle(getUpdate, async ({ kind }) => ({ latest: await updates.latest(kind) }));
  server.handle(getUpdatePart, ({ kind, build, offset }) => updates.part(build, offset, kind));
  server.handle(getWork, async (input) => ({ resume: resume.view(), jobs: schedule.list(), places: input.places ? await places() : [], startup: await startup.read() }));
  server.handle(workAct, async (a) => {
    switch (a.type) {
      case "startup": await startup.set(a.on); changed(); return {};
      case "autoResume": resume.setEnabled(a.enabled); return {};
      case "resumeNow": await resume.runNow(a.agentId); return {};
      case "resumeCancel": resume.cancel(a.agentId); return {};
      case "saveJob": return { id: schedule.saveJob(a.job) };
      case "enableJob": schedule.enable(a.id, a.enabled); return {};
      case "runJob": schedule.run(a.id); return {};
      case "deleteJob": schedule.remove(a.id); return {};
    }
  });
  server.handle(workChanges, (_, { push }) => {
    const fn = () => { void push({ at: Date.now() }); };
    watchers.add(fn);
    return () => { watchers.delete(fn); };
  });

  link.start();
  resume.start();
  schedule.start();
  return () => { link.stop(); resume.stop(); schedule.stop(); };
}
