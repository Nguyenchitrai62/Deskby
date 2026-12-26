interface Tree {
  [key: string]: string | Tree;
}

/** Gộp hai cây chuỗi dịch; trùng khoá thì lấy `over`. */
export function mergeResources(base: object, over: object): Tree {
  const result = { ...base } as Tree;
  for (const [key, value] of Object.entries(over) as [string, string | Tree][]) {
    const current = result[key];
    result[key] =
      typeof value === "object" && typeof current === "object"
        ? mergeResources(current, value)
        : value;
  }
  return result;
}
