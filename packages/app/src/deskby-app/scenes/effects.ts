import type { SceneId } from "./catalog";
import { PHOTO_LIMIT } from "./photo-tone";

/**
 * Lớp chuyển động chạy trên chip đồ hoạ, phủ lên tranh. Viết trong phần chung của GLSL (web, máy tính) và
 * SkSL (điện thoại) nên mỗi cảnh chỉ có một bản.
 *
 * Mỗi cảnh cho hai hàm. `warp(u, t)`: dời chỗ lấy màu trong tranh, cho nước gợn, cực quang lay, cỏ nghiêng.
 * `life(c, u, p, a, t)`: vẽ thêm lên màu đã lấy, như cánh hoa, mưa, sao. `u` là chỗ trong tranh (0..1, gốc trên
 * trái), `p` là chỗ trên màn (cao là 1, gốc trên trái), `a` là bề ngang màn, `t` là giây.
 */
const TOOLS = `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p); vec2 f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
float fbm(vec2 p) { return noise(p) * 0.55 + noise(p * 2.1 + 7.0) * 0.29 + noise(p * 4.3 + 13.0) * 0.16; }
float light(vec3 c) { return dot(c, vec3(0.30, 0.59, 0.11)); }
float inside(float x, float lo, float hi, float soft) { return smoothstep(lo - soft, lo + soft, x) * smoothstep(hi + soft, hi - soft, x); }
vec2 ripple(vec2 u, float top, float t, float size) {
  float d = max(u.y - top, 0.0); float k = smoothstep(0.0, 0.05, d) * size;
  return vec2(sin(u.y * 150.0 / (1.0 + d * 5.0) + t * 1.7) * 0.0022 + (noise(vec2(u.x * 9.0, u.y * 60.0 - t * 0.9)) - 0.5) * 0.005, (noise(vec2(u.x * 14.0 + t * 0.3, u.y * 46.0 + t * 0.7)) - 0.5) * 0.004) * k;
}
float drops(vec2 p, float t, float size, float speed, float lean) {
  p.x += p.y * lean; vec2 g = vec2(p.x * size, p.y * size * 0.05 - t * speed); float col = floor(g.x);
  g.y += hash(vec2(col, size)) * 23.0; float h = hash(vec2(col, floor(g.y))); float f = fract(g.y);
  return step(0.52, h) * smoothstep(0.09, 0.0, abs(fract(g.x) - 0.5)) * smoothstep(0.55, 0.95, f) * smoothstep(1.0, 0.97, f);
}
float motes(vec2 p, float a, float t, float seed, float size, vec2 drift) {
  float v = 0.0;
  for (int i = 0; i < 16; i++) {
    float k = float(i) + seed; float h = hash(vec2(k, 3.0)); float s = 0.5 + 0.5 * hash(vec2(k, 8.0));
    vec2 q = vec2(fract(h + drift.x * t * s + 0.03 * sin(t * 0.5 * s + k)) * (a + 0.1) - 0.05, fract(hash(vec2(k, 5.0)) + drift.y * t * s) * 1.1 - 0.05);
    v += smoothstep(size * s, 0.0, length(p - q)) * (0.45 + 0.55 * sin(t * (0.8 + h) + k * 2.3) * 0.5 + 0.27);
  }
  return v;
}
float shooting(vec2 p, float a, float t) {
  float k = floor(t / 11.0); float u = t - k * 11.0; vec2 dir = normalize(vec2(-0.86, 0.42));
  vec2 s = vec2((0.35 + hash(vec2(k, 1.0)) * 0.7) * a, 0.03 + hash(vec2(k, 2.0)) * 0.14) + dir * u * 0.75;
  vec2 d = p - s; float along = dot(d, -dir); float off = length(d + dir * along);
  return step(u, 1.0) * smoothstep(0.0022, 0.0, off) * smoothstep(0.0, 0.006, along) * smoothstep(0.20, 0.0, along) * smoothstep(1.0, 0.55, u);
}
`;

