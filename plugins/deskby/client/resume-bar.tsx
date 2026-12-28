import type { PluginChatFooterItemProps } from "@getpaseo/plugin/client";
import { useAgents } from "@getpaseo/plugin/client";
import { Icon, useToast } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import { Button, Card, T, clock, dayName, messageOf } from "./ui";
import { useWork } from "./work-data";
import { tr } from "../shared/text.ts";

const when = (ms: number) => (dayName(ms) === tr`Hôm nay` ? clock(ms) : tr`${clock(ms)} ngày ${dayName(ms)}`);

/** Nằm cuối chat bị dừng vì hết hạn mức: báo giờ chạy tiếp, cho chạy ngay hoặc thôi. */
export function ResumeBar({ theme, host, agentId }: PluginChatFooterItemProps) {
  const { view, act } = useWork(host.id);
  const toast = useToast();
  const wait = view?.resume.waiting[agentId];
  const running = useAgents({ hosts: [host.id], where: (a) => a.id === agentId && a.status === "running" }).length > 0;
  if (!wait || running) return null;
  const run = (type: "resumeNow" | "resumeCancel") => { act({ type, agentId }).catch((e) => toast.error(messageOf(e))); };
  return (
    <View style={{ paddingVertical: 8 }}>
      <Card theme={theme} accent>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
          <Icon name="Clock" size={18} color={theme.colors.statusWarning} />
          <View style={{ flex: 1 }}>
            <T theme={theme} bold size={14}>{wait.exact ? tr`Tự chạy tiếp lúc ${when(wait.at)}` : tr`Tự chạy tiếp khi hạn mức mở lại`}</T>
            <T theme={theme} tone="muted" size={13}>{wait.exact ? tr`Hết hạn mức, bạn không cần làm gì` : tr`Không rõ giờ mở lại, thử lần tới lúc ${when(wait.at)}`}</T>
          </View>
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
          <Button theme={theme} icon="Play" label={tr`Chạy ngay`} onPress={() => run("resumeNow")} />
          <Button theme={theme} label={tr`Thôi, đừng tự chạy`} onPress={() => run("resumeCancel")} />
        </View>
      </Card>
    </View>
  );
}
