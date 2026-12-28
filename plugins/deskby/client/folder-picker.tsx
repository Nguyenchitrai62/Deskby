import { useRpc } from "@getpaseo/plugin/client";
import { Icon, Modal, ScrollView } from "@getpaseo/plugin/client/ui";
import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { Pressable, View } from "react-native";
import { listFolder } from "../shared/work";
import { tr } from "../shared/text.ts";
import { Button, Field, IconButton, T, messageOf, type Theme } from "./ui";

export const nameOf = (path: string) => path.replace(/[\\/]+$/, "").split(/[\\/]/).at(-1) || path;

function Row({ theme, icon, name, note, onPress }: { theme: Theme; icon: string; name: string; note?: string; onPress(): void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={name} onPress={onPress}
      style={({ pressed }) => ({ flexDirection: "row", alignItems: "center", gap: 10, minHeight: 42, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 10, backgroundColor: pressed ? theme.colors.surface2 : "transparent" })}>
      <Icon name={icon} size={18} color={theme.colors.foregroundMuted} />
      <View style={{ flex: 1 }}>
        <T theme={theme} size={14} numberOfLines={1}>{name}</T>
        {note ? <T theme={theme} tone="muted" size={12} numberOfLines={1}>{note}</T> : null}
      </View>
    </Pressable>
  );
}

/**
 * Chọn folder trên máy tính bằng cách bấm, dùng được cả từ điện thoại. Một ô vừa lọc tên vừa nhận đường dẫn dán vào.
 * `within`: chỉ đi trong folder này và chọn được cả file.
 */
export function FolderBrowser({ theme, start = "", within, busy, action, onPick }: { theme: Theme; start?: string; within?: string; busy?: boolean; action?: string; onPick(path: string): void }) {
  const [path, setPath] = useState(within ?? start);
  const [text, setText] = useState("");
  const list = useRpc(listFolder);
  const { data, error, isFetching } = useQuery({ queryKey: ["folder", path, !!within], queryFn: () => list({ path, files: !!within }), placeholderData: keepPreviousData, gcTime: 0, retry: false });
  const go = (next: string) => { setPath(next); setText(""); };
  const isPath = !within && /[\\/]/.test(text);
  useEffect(() => {
    if (!isPath) return;
    const timer = setTimeout(() => setPath(text), 350);
    return () => clearTimeout(timer);
  }, [isPath, text]);
  const wanted = isPath ? "" : text.trim().toLowerCase();
  const match = (e: { name: string }) => e.name.toLowerCase().includes(wanted);
  const here = error ? "" : data?.path ?? "";
  const folders = data?.folders.filter(match) ?? [], files = data?.files.filter(match) ?? [];
  const recent = here ? [] : data?.recent.filter((p) => match({ name: nameOf(p) })) ?? [];
  const atTop = !here || (!!within && nameOf(here) === nameOf(within) && here.length <= within.length);
  return (
    <View style={{ gap: 10 }}>
      <Field theme={theme} label={within ? tr`Tìm trong folder` : tr`Tìm, hoặc dán đường dẫn`} value={text} onChangeText={setText} onSubmitEditing={() => { if (isPath) setPath(text); else if (folders.length === 1) go(folders[0]!.path); }} />
      <View style={{ borderWidth: 1, borderColor: theme.colors.border, borderRadius: 12, overflow: "hidden" }}>
        {here ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingRight: 12, borderBottomWidth: 1, borderColor: theme.colors.border, backgroundColor: theme.colors.surface1 }}>
            <IconButton theme={theme} icon="ArrowLeft" label={tr`Lên một cấp`} disabled={atTop && !!within} onPress={() => go(data?.parent ?? "")} />
            <T theme={theme} size={13} numberOfLines={1} ellipsizeMode="head" style={{ flex: 1 }}>{here}</T>
          </View>
        ) : null}
        <ScrollView style={{ height: 260 }} contentContainerStyle={{ padding: 6 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
          {error ? <T theme={theme} tone="danger" size={13} accessibilityRole="alert" style={{ padding: 8 }}>{messageOf(error)}</T> : <>
            {recent.length ? <T theme={theme} tone="muted" size={12} style={{ padding: 6 }}>{tr`Dự án gần đây, chạm là chọn`}</T> : null}
            {recent.map((p) => <Row key={p} theme={theme} icon="FolderGit2" name={nameOf(p)} note={p} onPress={() => onPick(p)} />)}
            {!here && data ? <T theme={theme} tone="muted" size={12} style={{ padding: 6 }}>{tr`Trên máy tính`}</T> : null}
            {folders.map((e) => <Row key={e.path} theme={theme} icon={here ? "Folder" : e.path.length > 3 ? "House" : "HardDrive"} name={e.name} onPress={() => go(e.path)} />)}
            {files.map((e) => <Row key={e.path} theme={theme} icon="File" name={e.name} onPress={() => onPick(e.path)} />)}
            {data && !isFetching && !folders.length && !files.length && !recent.length ? <T theme={theme} tone="muted" size={13} style={{ padding: 8 }}>{wanted ? tr`Không có tên nào khớp` : tr`Không có folder con`}</T> : null}
          </>}
        </ScrollView>
      </View>
      <Button theme={theme} kind="primary" label={here && !(atTop && within) ? `${action ?? tr`Chọn`}: ${nameOf(here)}` : action ?? tr`Chọn`} disabled={busy || !here || (atTop && !!within)} onPress={() => onPick(here)} />
    </View>
  );
}

export function FolderModal({ theme, title, open, onClose, onPick, ...browser }: { theme: Theme; title: string; open: boolean; onClose(): void; start?: string; within?: string; onPick(path: string): void }) {
  return (
    <Modal title={title} open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <Modal.Content>{open ? <FolderBrowser theme={theme} {...browser} onPick={(path) => { onClose(); onPick(path); }} /> : null}</Modal.Content>
    </Modal>
  );
}
