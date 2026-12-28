import { useNarrow } from "./use-narrow";
import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { deskbyApp } from "./app-update";
import { Icon, Markdown, Modal, ScrollView, useToast } from "@getpaseo/plugin/client/ui";
import { useEffect, useMemo, useState } from "react";
import { ActivityIndicator, Pressable, View } from "react-native";
import { WORKDAYS, describeRule, parseRule } from "../shared/rule";
import type { Job, Place, Rule, Run } from "../shared/work";
import { useKeyboardSpace } from "./keyboard";
import { Button, Card, Chip, ContentSheet, Field, IconButton, T, Toggle, clock, dayName, messageOf, paneFrame, shortTime, type Theme } from "./ui";
import { FolderBrowser, nameOf } from "./folder-picker";
import { StartupToggle } from "./settings";
import { useWork } from "./work-data";
import { tr, trText } from "../shared/text.ts";
import { contentSurface, pageColor } from "./look";

type Act = ReturnType<typeof useWork>["act"];
const MORNING: Rule = { type: "at", hour: 8, minute: 30, days: [] };
const PRESETS: { label: string; rule: Rule }[] = [
  { get label() { return tr`Mỗi sáng`; }, rule: MORNING },
  { get label() { return tr`Sáng ngày làm việc`; }, rule: { type: "at", hour: 8, minute: 30, days: WORKDAYS } },
  { get label() { return tr`Mỗi tối`; }, rule: { type: "at", hour: 20, minute: 0, days: [] } },
  { get label() { return tr`Sáng thứ 2`; }, rule: { type: "at", hour: 8, minute: 30, days: [1] } },
  { get label() { return tr`Mỗi giờ`; }, rule: { type: "every", minutes: 60 } },
];
const examples = () => [tr`Mỗi sáng 8h30 xem log train đêm qua, có lỗi thì báo nguyên nhân`, tr`Cứ 2 tiếng kiểm tra server web còn chạy không`, tr`Thứ 6 lúc 17h tóm tắt việc đã làm trong tuần`];
const placeName = (p: Pick<Place, "place" | "provider">) => `${p.place}, ${p.provider.split("/").at(-1)}`;
const whenNext = (ms: number) => { const day = dayName(ms); return day === tr`Hôm nay` ? tr`${clock(ms)} hôm nay` : dayName(ms - 864e5) === tr`Hôm nay` ? tr`${clock(ms)} ngày mai` : tr`${clock(ms)} ngày ${day}`; };

const LOOK: Record<Run["status"], { icon: string; tone: "statusSuccess" | "statusWarning" | "statusDanger" | "foregroundMuted"; label: string }> = {
  running: { icon: "Loader", tone: "foregroundMuted", get label() { return tr`Đang chạy`; } }, waiting: { icon: "Clock", tone: "statusWarning", get label() { return tr`Chờ hạn mức`; } }, done: { icon: "CircleCheck", tone: "statusSuccess", get label() { return tr`Xong`; } },
  quiet: { icon: "CircleCheck", tone: "foregroundMuted", get label() { return tr`Không có gì mới`; } }, failed: { icon: "CircleAlert", tone: "statusDanger", get label() { return tr`Lỗi`; } }, asking: { icon: "Hand", tone: "statusWarning", get label() { return tr`Cần bạn`; } },
};

