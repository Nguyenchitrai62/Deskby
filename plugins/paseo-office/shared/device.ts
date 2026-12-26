import { defineSettings } from "@getpaseo/plugin";
import { z } from "zod";

/** Nhớ trên từng thiết bị: đã đổi menu sang danh sách chat một lần chưa. Chủ đổi lại thì không ép nữa. */
export const deviceSettings = defineSettings({ id: "thiet-bi", scope: "device", version: 1, schema: z.object({ chatMenuShown: z.boolean().default(false), pairHidden: z.boolean().default(false) }) });
