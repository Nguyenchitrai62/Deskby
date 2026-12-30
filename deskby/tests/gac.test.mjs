import test from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { guard, guardScript } from "../../plugins/deskby/server/guard.mjs";
import { listMcpServers, writeMcpConfig } from "../../plugins/deskby/server/mcp.mjs";

const policy = { hosts: ["gpu", "an@10.0.0.5"], hidden: ["F:/kho/kien-thuc/rieng.md"], mcps: ["Redmine_AnyBIM", "github", "claude_ai_Slack"], domains: ["git.anybim.vn", "*.lm.io.vn"] };
const bash = (command) => guard({ tool: "Bash", input: { command } }, policy);

test("lớp gác cho các lệnh tìm hiểu thường dùng", () => {
  for (const command of [
    "ls -la /f/Source_code", "cat README.md | head -40", "git -C /f/du-an log --oneline -5", "git show HEAD:src/a.py", "git status && git branch -a",
    "find . -name '*.log' -mtime -1", "tail -n 200 logs/train.log | grep -i error", "nvidia-smi --query-gpu=name,memory.used --format=csv",
    "docker ps 2>/dev/null", "docker compose -f a.yml logs --tail 50 web", "kubectl -n sit get pods", "journalctl -u nginx --since today | tail -20",
    "ssh gpu nvidia-smi", "ssh -o ConnectTimeout=5 an@10.0.0.5 'df -h && docker ps'", "ssh gpu \"tail -n 50 /var/log/app.log | awk '{print \\$1}'\"",
    "ssh gpu 'grep -rn Error /srv/app --include=*.log'", "sed -n 10,40p src/a.ts", "awk '{print $2}' so-lieu.csv", "cat .env.example", "cat src/tokens.py",
    "curl -s -m 5 http://10.0.0.105:8636/api/hello", "python --version", "git tag --sort=-creatordate | head -5", "cat ~/.deskby-app/web/ban.txt", "ps aux", "ps -ef | grep python", "sort a.txt | uniq -c", "ping -c 2 10.0.0.5", "nvidia-smi pmon -c 1", "tree -L 2", "jq .name package.json", "cat /f/x/tokenizer.json", "wc -l < /dev/null".replace(" < /dev/null", ""), "ls *.json",
  ]) assert.equal(bash(command), null, command);
});

test("lớp gác chặn mọi cách đổi máy, chạy lồng, lấy khoá, sang máy lạ", () => {
  for (const command of [
    "rm -rf x", "r'm' -rf x", "\\rm x", "/bin/rm x", "ls; rm x", "ls && rm x", "ls | xargs rm", "ls & rm x", "ls\nrm x", "echo a > b", "echo a >> b", "echo a >b", "cat <(rm x)", "echo $(rm x)", "echo `rm x`",
    "echo \"$(rm x)\"", "find . -delete", "find . -exec rm {} ;", "find . -execdir rm x +", "sed -i s/a/b/ x", "sed -n 1p -i x", "sed -n 'w /tmp/x' a", "awk 'BEGIN{system(\"rm x\")}'", "awk '{print > \"x\"}' a", "sort -o x a", "sort --compress-program=rm a",
    "tee x", "cp a b", "mv a b", "chmod 777 a", "sudo ls", "bash -c ls", "sh x.sh", "python -c 'print(1)'", "node -e 1", "powershell ls", "cmd /c dir", "npm install", "pip install x", "env", "printenv", "FOO=1 ls", "PAGER=rm git log",
    "git push", "git checkout .", "git -c core.pager=rm log", "git diff --output=x", "git branch -D a", "git tag v1", "git remote add a b", "git stash", "git log --ext-diff", "git grep -Orm x",
    "docker exec a rm x", "docker rm a", "docker inspect a", "docker compose down", "docker logs -f a", "kubectl delete pod a", "kubectl get secret a -o yaml", "kubectl get pods,secrets", "kubectl exec a -- ls", "systemctl restart a", "journalctl --vacuum-time=1s", "crontab -r", "kill 1", "taskkill /f", "shutdown now", "date -s x", "ip link set eth0 down",
    "cat .env", "cat a/.env.local", "cat .e*", "cat ~/.ssh/config", "cat $HOME/.ssh/id_rsa", "cd ~/.ssh && cat config", "cat \".e\"nv", "cat .e{nv,x}", "cat $X", "cat ${HOME}/a", "git show HEAD:.env", "git show HEAD:a/.env", "cat *", "cat cred*", "head conf/*.json", "cat server.key", "cat deskby/noi-bo.json", "cat ~/.paseo/plugin-data/deskby/deskby.json", "cat /proc/1/environ", "cat ~/.claude/projects/a.jsonl", "cat ~/.bash_history", "cat config/secrets.yaml", "cat access_token.txt", "grep -r pass .", "grep -r pass . --include=*.json", "rg --hidden x", "rg -uu x", "rg --pre rm x",
    "cat kien-thuc/rieng.md", "cat /f/kho/kien-thuc/rieng.md",
    "ssh la ls", "ssh gpu", "ssh gpu rm x", "ssh gpu 'ls; rm x'", "ssh gpu 'cat ~/.ssh/id_rsa'", "ssh gpu ssh la ls", "ssh -o ProxyCommand=rm gpu ls", "ssh -L 1:a:1 gpu ls", "ssh gpu 'echo a > b'", "ssh gpu \"echo \\$(rm x)\"", "ssh gpu 'grep -r a /srv'", "scp gpu:a b", "ssh AN@10.0.0.5 ls",
    "curl http://la.example/x", "curl -d a http://10.0.0.1/", "curl -X POST http://10.0.0.1/", "curl -o x http://10.0.0.1/", "curl http://10.0.0.1.evil.com/", "curl -w @a http://10.0.0.1/", "wget http://10.0.0.1", "tail -f a.log", "echo 'dở", "ls # x", "nvidia-smi --gpu-reset", "timeout 5 rm x", "uniq a b", "tree -o x", "file -C -m x", "hostname x", "ps auxe", "ss -K", "jq -n env", "jq -n '$ENV'", "ping -c 1 bi-mat.evil.com", "nslookup bi-mat.evil.com", "dig a.evil.com", "nvidia-smi -c 3",
  ]) assert.notEqual(bash(command), null, command);
  assert.notEqual(guard({ tool: "Bash", input: { command: "ls", run_in_background: true } }, policy), null);
});

