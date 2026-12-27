// A local transport can point to a cloud model. Native metadata and
// compatibility listings use different names for the same declarations.
export function reportsRemote(value: unknown) {
  if (!value || typeof value !== "object") return false;
  const record = value as Record<string,unknown>;
  return ["remote","remote_model","remote_host","remoteModel","remoteHost","cloud"].some(
    key=>record[key] != null && record[key] !== false && record[key] !== "",
  );
}