const SAKURA = `
float petal(vec2 p, float a, float t, float k, float depth) {
  float h = hash(vec2(k, 4.0)); float y = fract(h + t * 0.050 * depth) * 1.2 - 0.1;
  float x = fract(hash(vec2(k, 2.0)) - t * 0.020 * depth + 0.045 * sin(t * 0.7 * depth + k)) * (a + 0.2) - 0.1;
  float r = t * (0.5 + h) + k; vec2 d = p - vec2(x, y); d = mat2(cos(r), -sin(r), sin(r), cos(r)) * d;
  d.y /= 0.35 + 0.45 * abs(sin(t * 1.0 * depth + k * 2.0)); float s = 0.0080 * depth;
  return smoothstep(0.0018 * depth, -0.0006, length(d) - s * (0.75 + 0.35 * d.x / s));
}
vec2 warp(vec2 u, float t) {
  float lake = inside(u.y, WATER.x, WATER.y, 0.012);
  float sway = smoothstep(0.42, 0.0, u.y) * 0.0016;
  return ripple(u, WATER.x, t, 0.75) * lake + vec2(sin(t * 0.7 + u.y * 9.0) + 0.5 * sin(t * 1.3 + u.x * 17.0), 0.4 * sin(t * 0.9 + u.x * 11.0)) * sway;
}
vec3 life(vec3 c, vec2 u, vec2 p, float a, float t) {
  float lamp = smoothstep(0.62, 0.95, light(c)) * smoothstep(0.10, 0.34, c.r - c.b) * smoothstep(0.40, 0.55, u.y);
  c += vec3(0.30, 0.17, 0.05) * lamp * (0.55 * noise(vec2(t * 2.6, floor(u.x * 6.0))) + 0.25 * sin(t * 1.4 + u.x * 20.0));
  float v = 0.0;
  for (int i = 0; i < 24; i++) { float k = float(i); v = max(v, petal(p, a, t, k, 0.55 + 0.9 * hash(vec2(k, 9.0))) * (0.6 + 0.4 * hash(vec2(k, 6.0)))); }
  c = mix(c, vec3(1.0, 0.80, 0.87), v * 0.95);
  return c + vec3(1.0, 0.72, 0.42) * motes(p, a, t, 40.0, 0.0045, vec2(0.004, -0.006)) * 0.35 * smoothstep(0.45, 0.8, p.y);
}
`;

const NEON = `
vec2 warp(vec2 u, float t) { return ripple(u, WATER.x, t, 1.5) * smoothstep(WATER.x, WATER.x + 0.10, u.y); }
vec3 life(vec3 c, vec2 u, vec2 p, float a, float t) {
  float vivid = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b)); float sign = smoothstep(0.28, 0.62, vivid) * smoothstep(0.35, 0.75, max(c.r, c.b));
  float cell = hash(floor(u * vec2(5.0, 7.0))); float hum = 0.90 + 0.10 * sin(t * (2.0 + cell * 5.0) + cell * 30.0);
  float cut = step(0.90, cell) * step(0.62, noise(vec2(t * 9.0, cell * 50.0))) * step(0.70, noise(vec2(t * 0.35, cell * 9.0)));
  c = mix(c, c * hum * (1.0 - 0.75 * cut) * 1.14, sign);
  float fog = fbm(vec2(u.x * 2.2 - t * 0.035, u.y * 3.0 + t * 0.012));
  c = mix(c, vec3(0.42, 0.27, 0.56), smoothstep(0.45, 0.85, fog) * 0.20 * inside(u.y, 0.30, 0.72, 0.16));
  vec2 g = u * vec2(17.0, 30.0) * vec2(1.0, 1.0 + u.y); vec2 id = floor(g); float ph = fract(t * 0.8 + hash(id)); float beat = floor(t * 0.8 + hash(id));
  float ring = abs(length((fract(g) - 0.5) * vec2(1.0, 2.2)) - ph * 0.40);
  c += vec3(0.62, 0.58, 0.90) * smoothstep(0.045, 0.0, ring) * (1.0 - ph) * step(0.72, hash(id + beat)) * 0.32 * smoothstep(WATER.x + 0.05, WATER.x + 0.2, u.y);
  return c + vec3(0.74, 0.76, 1.0) * (drops(p, t, 70.0, 2.6, 0.06) * 0.20 + drops(p + 2.0, t, 38.0, 3.3, 0.08) * 0.26);
}
`;

