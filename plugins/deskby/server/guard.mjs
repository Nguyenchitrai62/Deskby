// Lớp gác cho agent được dùng máy: người khác trong phòng ra lệnh được cho nó, nên chỉ cho xem, không cho đổi gì.
// Danh sách cho phép, không phải danh sách cấm: lệnh lạ thì chặn. Agent nhận lí do và tự tìm cách khác.

/**
 * Xét một lần gọi công cụ. Trả về lí do chặn, hoặc null là cho chạy.
 * Hàm này được chép nguyên văn ra một file riêng để Claude Code gọi, nên mọi thứ nó cần phải nằm bên trong.
 * @param {{ tool: string, input: any }} call
 * @param {{ hosts?: string[], hidden?: string[], mcps?: string[], domains?: string[] }} policy `hidden`: mục chủ giấu với người trong phòng.
 */
export function guard(call, policy) {
  const hosts = policy.hosts ?? [];
  const mcps = new Set((policy.mcps ?? []).map((m) => String(m).trim().toLowerCase().replace(/[^a-z0-9_-]/g, "_")).filter(Boolean));
  const domains = (policy.domains ?? []).map((d) => String(d).trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "").replace(/:\d+$/, "")).filter(Boolean);
  const hidden = (policy.hidden ?? []).map((p) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase()).filter(Boolean);
  const SECRET_NAME = /^(\.env(?!\.(example|sample|template|mau)$)(\..*)?|\.ssh|\.aws|\.azure|\.kube|\.gnupg|\.docker|\.kaggle|\.npmrc|\.pypirc|\.netrc|\.pgpass|\.git-credentials|\.credentials.*|\.claude\.json|\.paseo|deskby\.json|noi-bo\.json|thiet-bi\.json|\.trai-nc-bot|id_(rsa|dsa|ecdsa|ed25519).*|credentials.*|.*\.(pem|key|pfx|p12|ppk|kdbx|jks|keystore)|k?gat_.*|kaggle\.json|shadow|gshadow|environ|login data.*|cookies.*|\.(bash|zsh|python|psql|mysql)_history|consolehost_history\.txt|([^/]*[._-])?(secrets?|tokens?|passwords?|passwd-.*)([._-][^/]*)?(\.(json|ya?ml|toml|ini|cfg|conf|txt))?)$/i;
  const SOURCE = /\.(md|py|js|mjs|cjs|ts|tsx|jsx|go|rs|java|kt|c|h|cpp|cs|sql|sh|html|css)$/i;
  const PLAIN = /\.(log|md|txt|py|js|mjs|cjs|ts|tsx|jsx|csv|html|css|sh|sql|go|rs|java|kt|c|h|cpp|cs)$/i;
  const LAN = /^https?:\/\/(localhost|127\.\d+\.\d+\.\d+|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)(:\d+)?(\/|$)/i;
  const MCP_WRITE = /(^|[_-])(create|update|delete|remove|edit|write|send|post|put|patch|schedule|add|upload|set|log_time|run|exec|eval|submit|merge|push|close|reopen|assign|archive|kill|cancel|drop|truncate|insert|mutate|reply|comment|react|invite|kick|ban|approve|reject|deploy|build|restart|start|stop|toggle|enable|disable|reset|revoke|grant|transfer|pay|buy|sell|order|commit|checkout|branch|tag|stash|trigger|dispatch|complete|mark|sync|apply|modify|append|rename|move|copy|fork|star|unstar|watch|unwatch|subscribe|unsubscribe|publish|unpublish|lock|unlock|pin|unpin|import|export)([_-]|$)/i;
  const MCP_READ = /(^|[_-])(get|list|search|read|fetch|find|show|view|describe|inspect|lookup|query|check|status|info|count|stats|diff|log|history|download|resolve|whoami|me|channels|users|issues|projects|files|commits|pulls|branches|tags|releases|repos|wiki|comments|attachments|messages|thread|canvas|context|graph|symbol|tree|grep|glob|blame|compare|directory|summary|overview|profile|members|entries|versions|time_entries|trackers|queries|boards|sprints|pages)([_-]|$)/i;
  const allowedUrl = (url) => {
    if (LAN.test(url)) return true;
    if (!domains.length || !/^https?:\/\//i.test(url)) return false;
    try {
      const host = new URL(url).hostname.toLowerCase();
      return domains.some((d) => host === d || (d.startsWith("*.") && host.endsWith(d.slice(1))));
    } catch { return false; }
  };

  /** Đường dẫn, hay chữ có thể là đường dẫn, có trỏ tới chỗ cấm không. */
  const badPath = (text) => {
    const path = String(text).replace(/\\/g, "/");
    if (/\.claude\/(projects|history|todos)/i.test(path)) return "chỗ này giữ chuyện riêng của chủ";
    for (const part of path.split(/[/:=,\s"']+/)) {
      if (!part) continue;
      if (/^\./.test(part) && /[*?[\]]/.test(part)) return "không dùng dấu đại diện với file ẩn";
      if (SECRET_NAME.test(part) && !(SOURCE.test(part) && !/^\.env/i.test(part))) return `${part} có thể chứa khoá`;
    }
    const low = path.toLowerCase();
    for (const item of hidden) {
      const name = item.split("/").at(-1);
      if (low.includes(item) || low.split("/").includes(name)) return "chủ đã giấu mục này";
    }
    return null;
  };

  /** Tách lệnh thành các đoạn nối bằng | && || ; và từng chữ đã bỏ ngoặc. Gặp cú pháp chạy lồng hay ghi file thì trả lời lí do. */
  const split = (command) => {
    const parts = [[]];
    let word = null, quote = "", glob = false;
    const push = () => { if (word !== null) parts.at(-1).push({ text: word, glob }); word = null; glob = false; };
    for (let i = 0; i < command.length; i++) {
      const c = command[i], next = command[i + 1];
      if (quote === "'") { if (c === "'") quote = ""; else word += c; continue; }
      if (c === "`") return "không chạy lệnh lồng";
      if (c === "$") {
        const name = /^\$(HOME|USERPROFILE)\b/.exec(command.slice(i))?.[0];
        if (!name) return "không dùng biến hay lệnh lồng";
        word = (word ?? "") + "~"; i += name.length - 1; continue;
      }
      if (quote === '"') {
        if (c === '"') quote = "";
        else if (c === "\\" && /["\\$`]/.test(next ?? "")) { word += next; i += 1; } else word += c;
        continue;
      }
      if (c === "'" || c === '"') { quote = c; word ??= ""; continue; }
      if (c === "\\") { if (next === undefined || next === "\n") return "lệnh viết dở"; word = (word ?? "") + next; i += 1; continue; }
      if (c === ">") {
        const rest = command.slice(i);
        const quiet = /^>\s*\/dev\/null(?=[\s;|&]|$)/.exec(rest) ?? (word === "2" ? /^>&1(?=[\s;|&]|$)/.exec(rest) : null);
        if (!quiet || (word !== null && !/^[12]$/.test(word))) return "không ghi ra file";
        word = null; i += quiet[0].length - 1; continue;
      }
      if (c === "<" || c === "(" || c === ")" || c === "{" || c === "}") return "không dùng cú pháp này";
      if (c === "&" && next !== "&") return "không chạy nền";
      if (c === ";" || c === "\n" || c === "|" || c === "&") { push(); if (next === c && c !== ";" && c !== "\n") i += 1; parts.push([]); continue; }
      if (/\s/.test(c)) { push(); continue; }
      if (c === "#" && word === null) return "không dùng chú thích";
      if (/[*?[\]]/.test(c)) glob = true;
      word = (word ?? "") + c;
    }
    if (quote) return "lệnh viết dở";
    push();
    return parts;
  };

  const FREE = new Set("ls cd pwd echo printf wc cut tr nl column basename dirname realpath readlink stat du df free uptime whoami uname nproc lscpu lsblk id groups which where type pgrep netstat md5sum sha256sum cmp tasklist systeminfo true test".split(" "));
  const READS = new Set("cat head tail less more grep egrep fgrep rg sort diff jq".split(" "));
  const VERSIONS = new Set("node npm pnpm python python3 pip pip3 java go cargo rustc docker uv gcc g++ nvcc claude codex git kubectl terraform make cmake".split(" "));

  const checkOne = (words, remote) => {
    if (!words.length) return null;
    const args = words.slice(1), list = args.map((a) => a.text);
    const name = words[0].text.replace(/\.exe$/i, "");
    const has = (re) => list.some((a) => re.test(a));
    for (const { text } of words) { const bad = badPath(text); if (bad) return bad; }
    if (VERSIONS.has(name) && list.length === 1 && /^(--version|-V|-v|-version|version)$/.test(list[0])) return null;
    if (FREE.has(name)) return null;
    if (READS.has(name)) {
      if (args.some((a) => a.glob && !a.text.startsWith("-") && !PLAIN.test(a.text) && !(/grep|rg/.test(name) && a === args.find((x) => !x.text.startsWith("-"))))) return "đọc nhiều file thì ghi rõ đuôi, ví dụ *.log";
      if ((name === "tail" || name === "less") && has(/^(-[a-zA-Z0-9]*[fF]|--follow.*|--retry)$/)) return "không theo dõi liên tục";
      if (name === "sort" && has(/^(-o.*|-[a-zA-Z]*o|--output.*|--compress-program.*)$/)) return "không ghi ra file";
      if (name === "less" && has(/^(-[oO].*|\+.*|--log-file.*)$/)) return "không ghi ra file";
      if (name === "rg" && has(/^(--pre.*|--hidden|--no-ignore.*|-[a-zA-Z]*[uz][a-zA-Z]*|-\.|--unrestricted|--hostname-bin.*|--search-zip)$/)) return "không tìm trong file ẩn";
      if (/grep$/.test(name) && has(/^(-[a-zA-Z]*[rR][a-zA-Z]*|--(dereference-)?recursive|--directories.*|-d)$/)) {
        const only = list.filter((a) => a.startsWith("--include="));
        if (!only.length || !only.every((a) => PLAIN.test(a))) return remote ? "tìm cả thư mục thì thêm --include, ví dụ --include=*.log" : "tìm cả thư mục thì dùng công cụ Grep";
      }
      if (name === "jq" && has(/\benv\b|\$ENV|getpath|input_filename/)) return "không xem biến môi trường";
      return null;
    }
    if (name === "uniq") return list.filter((a) => !a.startsWith("-")).length < 2 ? null : "không ghi ra file";
    if (name === "tree" || name === "file") return has(/^(-o.*|--output.*|-C|--compile)$/) ? "không ghi ra file" : null;
    if (name === "hostname") return list.every((a) => /^-[IifsA]$/.test(a)) ? null : "hostname chỉ để xem";
    if (name === "ps") return has(/^[a-z]*e[a-z]*$/) ? "không xem biến môi trường của tiến trình" : null;
    if (name === "ss") return has(/^(-[a-zA-Z]*K.*|--kill|-D.*|--diag.*)$/) ? "ss chỉ để xem" : null;
    if (name === "find") return has(/^-(exec|execdir|ok|okdir|delete|fprint.*|fls)$/) ? "find chỉ để tìm" : null;
    if (name === "sed") return list[0] === "-n" && /^\d+(,(\d+|\$))?p$/.test(list[1] ?? "") && !list.slice(2).some((a) => a.startsWith("-")) ? null : "sed chỉ dùng để in vài dòng, ví dụ sed -n 1,80p";
    if (name === "awk") {
      const script = list.find((a) => !a.startsWith("-")) ?? "";
      return has(/^(-f.*|--file.*|-i.*|-l.*|-e.*|-E.*|--.*)$/) || /system|getline|[|>@]|close|fflush|ENVIRON/.test(script) ? "awk chỉ để lọc cột" : null;
    }
    if (name === "date") return list.every((a) => /^(\+.*|-u|-R|-I.*|--utc|--iso-8601.*|--rfc.*)$/.test(a)) ? null : "date chỉ để xem";
    if (name === "ping") return has(/^-[cn]$/) && !has(/^-[tf]$/) && list.some((a) => LAN.test(`http://${a}`) || hosts.includes(a)) ? null : "ping cần số lần, ví dụ -c 3, và chỉ tới máy trong mạng nội bộ";
    if (name === "ip") return /^(a|addr|address|r|route|l|link)$/.test(list.find((a) => !a.startsWith("-")) ?? "") && !has(/^(add|del|delete|set|change|replace|flush|append|save|restore)$/) ? null : "ip chỉ để xem";
    if (name === "nvidia-smi") return list.every((a) => /^(-q|-L|--query-(gpu|compute-apps)=.*|--format=.*)$/.test(a)) || (/^[pd]mon$/.test(list[0]) && list[1] === "-c" && /^\d+$/.test(list[2] ?? "") && list.length === 3) ? null : "nvidia-smi chỉ để xem";
    if (name === "timeout") return /^\d+[sm]?$/.test(list[0] ?? "") ? checkOne(words.slice(2), remote) : "timeout cần số giây";
    if (name === "npm" || name === "pnpm") return /^(ls|list|outdated)$/.test(list[0] ?? "") ? null : "chỉ xem danh sách gói";
    if (name === "pip" || name === "pip3") return /^(list|show|freeze)$/.test(list[0] ?? "") ? null : "chỉ xem danh sách gói";
    if (name === "git") {
      const rest = [...list];
      if (rest[0] === "-C") rest.splice(0, 2);
      if (rest[0] === "--no-pager") rest.shift();
      const [sub, ...opts] = rest;
      if (opts.some((a) => /^(--output.*|--ext-diff|--textconv|-O.*|--open-files-in-pager.*|-c|--upload-pack.*|-u.*)$/.test(a))) return "git chỉ để xem";
      if (/^(status|log|show|diff|rev-parse|describe|blame|ls-files|ls-tree|shortlog|rev-list|merge-base|cat-file|grep|name-rev|ls-remote)$/.test(sub ?? "")) return null;
      if (sub === "branch") return opts.every((a) => /^(-a|-r|-v|-vv|-l|--list|--all|--remotes|--show-current|--merged|--no-merged)$/.test(a)) ? null : "git chỉ để xem";
      if (sub === "tag") return !opts.length || opts[0] === "-l" || opts.every((a) => a.startsWith("--sort=")) ? null : "git chỉ để xem";
      if (sub === "remote") return !opts.length ? null : "git chỉ để xem";
      if ((sub === "worktree" || sub === "stash") && opts.length === 1 && opts[0] === "list") return null;
      return "git chỉ để xem";
    }
    if (name === "docker") {
      const compose = list[0] === "compose";
      const rest = compose ? list.slice(1) : list;
      while (compose && /^(-f|-p|--project-name|--file|--project-directory)$/.test(rest[0] ?? "")) rest.splice(0, 2);
      if (has(/^(-f|--follow)$/) && rest[0] === "logs" && rest.some((a) => /^(-f|--follow)$/.test(a))) return "không theo dõi liên tục";
      if (/^(ps|logs|images|top|ls|version)$/.test(rest[0] ?? "")) return null;
      if (rest[0] === "stats") return has(/^--no-stream$/) ? null : "docker stats cần --no-stream";
      if (rest[0] === "inspect") {
        const fmtIdx = rest.findIndex((a) => /^(-f|--format)$/.test(a));
        const fmtInline = rest.find((a) => /^--format=/.test(a));
        const fmt = fmtInline ? fmtInline.slice("--format=".length) : (fmtIdx >= 0 ? rest[fmtIdx + 1] ?? "" : "");
        if (!fmt) return "docker inspect cần --format (không xem Env)";
        if (/\benv\b|json\s+\.config\b|json\s+\.\s*$/i.test(fmt)) return "docker inspect không được xem biến môi trường";
        return null;
      }
      return "docker chỉ để xem";
    }
    if (name === "sqlite3") {
      if (!has(/^(-readonly|--readonly)$/)) return "sqlite3 chỉ chạy với -readonly";
      const positional = [];
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (/^(-readonly|--readonly|-json|-csv|-header|-column|-line|-list|-markdown|-table|-noheader|-batch)$/.test(a)) continue;
        if (/^(-separator|-nullvalue)$/.test(a)) { i += 1; continue; }
        if (a.startsWith("-")) return "sqlite3 chỉ dùng chế độ đọc";
        positional.push(a);
      }
      if (positional.length !== 2) return "sqlite3 cần đường dẫn DB và một câu SELECT";
      const sql = positional[1].trim();
      if (/^\./.test(sql)) return "sqlite3 không chạy lệnh chấm";
      if (!/^(select|with|explain)\b/i.test(sql)) return "sqlite3 chỉ chạy câu SELECT";
      if (/\b(insert|update|delete|drop|alter|create|replace|attach|detach|pragma|vacuum|reindex|load_extension)\b/i.test(sql) || /;\s*\S/.test(sql)) return "sqlite3 chỉ chạy một câu SELECT";
      return null;
    }
    if (name === "kubectl") {
      const sub = list.find((a, i) => !a.startsWith("-") && !/^(-n|--namespace|--context)$/.test(list[i - 1] ?? ""));
      if (has(/(^|[,/])secrets?([,/]|$)/i) || has(/^(-f|--follow|--raw.*|-w|--watch.*|--token.*|--as.*)$/)) return "kubectl chỉ để xem, không xem secret";
      return /^(get|describe|logs|top|version)$/.test(sub ?? "") ? null : "kubectl chỉ để xem";
    }
    if (name === "systemctl") return /^(status|is-active|is-enabled|is-failed|list-units|list-timers)$/.test(list.find((a) => !a.startsWith("-")) ?? "") ? null : "systemctl chỉ để xem";
    if (name === "journalctl") return has(/^(--vacuum.*|--rotate|--flush|--sync|-[a-zA-Z]*f|--follow|--cursor-file.*|--setup-keys|--update-catalog|--relinquish.*)$/) ? "journalctl chỉ để xem" : null;
    if (name === "curl") {
      const urls = [];
      for (let i = 0; i < list.length; i++) {
        const a = list[i];
        if (/^-[sSkIif]+$/.test(a) || /^(--silent|--head|--insecure|--fail)$/.test(a)) continue;
        if (/^(-m|--max-time|-w|--write-out)$/.test(a)) { if (/^@/.test(list[i + 1] ?? "")) return "curl chỉ để xem"; i += 1; continue; }
        if (a === "-o" && list[i + 1] === "/dev/null") { i += 1; continue; }
        if (a.startsWith("-")) return "curl chỉ để xem trang trong mạng nội bộ";
        urls.push(a);
      }
      return urls.length && urls.every(allowedUrl) ? null : "curl chỉ gọi được địa chỉ trong mạng nội bộ hoặc tên miền chủ cho phép";
    }
    if (name === "ssh") {
      if (remote) return "không nhảy tiếp sang máy khác";
      let i = 0;
      for (; i < list.length && list[i].startsWith("-"); i++) {
        if (/^-[Tq46]+$/.test(list[i])) continue;
        if (list[i] === "-p" && /^\d+$/.test(list[i + 1] ?? "")) { i += 1; continue; }
        if (list[i] === "-o" && /^(ConnectTimeout=\d+|BatchMode=yes)$/i.test(list[i + 1] ?? "")) { i += 1; continue; }
        return "ssh chỉ dùng -p, -T, -q, -o ConnectTimeout, -o BatchMode";
      }
      const host = list[i];
      if (!host || !hosts.includes(host)) return hosts.length ? `chủ chỉ cho vào: ${hosts.join(", ")}` : "chủ chưa cho vào máy nào qua ssh";
      const command = list.slice(i + 1).join(" ");
      return command.trim() ? checkCommand(command, true) : "ssh phải kèm một lệnh xem";
    }
    return `lệnh ${name} không nằm trong danh sách được xem`;
  };
  const checkCommand = (command, remote) => {
    if (command.length > 4000) return "lệnh quá dài";
    const parts = split(command);
    if (typeof parts === "string") return parts;
    for (const words of parts) { const bad = checkOne(words, remote); if (bad) return bad; }
    return null;
  };

  const input = call.input ?? {};
  if (call.tool === "Bash") return input.run_in_background ? "không chạy nền" : checkCommand(String(input.command ?? ""), false);
  if (call.tool === "Read") return badPath(input.file_path ?? "");
  if (call.tool === "Glob") return badPath(input.path ?? "") ?? badPath(input.pattern ?? "");
  if (call.tool === "Grep") return badPath(input.path ?? "") ?? badPath(input.glob ?? "");
  if (typeof call.tool === "string" && call.tool.startsWith("mcp__")) {
    const rest = call.tool.slice(5);
    const sep = rest.indexOf("__");
    if (sep <= 0) return "công cụ MCP không hợp lệ";
    const server = rest.slice(0, sep).toLowerCase();
    const action = rest.slice(sep + 2);
    if (!mcps.has(server)) return `chủ chưa bật MCP ${rest.slice(0, sep)}`;
    if (!action || MCP_WRITE.test(action) || !MCP_READ.test(action)) return `công cụ MCP ${action || call.tool} không phải chỉ đọc`;
    return null;
  }
  return null;
}

/** Nội dung file mà Claude Code gọi trước mỗi lần dùng công cụ. Hỏng giữa chừng thì chặn. */
export const guardScript = (policy) => `const __name = (f) => f;
const guard = ${guard.toString()};
let text = "";
process.stdin.on("data", (d) => { text += d; }).on("end", () => {
  let reason;
  try { const e = JSON.parse(text); reason = guard({ tool: e.tool_name, input: e.tool_input }, ${JSON.stringify(policy)}); } catch (error) { reason = "lớp gác lỗi: " + error.message; }
  const known = /"tool_name"\\s*:\\s*"(Bash|Read|Glob|Grep|mcp__[^"]+)"/.test(text);
  if (!reason && !known) return;
  process.stdout.write(JSON.stringify({ hookSpecificOutput: { hookEventName: "PreToolUse", permissionDecision: reason ? "deny" : "allow", permissionDecisionReason: reason ? "Deskby chặn: " + reason : "Chỉ xem" } }));
});
`;
