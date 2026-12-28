import AsyncStorage from "@react-native-async-storage/async-storage";
import type { ReturnPoint } from "./model";

// Lưu xuống máy vì Android hay tắt hẳn app khi đang ẩn.
const KEY = "@deskby:return-points";
const MAX_CHATS = 200;

let points: Map<string, ReturnPoint> | null = null;
let loading: Promise<Map<string, ReturnPoint>> | null = null;

function load(): Promise<Map<string, ReturnPoint>> {
  loading ??= AsyncStorage.getItem(KEY)
    .then((text) => new Map<string, ReturnPoint>(text ? JSON.parse(text) : []))
    .catch(() => new Map<string, ReturnPoint>())
    .then((loaded) => {
      // Điểm vừa lưu trong lúc đang đọc file thì mới hơn.
      for (const [key, point] of points ?? []) loaded.set(key, point);
      points = loaded;
      return loaded;
    });
  return loading;
}

export async function readReturnPoint(chatKey: string): Promise<ReturnPoint | null> {
  return (await load()).get(chatKey) ?? null;
}

export function saveReturnPoint(chatKey: string, point: ReturnPoint): void {
  points ??= new Map();
  points.delete(chatKey);
  points.set(chatKey, point);
  void load().then((all) => {
    const recent = [...all].slice(-MAX_CHATS);
    return AsyncStorage.setItem(KEY, JSON.stringify(recent)).catch(() => undefined);
  });
}