const AURORA = `
vec2 warp(vec2 u, float t) {
  float sky = smoothstep(WATER.x, WATER.x - 0.22, u.y);
  vec2 w = vec2(fbm(vec2(u.x * 3.0 + t * 0.05, u.y * 2.0 - t * 0.09)) - 0.5, fbm(vec2(u.x * 4.0 - t * 0.07, u.y * 1.6 + t * 0.04)) - 0.5);
  return w * vec2(0.040, 0.030) * sky + ripple(u, WATER.x + 0.02, t, 0.45);
}
vec3 life(vec3 c, vec2 u, vec2 p, float a, float t) {
  float green = clamp((c.g - max(c.r, c.b) * 0.80) * 3.4, 0.0, 1.0); float violet = clamp((min(c.r, c.b) - c.g) * 3.0, 0.0, 1.0);
  float wave = 0.5 + 0.5 * sin(u.x * 7.0 - t * 0.45 + 3.0 * noise(vec2(u.x * 5.0, t * 0.15)));
  c += (vec3(0.05, 0.34, 0.20) * green + vec3(0.17, 0.05, 0.27) * violet) * wave * smoothstep(WATER.x + 0.35, WATER.x - 0.1, u.y);
  vec2 g = p * 54.0; vec2 id = floor(g); float h = hash(id);
  c += vec3(0.90, 0.96, 1.0) * step(0.93, h) * smoothstep(0.13, 0.0, length(fract(g) - 0.5 - (vec2(hash(id + 2.0), hash(id + 5.0)) - 0.5) * 0.6)) * pow(0.5 + 0.5 * sin(t * (0.7 + h) + h * 90.0), 3.0) * smoothstep(WATER.x - 0.16, WATER.x - 0.34, u.y);
  float hut = smoothstep(0.50, 0.85, light(c)) * smoothstep(0.12, 0.35, c.r - c.b); c += vec3(0.32, 0.17, 0.05) * hut * noise(vec2(t * 2.2, 1.0));
  float snow = motes(p, a, t, 0.0, 0.0046, vec2(0.010, 0.030)) + motes(p, a, t, 60.0, 0.0030, vec2(-0.006, 0.020)) + motes(p, a, t, 120.0, 0.0072, vec2(0.016, 0.046)) * 0.6;
  c += vec3(0.86, 0.94, 1.0) * min(snow, 1.0) * 0.72;
  return c + vec3(1.0) * shooting(p, a, t) * 0.9;
}
`;

const OCEAN = `
float jetty(vec2 u) { return smoothstep(0.04, -0.01, abs(u.x - JETTY.x) - (JETTY.y + max(u.y - JETTY.z, 0.0) * JETTY.w)) * step(JETTY.z - 0.10, u.y); }
vec2 warp(vec2 u, float t) {
  float wood = jetty(u);
  return ripple(u, WATER.x, t, 1.7) * (1.0 - wood) * smoothstep(WATER.y + 0.02, WATER.y - 0.02, u.y);
}
vec3 life(vec3 c, vec2 u, vec2 p, float a, float t) {
  float sea = smoothstep(WATER.x, WATER.x + 0.02, u.y) * (1.0 - jetty(u));
  float near = 1.0 + max(u.y - WATER.x, 0.0) * 3.0;
  float glint = smoothstep(0.76, 1.0, noise(vec2(u.x * 90.0 / near + t * 0.4, u.y * 420.0 / near - t * 1.6))) * noise(vec2(u.x * 7.0, u.y * 30.0 - t * 0.5)) * smoothstep(0.30, 0.0, abs(u.x - 0.5)) * smoothstep(0.12, 0.42, light(c));
  c += vec3(0.80, 0.92, 1.0) * glint * sea * 0.95;
  float halo = smoothstep(0.55, 0.95, light(c)) * step(u.y, WATER.x); c += vec3(0.05, 0.07, 0.10) * halo * (0.5 + 0.5 * sin(t * 0.5));
  vec2 g = p * 58.0; vec2 id = floor(g); float h = hash(id);
  c += vec3(0.86, 0.94, 1.0) * step(0.94, h) * smoothstep(0.12, 0.0, length(fract(g) - 0.5)) * pow(0.5 + 0.5 * sin(t * (0.8 + h) + h * 70.0), 3.0) * smoothstep(WATER.x - 0.10, WATER.x - 0.30, u.y) * smoothstep(0.40, 0.18, light(c));
  float lamp = smoothstep(0.55, 0.9, light(c)) * smoothstep(0.18, 0.42, c.r - c.b); c += vec3(0.36, 0.20, 0.06) * lamp * noise(vec2(t * 2.4, 3.0));
  c += vec3(1.0, 0.86, 0.55) * motes(p, a, t, 20.0, 0.0050, vec2(0.004, -0.005)) * 0.30 * smoothstep(0.55, 0.85, p.y);
  return c + vec3(1.0) * shooting(p, a, t);
}
`;

