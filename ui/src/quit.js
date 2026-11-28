// Only the stop requested by this window can authorize its automatic exit.
export function stopExitState(status, jobId) {
  const job = status.job;
  if (!jobId || job?.id !== jobId || job.kind !== "stop" || job.running)
    return "waiting";
  if (job.error || job.canceled) return "failed";
  return status.vm_running === false ? "exit" : "waiting";
}

// Once no job is running, vm_running may lag only briefly. A VM that keeps
// reporting running after its stop finished, or a status that no longer names
// this stop, cannot be confirmed; report it instead of waiting forever.
export const stopConfirmationGraceMs = 20000;

// tr is the caller's translator; the literals stay in tr() for the catalogs.
export function stopUnconfirmedMessage(status, jobId, tr = (text) => text) {
  if (status.job?.id === jobId)
    return tr("停止任务已结束，但环境仍显示在运行，无法确认已安全停止。可以重试停止，或仅退出桌面应用。");
  return tr("后台未报告本次停止任务的结果，无法确认环境已停止。可以重试停止，或仅退出桌面应用。");
}

// Exit owns its wait loop: boot failures and a stopped UI poll must not strand it.
export async function stopAndExit({
  stop,
  readStatus,
  readHistory,
  exit,
  isCancelled,
  onStatus,
  timeoutMs = 4 * 60 * 1000,
  delay = () => new Promise((resolve) => setTimeout(resolve, 350)),
  now = () => Date.now(),
  confirmationGraceMs = stopConfirmationGraceMs,
  tr = (text) => text,
}) {
  const controller = new AbortController();
  const { signal } = controller;
  const deadline = setTimeout(() => controller.abort(), timeoutMs);
  let lastStatus;
  let idleSince = null;
  try {
    const job = await stop(signal);
    if (!job.id) throw new Error(tr("停止请求未返回任务编号，请重试。"));
    while (!isCancelled()) {
      signal.throwIfAborted();
      const status = await readStatus(signal);
      if (isCancelled()) return false;
      onStatus(status);
      lastStatus = status;
      let requested = status.job;
      if (requested?.id !== job.id && readHistory) {
        const history = await readHistory(signal);
        if (isCancelled()) return false;
        requested = history.find((entry) => entry.id === job.id);
      }
      signal.throwIfAborted();
      const state = stopExitState({ ...status, job: requested }, job.id);
      if (state === "failed") throw new Error(requested.error || tr("环境停止任务已取消。"));
      if (state === "exit" && !status.job?.running) {
        await exit();
        return true;
      }
      if (status.job?.running) idleSince = null;
      else if (idleSince === null) idleSince = now();
      else if (now() - idleSince >= confirmationGraceMs)
        throw new Error(stopUnconfirmedMessage({ ...status, job: requested }, job.id, tr));
      await delay();
    }
    return false;
  } catch (error) {
    if (isCancelled()) return false;
    if (!signal.aborted) throw error;
    const message = lastStatus?.vm_running ? "环境仍报告为运行中。" : "尚未确认环境已停止。";
    throw new Error(message + "请查看操作详情后重试。");
  } finally {
    clearTimeout(deadline);
  }
}
