// Nhờ Antigravity (agy, đã đăng nhập trên máy) vẽ ảnh nền cho app: node tools/ve-canh.mjs [cảnh-doc cảnh-ngang ...]
// Ảnh về data/canh-ai/<cảnh>-<doc|ngang>.jpg. Có rồi thì bỏ qua, xoá đi để vẽ lại.
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const OUT = fileURLToPath(new URL("../data/canh-ai/", import.meta.url)), BRAIN = join(homedir(), ".gemini", "antigravity-cli", "brain");
const STYLE = "Anime film background art, highly detailed hand-painted look, cinematic light, rich depth, harmonious limited palette. No text, no letters, no watermark, no logo, no border. Keep the centre and lower area calm and low in contrast so interface text stays readable on top.";
export const SCENES = {
  sakura: "A hillside shrine path at dusk above a still lake, a snow-capped mountain beyond, towering cumulus clouds glowing rose and violet, first stars, paper lanterns warmly lit, cherry branches in full bloom framing the upper corners.",
  neon: "A narrow rain-soaked city street at night in a fictional East Asian metropolis, glowing magenta and cyan signs made only of abstract shapes, tangled cables, wet asphalt mirroring the lights, distant skyscrapers dissolving into purple haze, nobody around.",
  aurora: "A vivid green and violet aurora over sharp snowy peaks and a frozen lake, a small wooden cabin with one warm window, dark pine forest framing both sides, countless stars, deep winter night.",
  ocean: "An enormous full moon rising over a calm midnight ocean, a long wooden jetty with a single small lantern leading toward it, glittering moonlight on the water, soft luminous clouds near the horizon, a few shooting stars, deep blue palette.",
  summer: "A bright summer afternoon, a gigantic white cumulonimbus cloud in a saturated blue sky above a seaside town and glittering sea, seen from a grassy hill full of small white flowers bending in the wind, a lone red-roofed bus stop far to one side. Airy, light and cheerful.",
  lofi: "A cozy small room at night seen from inside, rain on a large window with blurred city lights outside, a wooden desk with a warm lamp, books, plants, a steaming mug, a cat asleep on the windowsill, an original adult character with headphones seen from behind at one edge of the frame, relaxed mood, teal and amber palette.",
  halong: "Dawn over Ha Long Bay in Vietnam, towering limestone karst islands fading into layers of golden mist, two traditional junk boats with rust-red fan sails on mirror-still emerald water, birds far away, soft peach and teal sky.",
};
const FRAMES = { doc: "portrait 9:16", ngang: "landscape 16:9" };

function newest(name, since) {
  const found = [];
  for (const dir of readdirSync(BRAIN)) for (const f of readdirSync(join(BRAIN, dir))) if (f.startsWith(name) && /\.(jpe?g|png|webp)$/.test(f)) { const p = join(BRAIN, dir, f), at = statSync(p).mtimeMs; if (at > since) found.push({ p, at }); }
  return found.sort((a, b) => b.at - a.at)[0]?.p;
}
async function draw(id) {
  const [scene, frame] = id.split("-"), name = `${scene}_${frame}`, file = join(OUT, `${id}.jpg`);
  if (existsSync(file)) return;
  const since = Date.now(), work = join(OUT, "nhap", id);
  mkdirSync(work, { recursive: true });
  const child = spawn("agy", ["--mode", "accept-edits", "--sandbox", "--print-timeout", "200s", "-p", `Call your image generation tool once to create ONE ${FRAMES[frame]} image with ImageName "${name}". Then stop. Do not copy, convert or edit files and run no commands.\nImage: ${SCENES[scene]} ${STYLE}`], { cwd: work, stdio: "ignore" });
  let done = false; child.on("exit", () => { done = true; });
  for (let waited = 0; waited < 260; waited += 3) {
    await new Promise((r) => setTimeout(r, 3000));
    const image = newest(name, since);
    if (image) { copyFileSync(image, file); console.log("xong", id, Math.round((Date.now() - since) / 1000), "giây"); break; }
    if (done && waited > 60) { console.log("không có ảnh:", id); break; }
  }
  if (!done) child.kill();
}
const jobs = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(SCENES).flatMap((s) => [`${s}-doc`, `${s}-ngang`]);
await Promise.all([0, 1, 2].map(async () => { for (let id; (id = jobs.shift());) await draw(id); }));