const LOFI = `
float pane(vec2 u) { return inside(u.x, WINDOW.x, WINDOW.z, 0.008) * inside(u.y, WINDOW.y, WINDOW.w, 0.008); }
vec2 warp(vec2 u, float t) {
  float w = pane(u); vec2 g = vec2(u.x * 34.0, u.y * 9.0 - t * 0.10 * (0.4 + hash(vec2(floor(u.x * 34.0), 2.0)))); vec2 f = fract(g) - 0.5; float h = hash(floor(g));
  float bead = step(0.62, h) * smoothstep(0.30, 0.0, length(f * vec2(1.0, 0.55)));
  return vec2(f.x, f.y * 0.5) * bead * 0.016 * w;
}
vec3 life(vec3 c, vec2 u, vec2 p, float a, float t) {
  float w = pane(u) * smoothstep(0.62, 0.42, light(c)) * smoothstep(0.02, 0.10, c.b - c.r * 0.55);
  c += vec3(0.66, 0.84, 0.90) * w * (drops(u * vec2(1.4, 1.0), t, 62.0, 2.1, 0.03) * 0.42 + drops(u * vec2(1.4, 1.0) + 3.0, t, 34.0, 2.8, 0.04) * 0.36);
  float city = w * smoothstep(0.42, 0.7, light(c)); c *= 1.0 + city * 0.35 * sin(t * 1.1 + u.x * 40.0);
  float glow = smoothstep(0.42, 0.90, light(c)) * smoothstep(0.10, 0.32, c.r - c.b); c += vec3(0.16, 0.09, 0.03) * glow * (0.35 + 0.65 * noise(vec2(t * 1.5, 1.0)));
  vec2 s = (u - STEAM) / vec2(0.045, 0.13); float up = -s.y;
  float wisp = smoothstep(0.55, 0.0, abs(s.x + (fbm(vec2(up * 2.2 - t * 0.35, 3.0)) - 0.5) * 1.7 * up)) * smoothstep(0.0, 0.18, up) * smoothstep(1.0, 0.25, up);
  c += vec3(0.80, 0.78, 0.72) * wisp * fbm(vec2(s.x * 2.0, up * 3.0 - t * 0.55)) * 0.52;
  return c + vec3(1.0, 0.82, 0.55) * motes(p, a, t, 10.0, 0.0034, vec2(0.003, -0.003)) * 0.22;
}
`;

const SUMMER = `
vec2 warp(vec2 u, float t) {
  float grass = smoothstep(WATER.y, WATER.y + 0.20, u.y); float gust = fbm(vec2(u.x * 2.4 - t * 0.42, u.y * 2.0));
  float sea = inside(u.y, WATER.x, WATER.y, 0.012);
  vec2 sky = vec2(fbm(u * 3.0 + vec2(t * 0.025, 0.0)) - 0.5, fbm(u * 3.0 + vec2(5.0, t * 0.02)) - 0.5) * 0.012 * smoothstep(WATER.x, WATER.x - 0.12, u.y);
  return vec2((gust - 0.45) * 0.020 + sin(t * 2.1 + u.x * 34.0 + u.y * 12.0) * 0.0015, 0.0) * grass + ripple(u, WATER.x, t, 0.9) * sea + sky;
}
vec3 life(vec3 c, vec2 u, vec2 p, float a, float t) {
  float grass = smoothstep(WATER.y, WATER.y + 0.16, u.y); float gust = fbm(vec2(u.x * 2.4 - t * 0.42, u.y * 2.0));
  c += vec3(0.10, 0.10, 0.02) * smoothstep(0.52, 0.80, gust) * grass;
  float sea = inside(u.y, WATER.x, WATER.y, 0.010); c += vec3(0.9, 0.97, 1.0) * sea * smoothstep(0.84, 1.0, noise(vec2(u.x * 80.0 + t, u.y * 300.0 - t * 2.0))) * 0.8;
  c = mix(c, vec3(1.0), min(motes(p, a, t, 0.0, 0.0058, vec2(0.024, -0.007)) + motes(p, a, t, 50.0, 0.0038, vec2(0.016, 0.004)), 1.0) * 0.80);
  float ray = fbm(vec2((p.x + p.y * 0.55) * 3.4 - t * 0.02, 2.0)); return c + vec3(0.12, 0.11, 0.06) * smoothstep(0.55, 0.85, ray) * smoothstep(0.8, 0.0, p.y);
}
`;