test("lớp gác soát cả công cụ đọc file", () => {
  const read = (file_path) => guard({ tool: "Read", input: { file_path } }, policy);
  assert.equal(read("F:\\kho\\README.md"), null);
  for (const path of ["F:\\kho\\.env", "C:\\Users\\a\\.ssh\\config", "F:\\kho\\kien-thuc\\rieng.md", "f:/KHO/kien-thuc/RIENG.md"]) assert.notEqual(read(path), null, path);
  assert.notEqual(guard({ tool: "Glob", input: { pattern: "**/.env*" } }, policy), null);
  assert.notEqual(guard({ tool: "Grep", input: { path: ".", glob: ".env" } }, policy), null);
  assert.equal(guard({ tool: "StructuredOutput", input: {} }, policy), null);
});

test("file gác chạy riêng được, và hỏng thì chặn", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-gac-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, "gac.cjs");
  writeFileSync(file, guardScript(policy));
  const ask = (input) => execFileSync(process.execPath, [file], { input, encoding: "utf8" });
  const verdict = (tool_name, tool_input) => JSON.parse(ask(JSON.stringify({ tool_name, tool_input }))).hookSpecificOutput.permissionDecision;
  assert.equal(verdict("Bash", { command: "git status" }), "allow");
  assert.equal(verdict("Bash", { command: "rm x" }), "deny");
  assert.equal(verdict("Read", { file_path: "a/.env" }), "deny");
  assert.equal(verdict("mcp__Redmine_AnyBIM__redmine_list_issues", { project_id: 1 }), "allow");
  assert.equal(verdict("mcp__Redmine_AnyBIM__redmine_create_issue", { subject: "x" }), "deny");
  assert.equal(ask(JSON.stringify({ tool_name: "StructuredOutput", tool_input: {} })), "");
  assert.equal(JSON.parse(ask("hỏng")).hookSpecificOutput.permissionDecision, "deny");
});