/** Viết một câu là đủ: giờ giấc đọc từ câu, dự án và agent lấy theo chat gần nhất. */
function JobEditor({ theme, job, places, open, onClose, act, onSaved }: { theme: Theme; job: Job | null; places: Place[]; open: boolean; onClose(): void; act: Act; onSaved(id: string): void }) {
  const [prompt, setPrompt] = useState(job?.prompt ?? "");
  const [picked, setPicked] = useState<Rule | null>(job?.rule ?? null);
  const [time, setTime] = useState("");
  const [placeIndex, setPlaceIndex] = useState(0);
  const [other, setOther] = useState("");
  const [picking, setPicking] = useState(false);
  const [sameChat, setSameChat] = useState(job?.sameChat ?? true);
  const [quiet, setQuiet] = useState(job?.quiet ?? false);
  const [more, setMore] = useState(!!job);
  const [state, setState] = useState({ busy: false, error: "" });
  const all = useMemo(() => {
    const own = job && { cwd: job.cwd, place: job.place, provider: job.provider, modeId: job.modeId };
    const known = own ? [own, ...places.filter((p) => p.cwd !== own.cwd || p.provider !== own.provider)] : places;
    return other && known[0] ? [{ ...known[0], cwd: other, place: nameOf(other) }, ...known] : known;
  }, [job, places, other]);
  const heard = useMemo(() => parseRule(prompt), [prompt]);
  const base = picked ?? heard ?? MORNING;
  const typed = /^\s*(\d{1,2})(?:[:h.](\d{2})?)?\s*$/.exec(time);
  const badTime = !!time.trim() && (!typed || Number(typed[1]) > 23 || Number(typed[2] ?? 0) > 59);
  const rule: Rule = typed && !badTime && base.type === "at" ? { ...base, hour: Number(typed[1]), minute: Number(typed[2] ?? 0) } : base;
  const place = all[placeIndex];
  const save = async () => {
    if (!place) return;
    setState({ busy: true, error: "" });
    try {
      const { id } = await act({ type: "saveJob", job: { id: job?.id ?? null, title: job && job.prompt === prompt.trim() ? job.title : "", prompt, rule, ...place, sameChat, quiet } });
      onClose();
      onSaved(id!);
    } catch (e) { setState({ busy: false, error: messageOf(e) }); }
  };
  return (
    <Modal title={job ? tr`Sửa lịch` : tr`Lịch mới`} open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Modal.Content>
        <Field theme={theme} label={tr`Bạn muốn agent làm gì, khi nào?`} multiline autoCapitalize="sentences" placeholder={examples()[0]} value={prompt} onChangeText={setPrompt} />
        {prompt || job ? null : <View style={{ gap: 6 }}>{examples().slice(1).map((x) => <Pressable key={x} accessibilityRole="button" onPress={() => setPrompt(x)}><T theme={theme} tone="muted" size={13}>{tr`Ví dụ: `}{x}</T></Pressable>)}</View>}
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}><Icon name="Clock" size={17} color={theme.colors.statusSuccess} /><View style={{ flex: 1 }}><T theme={theme} bold>{describeRule(rule)}</T>{place ? <T theme={theme} tone="muted" size={13} numberOfLines={1}>{placeName(place)}</T> : null}</View></View>
        {all.length ? null : <T theme={theme} tone="danger" size={13}>{tr`Hãy thêm một dự án trước, để lịch biết làm ở đâu.`}</T>}
        {state.error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert">{state.error}</T> : null}
        <Button theme={theme} kind="primary" label={job ? tr`Lưu` : tr`Tạo lịch`} disabled={!prompt.trim() || badTime || !place || state.busy} onPress={() => { void save(); }} />
        {more ? <>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          {PRESETS.map((p) => <Chip key={describeRule(p.rule)} theme={theme} label={p.label} active={!!picked && describeRule(picked) === describeRule(p.rule)} onPress={() => { setPicked(p.rule); setTime(""); }} />)}
        </View>
        {base.type === "at" ? <Field theme={theme} label={tr`Giờ khác`} placeholder="8:30" keyboardType="numbers-and-punctuation" hint={badTime ? tr`Gõ kiểu 8:30 hoặc 17` : undefined} value={time} onChangeText={setTime} /> : null}
        <T theme={theme} bold size={14}>{tr`Làm ở đâu`}</T>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{all.map((p, i) => <Chip key={`${p.cwd}|${p.provider}`} theme={theme} label={placeName(p)} active={i === placeIndex} onPress={() => setPlaceIndex(i)} />)}{all.length ? <Chip theme={theme} icon="FolderOpen" label={tr`Folder khác`} onPress={() => setPicking(!picking)} /> : null}</View>
        {picking ? <FolderBrowser theme={theme} onPick={(path) => { setOther(path); setPlaceIndex(0); setPicking(false); }} /> : null}
        <Toggle theme={theme} label={tr`Nhớ các lần trước`} hint={sameChat ? tr`Chạy nối tiếp trong một chat riêng của lịch này` : tr`Mỗi lần là một chat mới`} value={sameChat} onChange={setSameChat} />
        <Toggle theme={theme} label={tr`Chỉ báo khi có chuyện`} hint={tr`Không có gì đáng chú ý thì im lặng`} value={quiet} onChange={setQuiet} />
        </> : <Button theme={theme} icon="SlidersHorizontal" label={tr`Đổi giờ, nơi làm, cách báo`} onPress={() => setMore(true)} />}
      </Modal.Content>
    </Modal>
  );
}

