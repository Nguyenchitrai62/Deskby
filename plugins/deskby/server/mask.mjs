// Che mật khẩu và khoá. Server Deskby và máy chủ agent dùng chung một bộ mẫu.
const SECRETS = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g,
  /\b(?:glpat-|gh[pousr]_|github_pat_|xox[abeprs]-|sk-|AIza|KGAT_|hf_|AKIA)[\w-]{10,}/g,
  /\beyJ[\w-]{15,}\.eyJ[\w-]{15,}(?:\.[\w-]+)?/g,
  /(:\/\/[^\s:/@]{1,80}:)[^\s@/]{4,}(?=@)/g,
  /((?:mật khẩu|mat khau|password|passwd|pass|token|api[ _-]?key|secret)\s*(?:là|la|is|[:=])\s*)[^\s<>"'`]{6,}/giu,
];
export const maskSecrets = (text) => SECRETS.reduce((out, re) => out.replace(re, (all, lead) => (typeof lead === "string" ? `${lead}[đã che]` : "[đã che]")), String(text));
