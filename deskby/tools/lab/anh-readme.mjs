// Chụp ảnh cho README bằng dữ liệu bịa: bật chỗ thử (up.mjs, LAB_APP trỏ app-rieng) rồi chạy node tools/lab/anh-readme.mjs
import { execFileSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { start } from "../../server.mjs";
import { HOME, LAB, CLI, PORTS, REPO, sleep } from "./common.mjs";
import { open } from "./ui.mjs";

const OUT = join(REPO, "docs", "deskby");
mkdirSync(OUT, { recursive: true });
process.env.LAB_LANG = "en";
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !/^PASEO/i.test(key)));
const paseo = (...args) => execFileSync(process.execPath, [CLI, "--home", HOME, ...args], { encoding: "utf8", env });
if (!process.argv.includes("co-san")) for (const [project, title, prompt] of [
  ["mobile-app", "Push notifications arrive twice", "Look at the notification code"], ["mobile-app", "Update the store screenshots", "Update screenshots"], ["api", "Slow orders query", "Look at the orders query"],
  ["web-app", "Add dark mode to settings", "Add dark mode"], ["api", "Nightly backup check", "Check last backup"], ["web-app", "Sign-in button jumps on error", "Fix the sign-in button that jumps when an error shows up"],
]) {
  const cwd = join(process.env.PUBLIC ?? LAB, "code", project);
  mkdirSync(cwd, { recursive: true });
  paseo("run", "--no-wait", "--provider", "gia/default", "--cwd", cwd, "--title", title, prompt);
}

const ui = await open(true), { page } = ui;
const save = (name) => page.screenshot({ path: join(OUT, `${name}.png`) });
const theme = (id) => page.evaluate((t) => { const k = "@paseo:app-settings"; localStorage.setItem(k, JSON.stringify({ ...JSON.parse(localStorage.getItem(k) ?? "{}"), theme: t })); }, id);
const go = async (path, wait = 4500) => { await page.goto(`http://127.0.0.1:${PORTS.web}${path}`); await sleep(wait); };
try {
  await theme("sakura"); await go("/", 6500); await save("home");
  await page.click('[data-testid="office-recent"] [role=button]'); await sleep(2500);
  await theme("dark"); await go(new URL(page.url()).pathname); await save("chat");
  await page.click('[data-testid="office-tab-projects"]'); await sleep(2000); await save("projects");
  await theme("halong"); await go("/settings/appearance");
  await page.evaluate(() => document.querySelector('[data-testid="scene-sakura"]').scrollIntoView({ block: "center" })); await sleep(1500); await save("scenes");
} finally { await ui.close(); }

// Phòng: ba người, hai agent trả lời câu soạn sẵn.
const answers = { an: "The sign-in page belongs to An. It breaks since build 214: the error line pushes the button down.\n\nA one-line fix is ready and waiting for An to approve it.", binh: "Build 214 is live since 09:40 today. Build 215 is still in tests, about 20 minutes left." };
const { office, server } = await start({ dbPath: ":memory:", demo: true, assistant: { answer: async (job) => ({ kind: "answer", text: answers[job.agentId ?? job.agent ?? job.ownerId] ?? answers[/build|live/i.test(job.text) ? "binh" : "an"] }) }, env: { ...process.env, OFFICE_PORT: "8796", OFFICE_URL: "" } });
const login = office.addMember({ id: "an", name: "An Tran", skills: "Web app", admin: true });
office.addMember({ id: "binh", name: "Binh Le", skills: "Releases" });
office.addMember({ id: "mai", name: "Mai Pham", skills: "Testing" });
const room = office.createRoom("mai", "Release 2.4", ["an", "binh"]);
office.setAgentJoined("an", room, true); office.setAgentJoined("binh", room, true);
office.post("mai", room, "@agent-an the sign-in button jumps when the password is wrong. Whose part is that?"); await sleep(1800);
office.post("mai", room, "@agent-binh which build is live right now?"); await sleep(1800);
const browser = await createRequire(join(LAB, "x.js"))("puppeteer-core").launch({ executablePath: "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true, userDataDir: join(LAB, "chrome-phong"), args: ["--lang=en"], defaultViewport: { width: 1180, height: 680, deviceScaleFactor: 2 } });
try {
  const web = await (await browser.createBrowserContext()).newPage();
  await web.goto(`http://127.0.0.1:8796/#vao-${login}`); await sleep(2000);
  await web.evaluate(() => [...document.querySelectorAll("button,a")].find((e) => e.innerText.includes("Release 2.4"))?.click()); await sleep(1500);
  await web.screenshot({ path: join(OUT, "room.png") });
} finally { await browser.close(); server?.close?.(); process.exit(0); }
