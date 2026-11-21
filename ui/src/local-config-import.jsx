import React, { useEffect, useRef, useState } from "react";
import { api } from "./api";

export function LocalConfigImport({ busy, onImport }) {
  const [configs, setConfigs] = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const request = useRef(null);
  useEffect(() => () => request.current?.abort(), []);

  async function detect() {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setLoading(true);
    setError("");
    setConfigs(null);
    try {
      const result = await api("/proxy/local-configs", undefined, undefined, {}, { signal: controller.signal });
      if (!controller.signal.aborted) setConfigs(result.configs || []);
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure.message);
    } finally {
      if (!controller.signal.aborted) setLoading(false);
    }
  }

  return <div className="proxy-local-import">
    <button type="button" onClick={detect} disabled={busy || loading}>{loading ? "正在查找…" : configs ? "重新检测" : "查找本机配置"}</button>
    {error && <p role="alert" className="proxy-source-error">{error}</p>}
    {configs?.length === 0 && <p className="field-help" role="status">未找到配置，可在下方选择 YAML 文件。</p>}
    {configs?.map(config => <div className="proxy-source" key={config.id}>
      <div><strong>{config.client} · {config.name}</strong>
        <small>{config.error || [config.current && "当前配置", config.nodes + " 个节点", config.skipped > 0 && config.skipped + " 个不兼容", config.refreshable && "可更新订阅"].filter(Boolean).join(" · ")}</small>
        {config.warning && <small>{config.warning}</small>}
      </div>
      <button type="button" disabled={busy || loading || Boolean(config.error)} onClick={() => onImport(config.id)}>导入此配置</button>
    </div>)}
  </div>;
}
