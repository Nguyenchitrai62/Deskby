// Chụp cảnh nền đang chạy bằng Chrome ẩn: node tools/lab/canh.mjs <doc|ngang> [giây] [cảnh,cảnh] [calm] → data/lab/anh/canh.png
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { LAB } from "./common.mjs";

const APP = new URL("../../../packages/app/", import.meta.url).href;
const { sceneShader } = await import(`${APP}src/deskby-app/scenes/effects.ts`);
const { SCENES, SCENE_IDS } = await import(`${APP}src/deskby-app/scenes/catalog.ts`);
const frame = process.argv[2] ?? "doc", t = Number(process.argv[3] ?? 12), ids = process.argv[4] ? process.argv[4].split(",") : SCENE_IDS, calm = Number(process.argv[5] ?? 0);
const [w, h] = frame === "doc" ? [390, 844] : [960, 540], cols = frame === "doc" ? ids.length : Math.min(2, ids.length);
const puppeteer = createRequire(join(LAB, "x.js"))("puppeteer-core");
const b = await puppeteer.launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, userDataDir: join(LAB, "chrome-canh"), args: ["--ignore-gpu-blocklist"], defaultViewport: { width: w * cols + 6 * (cols - 1), height: (h + 6) * Math.ceil(ids.length / cols) } });
try {
  const p = await b.newPage(); p.on("console", (m) => console.log(m.text().slice(0, 900)));
  await p.setContent(`<body style="margin:0;display:grid;gap:6px;grid-template-columns:repeat(${cols},${w}px)">${ids.map((n) => `<canvas id=${n} width=${w} height=${h}></canvas>`).join("")}`);
  for (const id of ids) {
    let pic; try { pic = readFileSync(new URL(`${APP}assets/scenes/${id}-${frame}.webp`)); } catch { continue; }
    const base = [1, 3, 5].map((i) => Number.parseInt(SCENES[id].base.slice(i, i + 2), 16) / 255);
    await p.evaluate(async (id, body, pic, base, t, calm) => {
      const img = new Image(); img.src = pic; await img.decode();
      const c = document.getElementById(id), g = c.getContext("webgl", { preserveDrawingBuffer: true });
      const mk = (k, s) => { const x = g.createShader(k); g.shaderSource(x, s); g.compileShader(x); if (!g.getShaderParameter(x, g.COMPILE_STATUS)) console.log(id, g.getShaderInfoLog(x)); return x; };
      const pr = g.createProgram(); g.attachShader(pr, mk(g.VERTEX_SHADER, "attribute vec2 v;void main(){gl_Position=vec4(v,0.,1.);}"));
      g.attachShader(pr, mk(g.FRAGMENT_SHADER, `precision highp float;uniform sampler2D iImage;uniform vec2 iRes;uniform vec2 iPic;uniform float iTime;uniform float iCalm;uniform float iVeil;uniform float iZoom;uniform vec3 iBase;vec3 pic(vec2 u){return texture2D(iImage,u).rgb;}\n${body}\nvoid main(){gl_FragColor=vec4(frame(vec2(gl_FragCoord.x,iRes.y-gl_FragCoord.y)/iRes.y),1.);}`));
      g.linkProgram(pr); g.useProgram(pr); g.bindTexture(g.TEXTURE_2D, g.createTexture()); g.texImage2D(g.TEXTURE_2D, 0, g.RGB, g.RGB, g.UNSIGNED_BYTE, img);
      for (const k of [g.TEXTURE_WRAP_S, g.TEXTURE_WRAP_T]) g.texParameteri(g.TEXTURE_2D, k, g.CLAMP_TO_EDGE); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR);
      g.bindBuffer(g.ARRAY_BUFFER, g.createBuffer()); g.bufferData(g.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), g.STATIC_DRAW); g.enableVertexAttribArray(0); g.vertexAttribPointer(0, 2, g.FLOAT, false, 0, 0);
      const u = (n) => g.getUniformLocation(pr, n); g.uniform2f(u("iRes"), c.width, c.height); g.uniform2f(u("iPic"), img.width, img.height); g.uniform1f(u("iTime"), t); g.uniform1f(u("iCalm"), calm); g.uniform1f(u("iVeil"), 1); g.uniform1f(u("iZoom"), 1); g.uniform3f(u("iBase"), ...base);
      g.drawArrays(g.TRIANGLES, 0, 3);
    }, id, sceneShader(id, frame === "doc" ? "tall" : "wide"), `data:image/webp;base64,${pic.toString("base64")}`, base, t, calm);
  }
  await p.screenshot({ path: join(LAB, "anh", "canh.png") });
} finally { await b.close(); }