function JobRow({ theme, job, active, onPress }: { theme: Theme; job: Job; active: boolean; onPress(): void }) {
  const last = job.runs[0];
  const look = last && LOOK[last.status];
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={tr`Lịch ${job.title}`} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 11, borderRadius: 14, opacity: job.enabled ? 1 : 0.55, backgroundColor: active || pressed ? theme.colors.surface2 : "transparent" })}>
      {last?.status === "running" ? <ActivityIndicator size="small" color={theme.colors.foregroundMuted} /> : <Icon name={look?.icon ?? "CalendarClock"} size={20} color={theme.colors[look?.tone ?? "foregroundMuted"]} />}
      <View style={{ flex: 1, gap: 1 }}>
        <T theme={theme} bold numberOfLines={1}>{job.title}</T>
        <T theme={theme} tone="muted" size={13} numberOfLines={1}>{last ? `${shortTime(last.at)}: ${last.text.replace(/[*_`#>]/g, "").replace(/\s+/g, " ").trim() || look!.label}` : describeRule(job.rule)}</T>
        <T theme={theme} tone="muted" size={12} numberOfLines={1}>{!job.enabled ? tr`Đang tắt` : job.nextAt ? tr`Lần tới ${whenNext(job.nextAt)}` : ""}</T>
      </View>
    </Pressable>
  );
}

