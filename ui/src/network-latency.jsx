import React, { useEffect, useRef, useState } from "react";
import { Activity } from "lucide-react";
import { api } from "./api";

import { useTranslation } from "./interface-language.mjs";

export function NetworkLatency({ enabled }) {
  const tr = useTranslation();
  const [sample, setSample] = useState(null);
  const [pending, setPending] = useState(false);
  const active = useRef(null);

  useEffect(() => () => active.current?.abort(), []);

  const measure = async () => {
    if (!enabled || active.current) return;
    const controller = new AbortController();
    active.current = controller;
    const { signal } = controller;
    const timeout = setTimeout(() => controller.abort(new DOMException("本次测速超时", "TimeoutError")), 10000);
    setPending(true);
    try {
      const request = (path, body) => api(path, body, undefined, {}, { signal });
      const proxy = await request("/proxy");
      if (!proxy.active || !proxy.running || !proxy.selected) {
        setSample({ label: "延迟 —", detail: "当前代理未连接" });
        return;
      }
      const result = await request("/proxy/delay", { node_id: proxy.selected });
      const current = await request("/proxy");
      if (!current.active || !current.running || current.selected !== proxy.selected ||
          current.revision !== proxy.revision) {
        setSample(null);
      } else if (Number.isFinite(result.delay) && result.delay > 0) {
        setSample({
          label: `${Math.round(result.delay)} ms`,
          detail: `${new Date().toLocaleTimeString()} 测量 · 到 www.gstatic.com 的 HTTP 往返延迟`,
        });
      } else {
        setSample({ label: "未测得延迟", detail: "点击重新测速" });
      }
    } catch (error) {
      if (signal.aborted && signal.reason?.name !== "TimeoutError") return;
      const detail = signal.aborted ? "本次测速超时" : error.message;
      setSample({ label: detail?.includes("超时") ? "测速超时" : "未测得延迟", detail });
    } finally {
      clearTimeout(timeout);
      active.current = null;
      if (!signal.aborted || signal.reason?.name === "TimeoutError") setPending(false);
    }
  };

  const label = !enabled ? "延迟 —" : pending ? "测速中…" : sample?.label || "测延迟";
  return (
    <button
      className="status-latency"
      aria-label={tr("网络延迟：{0}", tr(label))}
      title={tr(enabled ? pending ? "正在测速" : sample?.detail || "点击测量当前节点延迟" : "环境连接后可测速")}
      disabled={!enabled || pending}
      onClick={measure}
    >
      <Activity size={12} />
      <span>{tr(label)}</span>
    </button>
  );
}
