import type { PluginScreenProps } from "@getpaseo/plugin/client";
import { Icon, TextInput } from "@getpaseo/plugin/client/ui";
import { useRef, useState, type ComponentProps, type ReactNode } from "react";
import { Platform, Pressable, Switch, Text, View, type TextProps } from "react-native";
import { tr, trText } from "../shared/text.ts";
import { useReveal } from "./keyboard";
import { contentSurface, hasScene, pageColor } from "./look";

export type Theme = PluginScreenProps["theme"];

// Phông mặc định của một số máy Android thiếu chữ có dấu tiếng Việt nên các chữ đó bị mảnh hơn; "sans-serif" là phông gốc của Android, có đủ dấu.
export const FONT = Platform.OS === "android" ? { fontFamily: "sans-serif" } : null;

/** Chữ dùng ở mọi nơi. `tone`: mờ, đỏ, hoặc màu nhấn; `bold`: tên và tiêu đề. */
export function T({ theme, tone, bold, size = 15, style, ...rest }: { theme: Theme; tone?: "muted" | "danger" | "accent"; bold?: boolean; size?: number } & TextProps) {
  const color = tone === "muted" ? theme.colors.foregroundMuted : tone === "danger" ? theme.colors.statusDanger : tone === "accent" ? theme.colors.statusSuccess : theme.colors.foreground;
  return <Text {...rest} style={[FONT, { color, fontSize: size, lineHeight: Math.round(size * 1.42), fontWeight: bold ? "700" : "400" }, style]} />;
}

export function Button({ theme, label, icon, onPress, kind = "plain", disabled, grow, small }: { theme: Theme; label: string; icon?: string; onPress(): void; kind?: "primary" | "plain" | "danger"; disabled?: boolean; grow?: boolean; small?: boolean }) {
  const color = kind === "primary" ? theme.colors.accentForeground : kind === "danger" ? theme.colors.statusDanger : theme.colors.foreground;
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={small ? 6 : undefined}
      style={({ pressed }) => ({
        minHeight: small ? 32 : 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: small ? 6 : 8, paddingHorizontal: small ? 12 : 16, borderRadius: small ? 10 : 12, opacity: disabled ? 0.45 : pressed ? 0.75 : 1, ...(grow && { flexGrow: 1 }),
        backgroundColor: kind === "primary" ? theme.colors.accent : theme.colors.surface2, borderWidth: 1, borderColor: kind === "primary" ? "transparent" : theme.colors.border,
      })}
    >
      {icon ? <Icon name={icon} size={small ? 14 : 17} color={color} /> : null}
      <T theme={theme} bold size={small ? 13 : 14} style={{ color }}>{label}</T>
    </Pressable>
  );
}

export function Chip({ theme, label, icon, active, role = "button", onPress }: { theme: Theme; label: string; icon?: string; active?: boolean; role?: "button" | "radio" | "checkbox"; onPress(): void }) {
  const color = active ? theme.colors.accentForeground : theme.colors.foreground;
  return (
    <Pressable accessibilityRole={role} accessibilityLabel={label} accessibilityState={role === "button" ? { selected: active } : { checked: active }} onPress={onPress}
      style={({ pressed }) => ({ minHeight: 36, flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 14, borderRadius: 18, borderWidth: 1, opacity: pressed ? 0.7 : 1, borderColor: active ? theme.colors.accent : theme.colors.border, backgroundColor: active ? theme.colors.accent : theme.colors.surface1 })}>
      {icon ? <Icon name={icon} size={15} color={color} /> : null}
      <T theme={theme} size={13} style={{ color }}>{label}</T>
    </Pressable>
  );
}