function JobDetail({ theme, job, act, onEdit, onBack, openChat }: { theme: Theme; job: Job; act: Act; onEdit(): void; onBack?: () => void; openChat?: (agentId: string) => void }) {
  const [opened, setOpened] = useState<number | null>(null);
  const [asked, setAsked] = useState(false);
  const toast = useToast();
  const run = (work: Promise<unknown>) => { work.catch((e) => toast.error(messageOf(e))); };
  const busy = job.runs.some((r) => r.status === "running" || r.status === "waiting");
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: "row", alignItems: "center", paddingHorizontal: 6, minHeight: 52, borderBottomWidth: 1, borderColor: theme.colors.border }}>
        {onBack ? <IconButton theme={theme} icon={deskbyApp ? "ArrowLeft" : "List"} label={tr`Các lịch`} onPress={onBack} /> : <View style={{ width: 10 }} />}
        <View style={{ flex: 1 }}><T theme={theme} bold numberOfLines={1}>{job.title}</T><T theme={theme} tone="muted" size={12} numberOfLines={1}>{describeRule(job.rule)}</T></View>
        <IconButton theme={theme} icon="Play" label={tr`Chạy ngay`} disabled={busy} onPress={() => run(act({ type: "runJob", id: job.id }))} />
        <IconButton theme={theme} icon="Pencil" label={tr`Sửa lịch`} onPress={onEdit} />
      </View>
      <ScrollView contentContainerStyle={{ padding: 14, gap: 12, maxWidth: 760, width: "100%", alignSelf: "center" }}>
        <Card theme={theme}>
          <Toggle theme={theme} label={job.enabled ? tr`Đang bật` : tr`Đang tắt`} hint={job.enabled && job.nextAt ? tr`Lần tới ${whenNext(job.nextAt)}` : undefined} value={job.enabled} onChange={(enabled) => run(act({ type: "enableJob", id: job.id, enabled }))} />
          <T theme={theme} tone="muted" size={13}>{job.prompt}</T>
          <T theme={theme} tone="muted" size={12}>{placeName(job)}. {job.sameChat ? tr`Nhớ các lần trước.` : tr`Mỗi lần một chat mới.`}{job.quiet ? tr` Chỉ báo khi có chuyện.` : ""}</T>
        </Card>
        {job.runs.length ? null : <T theme={theme} tone="muted">{tr`Chưa chạy lần nào. Bấm nút chạy ở trên để thử ngay.`}</T>}
        {job.runs.map((r, i) => {
          const look = LOOK[r.status];
          const full = opened === null ? i === 0 : opened === r.at;
          return (
            <Card key={r.at} theme={theme} accent={r.status === "asking"}>
              <Pressable accessibilityRole="button" accessibilityLabel={tr`Lần chạy ${shortTime(r.at)}`} onPress={() => setOpened(full ? -1 : r.at)} style={{ flexDirection: "row", alignItems: "center", gap: 8, minHeight: 28 }}>
                {r.status === "running" ? <ActivityIndicator size="small" color={theme.colors.foregroundMuted} /> : <Icon name={look.icon} size={17} color={theme.colors[look.tone]} />}
                <T theme={theme} bold size={14} style={{ flex: 1 }}>{dayName(r.at)} {clock(r.at)}</T>
                <T theme={theme} tone="muted" size={12}>{look.label}{r.ms ? `, ${r.ms < 60000 ? tr`${Math.max(1, Math.round(r.ms / 1000))} giây` : tr`${Math.round(r.ms / 60000)} phút`}` : ""}</T>
              </Pressable>
              {full && r.text ? <Markdown>{trText(r.text)}</Markdown> : r.text ? <T theme={theme} tone="muted" size={13} numberOfLines={2}>{trText(r.text).replace(/[*_`#>]/g, "")}</T> : null}
              {full && r.agentId && openChat ? <View style={{ flexDirection: "row" }}><Button theme={theme} icon="MessageCircle" label={tr`Mở chat để hỏi thêm`} onPress={() => openChat(r.agentId!)} /></View> : null}
            </Card>
          );
        })}
        <Button theme={theme} kind="danger" icon="Trash2" label={asked ? tr`Bấm lần nữa để xoá lịch` : tr`Xoá lịch này`} onPress={() => { if (!asked) { setAsked(true); return; } run(act({ type: "deleteJob", id: job.id }).then(() => onBack?.())); }} />
      </ScrollView>
    </View>
  );
}

export function ScheduleScreen({ theme, host, layout, params, openScreen, navigation }: PluginScreenProps) {
  const { narrow, onLayout } = useNarrow(layout.compact);
  const { view, error, act } = useWork(host.id, true);
  const [editing, setEditing] = useState<{ job: Job | null; key: number } | null>(null);
  const { frame, space } = useKeyboardSpace();
  const go = (next: Record<string, string>) => openScreen({ screenId: "lich", params: next });
  const openChat = navigation ? (agentId: string) => navigation.openAgent({ agentId, serverId: host.id }) : undefined;
  const toast = useToast();
  // Màn rộng thì mở sẵn lịch sắp chạy nhất, khỏi để nửa màn trống.
  const next = narrow || params.job ? undefined : view?.jobs.reduce<Job | undefined>((best, j) => (!best || Number(j.enabled) > Number(best.enabled) || (j.enabled === best.enabled && (j.nextAt ?? Infinity) < (best.nextAt ?? Infinity)) ? j : best), undefined);
  useEffect(() => { if (next) go({ job: next.id, name: next.title }); }, [next?.id]);
  if (!view) return <View style={{ flex: 1, padding: 20, backgroundColor: contentSurface(theme.colors.surface0) }}><T theme={theme} tone={error ? "danger" : "muted"}>{error ? messageOf(error) : tr`Đang mở...`}</T></View>;
  const job = view.jobs.find((j) => j.id === params.job);
  const waits = Object.entries(view.resume.waiting);
  const single = !view.jobs.length;
  const listItems = (
    <>
      {view.jobs.length ? (
        <View style={{ flexDirection: "row", alignItems: "center", paddingLeft: 12, minHeight: 48 }}>
          <T theme={theme} tone="muted" size={13} style={{ flex: 1 }}>{view.jobs.filter((j) => j.enabled).length}{tr` lịch đang bật`}</T>
          <IconButton theme={theme} icon="Plus" label={tr`Lịch mới`} onPress={() => setEditing({ job: null, key: Date.now() })} />
        </View>
      ) : null}
      {waits.length ? <T theme={theme} tone="muted" bold size={12} style={{ paddingHorizontal: 12, paddingTop: 4 }}>{tr`Chờ hạn mức mở lại`}</T> : null}
      {waits.map(([id, w]) => (
        <View key={id} style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 8 }}>
          <Icon name="Clock" size={20} color={theme.colors.statusWarning} />
          <Pressable accessibilityRole="button" accessibilityLabel={tr`Mở ${w.title}`} disabled={!openChat} onPress={() => openChat?.(id)} style={{ flex: 1 }}>
            <T theme={theme} bold numberOfLines={1}>{w.title}</T>
            <T theme={theme} tone="muted" size={13}>{tr`Tự chạy tiếp lúc `}{whenNext(w.at)}</T>
          </Pressable>
          <IconButton theme={theme} icon="Play" label={tr`Chạy ngay`} onPress={() => { act({ type: "resumeNow", agentId: id }).catch((e) => toast.error(messageOf(e))); }} />
          <IconButton theme={theme} icon="X" label={tr`Thôi, đừng tự chạy`} onPress={() => { void act({ type: "resumeCancel", agentId: id }); }} />
        </View>
      ))}
      {view.jobs.length ? null : (
        <Card theme={theme}>
          <View style={{ alignItems: "center", gap: 10, paddingVertical: 24, paddingHorizontal: 12 }}>
            <Icon name="CalendarClock" size={32} color={theme.colors.accent} />
            <T theme={theme} bold size={18}>{tr`Giao việc theo giờ`}</T>
            <T theme={theme} tone="muted" style={{ textAlign: "center" }}>{tr`Viết một câu, agent tự làm đúng giờ và để kết quả ở đây.`}</T>
            <Button theme={theme} kind="primary" icon="Plus" label={tr`Tạo lịch đầu tiên`} onPress={() => setEditing({ job: null, key: Date.now() })} />
          </View>
        </Card>
      )}
      {[...view.jobs].sort((a, b) => Number(b.enabled) - Number(a.enabled) || (a.nextAt ?? 0) - (b.nextAt ?? 0)).map((j) => <JobRow key={j.id} theme={theme} job={j} active={j.id === job?.id} onPress={() => go({ job: j.id, name: j.title })} />)}
      <View style={{ paddingHorizontal: single ? 0 : 4, paddingTop: single ? 0 : 16 }}><Card theme={theme}>
        <Toggle theme={theme} label={tr`Tự chạy tiếp khi hết hạn mức`} hint={tr`Áp dụng cho mọi chat trên máy này`} value={view.resume.enabled} onChange={(enabled) => { void act({ type: "autoResume", enabled }); }} />
        <StartupToggle theme={theme} hostId={host.id} />
      </Card></View>
    </>
  );
  const list = (
    <ScrollView style={{ flex: 1 }} contentContainerStyle={single ? { padding: 14, paddingBottom: 32, maxWidth: 760, width: "100%", alignSelf: "center" } : { padding: 8, paddingBottom: 24, gap: 2 }}>
      {single ? <ContentSheet theme={theme} compact={narrow} gap={14}>{listItems}</ContentSheet> : listItems}
    </ScrollView>
  );
  const detail = job ? <JobDetail key={job.id} theme={theme} job={job} act={act} openChat={openChat} onEdit={() => setEditing({ job, key: Date.now() })} onBack={narrow ? () => go({}) : undefined} /> : null;
  const detailFrame = paneFrame(theme, narrow);
  const emptyWide = single && !narrow;
  return (
    <View ref={frame} collapsable={false} style={{ flex: 1, flexDirection: "row", backgroundColor: pageColor(theme.colors.surface0), paddingBottom: space }}>
      {(narrow || single) && detail ? null : (
        <View style={narrow || single ? { flex: 1, backgroundColor: emptyWide ? "transparent" : contentSurface(theme.colors.surface0) } : { width: 300, borderRightWidth: 1, borderColor: theme.colors.border, backgroundColor: contentSurface(theme.colors.surface0) }}>
          {list}
        </View>
      )}
      {detail ? (
        <View style={detailFrame.outer}>
          <View style={detailFrame.inner}>{detail}</View>
        </View>
      ) : null}
      {editing ? <JobEditor key={editing.key} theme={theme} job={editing.job} places={view.places} open onClose={() => setEditing(null)} act={act} onSaved={(id) => go({ job: id })} /> : null}
    </View>
  );
}