test("lớp gác mở rộng: docker inspect an toàn, git ls-remote, sqlite3 chỉ đọc, curl tên miền nội bộ, MCP chỉ đọc", () => {
  for (const command of [
    "docker inspect --format '{{.Config.Image}} {{.State.Status}}' ai-takeoff",
    "docker inspect -f '{{.Created}}' web",
    "git -C /f/Source_code/AI_Takeoff ls-remote origin main",
    "sqlite3 -readonly /f/app/jobs.db \"SELECT id, status FROM jobs LIMIT 5\"",
    "sqlite3 -readonly -json /f/app/jobs.db \"WITH recent AS (SELECT id FROM jobs) SELECT * FROM recent\"",
    "curl -s -m 5 https://git.anybim.vn/api/v4/version",
    "curl -s https://ai-takeoff.lm.io.vn/api/health",
  ]) assert.equal(bash(command), null, command);

  for (const command of [
    "docker inspect ai-takeoff",
    "docker inspect --format '{{.Config.Env}}' ai-takeoff",
    "docker inspect --format '{{json .Config}}' ai-takeoff",
    "git ls-remote --upload-pack=rm origin",
    "sqlite3 /f/app/jobs.db \"SELECT 1\"",
    "sqlite3 -readonly /f/app/jobs.db \"DELETE FROM jobs\"",
    "sqlite3 -readonly /f/app/jobs.db \".shell whoami\"",
    "sqlite3 -readonly /f/app/jobs.db \"SELECT 1; DROP TABLE jobs\"",
    "sqlite3 -readonly /f/app/jobs.db \"ATTACH DATABASE '/tmp/x' AS x\"",
    "curl -s https://evil.example.com/a",
    "curl -X POST https://git.anybim.vn/api/v4/projects",
    "cat C:/Users/HP/.paseo/plugin-data/deskby/thiet-bi.json",
  ]) assert.notEqual(bash(command), null, command);

  // MCP chỉ cho công cụ đọc của đúng server chủ bật; chặn mọi công cụ ghi hoặc server chưa bật.
  assert.equal(guard({ tool: "mcp__Redmine_AnyBIM__redmine_list_issues", input: {} }, policy), null);
  assert.equal(guard({ tool: "mcp__github__get_file_contents", input: {} }, policy), null);
  assert.equal(guard({ tool: "mcp__claude_ai_Slack__slack_read_channel", input: {} }, policy), null);
  assert.notEqual(guard({ tool: "mcp__Redmine_AnyBIM__redmine_create_issue", input: {} }, policy), null);
  assert.notEqual(guard({ tool: "mcp__Redmine_AnyBIM__redmine_log_time", input: {} }, policy), null);
  assert.notEqual(guard({ tool: "mcp__claude_ai_Slack__slack_send_message", input: {} }, policy), null);
  assert.notEqual(guard({ tool: "mcp__erp-sit__get_order", input: {} }, policy), null);
  assert.notEqual(guard({ tool: "mcp__Redmine_AnyBIM__redmine_list_issues", input: {} }, { hosts: [], hidden: [] }), null);
});

test("nạp MCP: bỏ qua các MCP bị khoá cứng trong repo tri thức và chỉ xuất đúng MCP đã chọn", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "deskby-mcp-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const home = join(dir, "home");
  const repo = join(dir, "repo");
  const out = join(dir, "out.json");
  execFileSync(process.execPath, ["-e", `
    const fs = require("fs"), path = require("path");
    fs.mkdirSync(path.join(${JSON.stringify(home)}), { recursive: true });
    fs.mkdirSync(path.join(${JSON.stringify(repo)}, ".claude"), { recursive: true });
    fs.writeFileSync(path.join(${JSON.stringify(home)}, ".claude.json"), JSON.stringify({
      mcpServers: { Redmine_AnyBIM: { command: "node", args: ["r.js"] }, github: { type: "http", url: "https://example.invalid" }, "erp-sit": { type: "http", url: "https://erp.invalid" } },
      claudeAiMcpEverConnected: true
    }));
    fs.writeFileSync(path.join(${JSON.stringify(repo)}, ".claude", "settings.json"), JSON.stringify({
      permissions: { deny: ["mcp__erp-sit"] }
    }));
  `]);
  const names = listMcpServers(repo, home);
  assert.ok(names.includes("Redmine_AnyBIM") && names.includes("github") && names.includes("claude_ai_Slack"));
  assert.ok(!names.includes("erp-sit"));
  assert.equal(writeMcpConfig(["Redmine_AnyBIM", "erp-sit", "claude_ai_Slack"], out, repo, home), out);
  const written = JSON.parse(execFileSync(process.execPath, ["-e", `process.stdout.write(require("fs").readFileSync(${JSON.stringify(out)}, "utf8"))`], { encoding: "utf8" }));
  assert.deepEqual(Object.keys(written.mcpServers), ["Redmine_AnyBIM"]);
});
