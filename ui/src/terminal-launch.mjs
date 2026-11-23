export async function newTerminalKind(kind, command, readAccounts) {
  if (kind !== "claude" || (command || "claude").trim() !== "claude") return kind;
  const { accounts } = await readAccounts();
  if (!Array.isArray(accounts)) throw new Error("无法读取 Claude 账号列表");
  // A fresh installation can use the guest's existing CLI login.
  if (accounts.length === 0 || accounts.some(account => account.enabled && account.status === "ready")) return kind;
  return "claude-login";
}
