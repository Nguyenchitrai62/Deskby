/** Windows' "Copy as path" wraps the path in quotes; a pasted path must work as it is. */
export function unquotePath(text: string): string {
  return text.trim().replace(/^["']|["']$/g, "");
}
