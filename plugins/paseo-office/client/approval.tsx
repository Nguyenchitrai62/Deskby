import type { PluginAgentSnapshot } from "@getpaseo/plugin";
import { usePaseo } from "@getpaseo/plugin/client";
import { useToast } from "@getpaseo/plugin/client/ui";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { View } from "react-native";
import { Button, T, messageOf, type Theme } from "./ui";
import { tr } from "../shared/text.ts";

const LONGEST = 280;

/** Duyệt ngay trong danh sách chat. Thứ gì không hiện được trọn vẹn ở đây thì bắt mở chat ra xem, không cho duyệt mù. */
export function Approval({ theme, agent }: { theme: Theme; agent: PluginAgentSnapshot }) {
  const paseo = usePaseo();
  const toast = useToast();
  const [answered, setAnswered] = useState("");
  const { data: request } = useQuery({
    queryKey: ["approval", agent.hostId, agent.id, agent.updatedAt], placeholderData: (old) => old,
    queryFn: async () => (await paseo.agents.ref(agent.ref).refresh())?.agent.pendingPermissions[0] ?? null,
  });
  if (!request || answered === request.id) return null;
  const d = request.detail;
  const what = d?.type === "shell" ? d.command : d && "filePath" in d ? d.filePath : (request.description ?? "");
  const title = request.title ?? request.name;
  const hidden = (d?.type === "edit" && !!(d.newString || d.oldString || d.unifiedDiff)) || (d?.type === "write" && !!d.content);
  const simple = (request.kind === "tool" || request.kind === "mode") && what.length <= LONGEST && (!!what || !!request.title) && !hidden;
  const actions = request.actions?.length ? request.actions : [{ id: "", label: tr`Cho phép`, behavior: "allow" as const }, { id: "", label: tr`Từ chối`, behavior: "deny" as const }];
  const answer = (a: (typeof actions)[number]) => {
    setAnswered(request.id);
    const pick = a.id ? { selectedActionId: a.id } : {};
    paseo.agents.ref(agent.ref).respondToPermission({ requestId: request.id, response: a.behavior === "allow" ? { behavior: "allow", ...pick } : { behavior: "deny", ...pick, message: tr`Chủ từ chối` } })
      .catch((e: unknown) => { setAnswered(""); toast.error(messageOf(e)); });
  };
  return (
    <View style={{ marginLeft: 42, marginRight: 12, marginBottom: 8, gap: 8 }}>
      <T theme={theme} size={13}>{title}</T>
      {what && what !== title ? <T theme={theme} tone="muted" size={12} numberOfLines={simple ? undefined : 3} style={d?.type === "shell" ? { fontFamily: "monospace" } : undefined}>{what}</T> : null}
      {simple ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>{actions.map((a) => <Button key={a.id || a.label} theme={theme} kind={a.behavior === "deny" ? "danger" : "plain"} label={a.label} onPress={() => answer(a)} />)}</View>
        : <T theme={theme} tone="muted" size={12}>{tr`Mở chat để xem đủ rồi quyết`}</T>}
    </View>
  );
}