export function IconButton({ theme, icon, label, onPress, active, filled, disabled }: { theme: Theme; icon: string; label: string; onPress(): void; active?: boolean; filled?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} hitSlop={4}
      style={({ pressed }) => ({ width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", opacity: disabled ? 0.4 : 1, backgroundColor: filled ? theme.colors.accent : pressed ? theme.colors.surface2 : "transparent" })}
    >
      <Icon name={icon} size={20} color={filled ? theme.colors.accentForeground : active ? theme.colors.accent : theme.colors.foreground} />
    </Pressable>
  );
}

export function Field({ theme, label, hint, ...input }: { theme: Theme; label: string; hint?: string } & ComponentProps<typeof TextInput>) {
  const box = useRef<View>(null);
  const reveal = useReveal();
  // Mật khẩu gõ trên điện thoại rất dễ sai, nên xem lại được.
  const [shown, setShown] = useState(false);
  const secret = !!input.secureTextEntry;
  return (
    <View ref={box} collapsable={false} style={{ gap: 6 }}>
      <T theme={theme} bold size={14}>{label}</T>
      <View>
      <TextInput
        accessibilityLabel={label} placeholderTextColor={theme.colors.foregroundMuted} autoCapitalize="none" autoCorrect={false} {...input} secureTextEntry={secret && !shown}
        onFocus={(e) => { input.onFocus?.(e); reveal?.(box.current); }}
        onBlur={(e) => { input.onBlur?.(e); reveal?.(null); }}
        style={[FONT, {
          color: theme.colors.foreground, backgroundColor: theme.colors.surface1, borderColor: theme.colors.border, borderWidth: 1, borderRadius: 12, fontSize: 15,
          paddingLeft: 14, paddingRight: secret ? 50 : 14, paddingVertical: 11, minHeight: input.multiline ? 92 : 46, textAlignVertical: input.multiline ? "top" : "center",
        }]}
      />
      {secret ? <View style={{ position: "absolute", right: 2, top: 2 }}><IconButton theme={theme} icon={shown ? "EyeOff" : "Eye"} label={shown ? tr`Ẩn mật khẩu` : tr`Hiện mật khẩu`} onPress={() => setShown(!shown)} /></View> : null}
      </View>
      {hint ? <T theme={theme} tone="muted" size={13}>{hint}</T> : null}
    </View>
  );
}

/** Đường ray lúc tắt phải nhạt hơn hẳn lúc bật, nhất là khi màu nhấn cũng nhạt như trên cảnh nền. */
const faded = (color: string) => (/^#[0-9a-f]{6}$/i.test(color) ? `${color}59` : color);

/** Trên web, núm lúc bật có màu riêng (mặc định xanh ngọc) và không nghe `thumbColor`. */
const WEB_THUMB = (theme: Theme) => (Platform.OS === "web" ? { activeThumbColor: "#fff" } : {});

export function Toggle({ theme, label, hint, value, onChange, disabled }: { theme: Theme; label: string; hint?: string; value: boolean; onChange(next: boolean): void; disabled?: boolean }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, minHeight: 44 }}>
      <View style={{ flex: 1 }}>
        <T theme={theme}>{label}</T>
        {hint ? <T theme={theme} tone="muted" size={13}>{hint}</T> : null}
      </View>
      <Switch accessibilityLabel={label} value={value} disabled={disabled} onValueChange={onChange} trackColor={{ true: theme.colors.accent, false: faded(theme.colors.foregroundMuted) }} thumbColor="#fff" {...WEB_THUMB(theme)} />
    </View>
  );
}

/** `flush`: thẻ chứa các dòng bấm được, dòng tự có lề riêng. */
export function Card({ theme, children, accent, flush }: { theme: Theme; children: ReactNode; accent?: boolean; flush?: boolean }) {
  return <View style={{ backgroundColor: theme.colors.surface1, borderColor: accent ? theme.colors.accent : theme.colors.border, borderWidth: 1, borderRadius: 16, padding: flush ? 6 : 14, gap: flush ? 2 : 10 }}>{children}</View>;
}

/** Nền của màn cuộn: trên điện thoại phủ tấm nền tương phản, trên máy tính giữ trong suốt quanh khung giữa. */
export const scrollPageBackground = (theme: Theme, compact: boolean) =>
  compact ? contentSurface(theme.colors.surface0) : pageColor(theme.colors.surface0);

/** Khung nội dung ở giữa trên màn rộng khi có cảnh nền; nền phẳng và điện thoại giữ gọn không thêm khung thừa. */
export function ContentSheet({ theme, compact, gap = 16, children }: { theme: Theme; compact: boolean; gap?: number; children: ReactNode }) {
  if (compact || !hasScene()) return <View style={{ gap }}>{children}</View>;
  return (
    <View style={{ backgroundColor: contentSurface(theme.colors.surface0), borderColor: theme.colors.border, borderWidth: 1, borderRadius: 20, padding: 18, gap }}>
      {children}
    </View>
  );
}