const HALONG = `
vec2 warp(vec2 u, float t) { return ripple(u, WATER.x, t, 1.3) * smoothstep(WATER.y, WATER.y + 0.08, u.y + 0.30 * inside(u.x, WATER.z, WATER.w, 0.05)); }
vec3 life(vec3 c, vec2 u, vec2 p, float a, float t) {
  float mist = fbm(vec2(u.x * 2.2 - t * 0.030, u.y * 5.0 + t * 0.006)) * 0.65 + fbm(vec2(u.x * 4.0 + t * 0.022, u.y * 7.0)) * 0.35;
  c = mix(c, vec3(1.0, 0.94, 0.84), smoothstep(0.44, 0.78, mist) * 0.62 * inside(u.y, WATER.x - 0.16, WATER.x + 0.04, 0.09));
  float near = 1.0 + max(u.y - WATER.x, 0.0) * 4.0; float glint = smoothstep(0.80, 1.0, noise(vec2(u.x * 100.0 / near + t * 0.6, u.y * 480.0 / near - t * 1.5))) * noise(vec2(u.x * 6.0, u.y * 24.0 - t * 0.4)) * smoothstep(WATER.x, WATER.x + 0.05, u.y) * smoothstep(0.45, 0.75, light(c));
  c += vec3(1.0, 0.90, 0.70) * glint * 0.42;
  float ray = fbm(vec2((p.x - p.y * 0.5) * 3.0 + t * 0.018, 4.0)); c += vec3(0.15, 0.10, 0.04) * smoothstep(0.52, 0.85, ray) * smoothstep(0.75, 0.1, p.y);
  for (int i = 0; i < 5; i++) {
    float k = float(i); vec2 q = vec2(fract(0.17 * k + t * (0.010 + 0.002 * k)) * (a + 0.3) - 0.15, 0.13 + 0.035 * k + 0.012 * sin(t * 0.4 + k)); vec2 d = (p - q) / (0.011 + 0.003 * hash(vec2(k, 1.0)));
    float flap = 0.35 + 0.35 * sin(t * 5.0 + k * 2.0); float wing = abs(d.y + abs(d.x) * flap - 0.18 * d.x * d.x);
    c = mix(c, vec3(0.30, 0.27, 0.26), smoothstep(0.16, 0.05, wing) * step(abs(d.x), 1.0) * 0.75);
  }
  return c;
}
`;

/**
 * Ảnh của người dùng thì không biết trước có gì, nên chỉ phóng và trôi thật chậm, thêm vài đốm sáng mờ. Độ
 * sáng bị ghìm trong một khoảng để chữ luôn đọc được, kể cả khi ảnh vừa có chỗ rất sáng vừa có chỗ rất tối.
 */
const PHOTO = `
vec2 warp(vec2 u, float t) { return (vec2(0.5 + 0.22 * sin(t * 0.050), 0.5 + 0.18 * cos(t * 0.041)) - u) * 0.08 * (0.5 - 0.5 * cos(t * 0.075)); }
float limit(float x, float knee, float room) { return x < knee ? x : knee + room * (1.0 - exp((knee - x) / room)); }
`;
const PHOTO_DARK = `${PHOTO}
vec3 life(vec3 c, vec2 u, vec2 p, float a, float t) {
  c += vec3(1.0, 0.96, 0.88) * motes(p, a, t, 30.0, 0.0036, vec2(0.004, -0.005)) * 0.14;
  float l = max(light(c), 0.001); return c * limit(l, ${PHOTO_LIMIT.photoDark.knee}, ${PHOTO_LIMIT.photoDark.room}) / l;
}
`;
const PHOTO_LIGHT = `${PHOTO}
vec3 life(vec3 c, vec2 u, vec2 p, float a, float t) {
  c += vec3(1.0) * motes(p, a, t, 30.0, 0.0040, vec2(0.004, -0.005)) * 0.20; c = min(c, vec3(1.0));
  float d = max(1.0 - light(c), 0.001); return mix(vec3(1.0), c, limit(d, ${PHOTO_LIMIT.photoLight.knee}, ${PHOTO_LIMIT.photoLight.room}) / d);
}
`;

const EFFECTS: Record<SceneId, string> = {
  sakura: SAKURA,
  neon: NEON,
  aurora: AURORA,
  ocean: OCEAN,
  lofi: LOFI,
  summer: SUMMER,
  halong: HALONG,
  photoDark: PHOTO_DARK,
  photoLight: PHOTO_LIGHT,
};

