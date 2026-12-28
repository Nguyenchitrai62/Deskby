import { Asset } from "expo-asset";
import { useEffect, useRef } from "react";
import { SCENES } from "./catalog";
import {
  CALM_MS,
  FRAME_MS,
  sceneBase,
  STILL_TIME,
  ZOOM_MS,
  type SceneCanvasProps,
} from "./canvas.types";
import { SCENE_UNIFORMS, sceneShader } from "./effects";

const MAX_WIDTH = 1600;
const CANVAS_STYLE = {
  position: "absolute",
  inset: 0,
  width: "100%",
  height: "100%",
  pointerEvents: "none",
} as const;

function link(gl: WebGLRenderingContext, fragment: string): WebGLProgram | null {
  const program = gl.createProgram();
  const parts: [number, string][] = [
    [gl.VERTEX_SHADER, "attribute vec2 v; void main() { gl_Position = vec4(v, 0.0, 1.0); }"],
    [gl.FRAGMENT_SHADER, fragment],
  ];
  for (const [kind, source] of parts) {
    const shader = gl.createShader(kind);
    if (!program || !shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  if (!program) return null;
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

export function SceneCanvas({ id, source, shape, calm, zoom, animate }: SceneCanvasProps) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  const live = useRef({ calm, animate });
  live.current = { calm, animate };
  const calmNow = useRef(calm);
  const zoomFrom = useRef(zoom);
  const wake = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = ref.current;
    const gl = canvas?.getContext("webgl", { alpha: false, antialias: false });
    if (!canvas || !gl) return;
    const program = link(
      gl,
      `precision highp float; uniform sampler2D iImage;${SCENE_UNIFORMS}
vec3 pic(vec2 u) { return texture2D(iImage, u).rgb; }
${sceneShader(id, shape)}
void main() { gl_FragColor = vec4(frame(vec2(gl_FragCoord.x, iRes.y - gl_FragCoord.y) / iRes.y), 1.0); }`,
    );
    if (!program) return;
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const at = (name: string) => gl.getUniformLocation(program, name);
    const places = {
      res: at("iRes"),
      time: at("iTime"),
      calm: at("iCalm"),
      zoom: at("iZoom"),
    };
    gl.uniform1f(at("iVeil"), 1);
    gl.uniform3f(at("iBase"), ...sceneBase(SCENES[id].base));

    let stopped = false;
    let ready = false;
    let handle = 0;
    let last = 0;
    let time = STILL_TIME;
    const begin = performance.now();
    const image = new Image();
    image.src = typeof source === "string" ? source : Asset.fromModule(source).uri;
    const show = async () => {
      try {
        await image.decode();
        if (stopped) return;
        gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, image);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.uniform2f(at("iPic"), image.width, image.height);
        ready = true;
        wake.current();
      } catch {
        // Thiếu tranh thì còn nền phẳng của bộ giao diện.
      }
    };
    void show();

    const draw = (now: number) => {
      handle = 0;
      if (stopped || !ready || document.hidden) return;
      const elapsed = now - last;
      const target = live.current.calm;
      const opening = now - begin < ZOOM_MS;
      const settling = Math.abs(target - calmNow.current) > 0.002;
      if (elapsed >= FRAME_MS - 2) {
        last = now;
        const step = Math.min(elapsed, 100);
        if (live.current.animate) time += step / 1000;
        calmNow.current = settling
          ? calmNow.current + (target - calmNow.current) * Math.min(1, (step / CALM_MS) * 3)
          : target;
        const ratio = Math.min(1, MAX_WIDTH / Math.max(1, canvas.clientWidth));
        const width = Math.round(canvas.clientWidth * ratio);
        const height = Math.round(canvas.clientHeight * ratio);
        if (canvas.width !== width || canvas.height !== height) {
          canvas.width = width;
          canvas.height = height;
          gl.viewport(0, 0, width, height);
        }
        const rest = 1 - Math.min(1, (now - begin) / ZOOM_MS);
        gl.uniform2f(places.res, width, height);
        gl.uniform1f(places.time, time);
        gl.uniform1f(places.calm, calmNow.current);
        gl.uniform1f(places.zoom, 1 + (zoomFrom.current - 1) * rest * rest * rest);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      if (live.current.animate || opening || settling) handle = requestAnimationFrame(draw);
    };
    wake.current = () => {
      if (!handle) handle = requestAnimationFrame(draw);
    };
    const resized = new ResizeObserver(() => wake.current());
    resized.observe(canvas);
    const seen = () => wake.current();
    document.addEventListener("visibilitychange", seen);
    return () => {
      stopped = true;
      wake.current = () => {};
      cancelAnimationFrame(handle);
      resized.disconnect();
      document.removeEventListener("visibilitychange", seen);
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    };
  }, [id, shape, source]);

  useEffect(() => wake.current(), [animate, calm]);

  return <canvas key={`${id}-${shape}-${source}`} ref={ref} style={CANVAS_STYLE} />;
}
