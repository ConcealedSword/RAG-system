export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function splitPath(sourcePath: string): { folder: string; name: string } {
  const normalized = sourcePath.replace(/\//g, "\\");
  const idx = normalized.lastIndexOf("\\");
  if (idx === -1) return { folder: "", name: sourcePath };
  return { folder: normalized.slice(0, idx), name: normalized.slice(idx + 1) };
}