/** Khung cho nửa chi tiết của màn hai cột (phòng, lịch): nổi bo góc trên cảnh máy tính, phủ gọn trên điện thoại. */
export function paneFrame(theme: Theme, narrow: boolean) {
  const sheet = contentSurface(theme.colors.surface0);
  if (narrow) return { outer: { flex: 1, backgroundColor: sheet }, inner: { flex: 1 } } as const;
  const framed = hasScene();
  return {
    outer: { flex: 1, padding: framed ? 10 : 0 },
    inner: { flex: 1, backgroundColor: sheet, ...(framed && { borderRadius: 18, borderWidth: 1, borderColor: theme.colors.border, overflow: "hidden" as const }) },
  } as const;
}

/** Màu cố định theo tên, để nhìn lướt là biết ai. */
const HUES = ["#B4532A", "#7A5AC2", "#2F7D8C", "#A8446B", "#5B7A2E", "#3C68B5", "#93682A", "#8A4AA0"];
export const hueOf = (id: string) => HUES[[...id].reduce((sum, c) => (sum * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
/** Tên người lấy hai chữ cuối (Văn Bình), tên phòng lấy hai chữ đầu. */
const initials = (name: string, fromStart: boolean) => name.replace(/ #\w+$/, "").trim().split(/\s+/).slice(...(fromStart ? [0, 2] : [-2])).map((w) => w[0]?.toUpperCase() ?? "").join("") || "?";

export function Avatar({ theme, id, name, size = 34, bot, online }: { theme: Theme; id: string; name: string; size?: number; bot?: boolean; online?: boolean }) {
  const dotSize = Math.max(9, Math.round(size * 0.28));
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={{ width: size, height: size, position: "relative" }}>
      <View style={{ width: size, height: size, borderRadius: bot ? size * 0.32 : size / 2, alignItems: "center", justifyContent: "center", backgroundColor: bot ? theme.colors.surface2 : hueOf(id), borderWidth: bot ? 1.5 : 0, borderColor: hueOf(id) }}>
        {bot ? <Icon name="Bot" size={size * 0.56} color={theme.colors.foreground} /> : <Text style={[FONT, { color: "#fff", fontWeight: "700", fontSize: size * 0.38 }]}>{initials(name, id.startsWith("phong-"))}</Text>}
      </View>
      {online && !bot ? (
        <View style={{ position: "absolute", right: -1, bottom: -1, width: dotSize, height: dotSize, borderRadius: dotSize / 2, backgroundColor: theme.colors.statusSuccess, borderWidth: 2, borderColor: theme.colors.surface0 }} />
      ) : null}
    </View>
  );
}

export function Badge({ theme, count, danger }: { theme: Theme; count: number; danger?: boolean }) {
  if (!count) return null;
  return (
    <View accessibilityLabel={tr`${count} mới`} style={{ minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 6, alignItems: "center", justifyContent: "center", backgroundColor: danger ? theme.colors.statusDanger : theme.colors.accent }}>
      <Text style={[FONT, { color: danger ? theme.colors.surface0 : theme.colors.accentForeground, fontSize: 12, fontWeight: "700" }]}>{count > 99 ? "99+" : count}</Text>
    </View>
  );
}

/** Lỗi từ server viết bằng tiếng Việt, dịch theo ngôn ngữ đang chọn. */
/** App bọc câu báo của phần nền bằng chữ kỹ thuật ("Request failed: ... requestType=..."), chỉ giữ câu cho người đọc. */
export const messageOf = (error: unknown) => trText((error instanceof Error ? error.message : String(error)).replace(/^Request failed: /, "").replace(/ requestType=\S+(?: code=\S+)?$/, ""));

const two = (n: number) => String(n).padStart(2, "0");
export const clock = (ms: number) => { const d = new Date(ms); return `${d.getHours()}:${two(d.getMinutes())}`; };
export const dayKey = (ms: number) => new Date(ms).toDateString();
export function dayName(ms: number): string {
  if (dayKey(ms) === dayKey(Date.now())) return tr`Hôm nay`;
  if (dayKey(ms) === dayKey(Date.now() - 864e5)) return tr`Hôm qua`;
  const d = new Date(ms);
  return `${two(d.getDate())}/${two(d.getMonth() + 1)}${d.getFullYear() === new Date().getFullYear() ? "" : `/${d.getFullYear()}`}`;
}
export const shortTime = (ms: number) => (dayKey(ms) === dayKey(Date.now()) ? clock(ms) : dayName(ms));