/** Chỗ của mặt nước, cửa sổ, tách trà trong từng tranh, đo trên ảnh dọc và ảnh ngang. */
const PLACES: Record<SceneId, Record<"tall" | "wide", string>> = {
  sakura: {
    tall: "const vec4 WATER = vec4(0.405, 0.56, 0.0, 0.0);",
    wide: "const vec4 WATER = vec4(0.545, 0.80, 0.0, 0.0);",
  },
  neon: {
    tall: "const vec4 WATER = vec4(0.60, 1.0, 0.0, 0.0);",
    wide: "const vec4 WATER = vec4(0.62, 1.0, 0.0, 0.0);",
  },
  aurora: {
    tall: "const vec4 WATER = vec4(0.71, 1.0, 0.0, 0.0);",
    wide: "const vec4 WATER = vec4(0.66, 1.0, 0.0, 0.0);",
  },
  ocean: {
    tall: "const vec4 WATER = vec4(0.50, 1.0, 1.0, 0.0); const vec4 JETTY = vec4(0.475, 0.115, 0.66, 1.02);",
    wide: "const vec4 WATER = vec4(0.58, 1.0, 1.0, 0.0); const vec4 JETTY = vec4(0.0, 0.43, 0.60, 0.0);",
  },
  lofi: {
    tall: "const vec4 WINDOW = vec4(0.08, 0.10, 0.72, 0.42); const vec2 STEAM = vec2(0.635, 0.525);",
    wide: "const vec4 WINDOW = vec4(0.34, 0.0, 0.91, 0.55); const vec2 STEAM = vec2(0.355, 0.545);",
  },
  summer: {
    tall: "const vec4 WATER = vec4(0.637, 0.70, 0.0, 0.0);",
    wide: "const vec4 WATER = vec4(0.640, 0.70, 0.0, 0.0);",
  },
  halong: {
    tall: "const vec4 WATER = vec4(0.50, 0.80, 0.42, 0.90);",
    wide: "const vec4 WATER = vec4(0.66, 0.93, 0.34, 0.70);",
  },
  photoDark: { tall: "", wide: "" },
  photoLight: { tall: "", wide: "" },
};

/**
 * Thân chung: đặt tranh phủ kín màn, thở nhẹ, vẽ chuyển động, rồi làm dịu theo \`iCalm\` (0 là nhìn rõ cảnh, 1 là
 * lùi hẳn ra sau chữ). \`pic(u)\` do từng nơi vẽ tự khai.
 */
const FRAME = `
vec3 soft(vec2 u, float r) {
  vec3 c = pic(u) * 2.0;
  c += pic(u + vec2(r, 0.0)) + pic(u - vec2(r, 0.0)) + pic(u + vec2(0.0, r)) + pic(u - vec2(0.0, r));
  r *= 0.70; c += pic(u + vec2(r, r)) + pic(u + vec2(-r, r)) + pic(u + vec2(r, -r)) + pic(u + vec2(-r, -r));
  return c / 10.0;
}
vec3 frame(vec2 p) {
  float a = iRes.x / iRes.y; float b = iPic.x / iPic.y; float t = iTime;
  vec2 u = vec2(p.x / a, p.y) - 0.5;
  u *= a > b ? vec2(1.0, b / a) : vec2(a / b, 1.0);
  u = u / (1.035 + 0.015 * sin(t * 0.06)) / iZoom + 0.5 + vec2(sin(t * 0.045), cos(t * 0.038)) * 0.004;
  vec2 v = clamp(u + warp(u, t), 0.0, 1.0);
  vec3 c = iCalm > 0.02 ? mix(pic(v), soft(v, 0.012), min(iCalm * 1.4, 1.0)) : pic(v);
  c = life(c, u, p, a, t);
  float edge = smoothstep(0.35, 0.0, p.y) * 0.22 + smoothstep(0.60, 1.0, p.y) * 0.46;
  c = mix(c, iBase, clamp(edge * iVeil + iCalm * 0.84, 0.0, 0.94));
  return clamp(c, 0.0, 1.0);
}
`;

/** Tên các tham số mà \`frame\` đọc, nơi vẽ phải đưa đủ. */
export const SCENE_UNIFORMS = `
uniform vec2 iRes;
uniform vec2 iPic;
uniform float iTime;
uniform float iCalm;
uniform float iVeil;
uniform float iZoom;
uniform vec3 iBase;
`;

export function sceneShader(id: SceneId, shape: "tall" | "wide"): string {
  return `${PLACES[id][shape]}\n${TOOLS}${EFFECTS[id]}${FRAME}`;
}
