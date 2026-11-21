import { PasswordInput } from "./password-input";
import { SearchField } from "./search-field";
import { InlineSelect } from "./inline-select";
import { useWindowVisibility } from "./window-visibility";
import React, { useEffect, useId, useRef, useState } from "react";
import {
  Download,
  Plus,
  RefreshCw,
  Check,
  Activity,
  Server,
  Trash2,
  Pencil,
  LoaderCircle,
  Square,
  Copy,
  ArrowRight,
  X,
  Route,
} from "lucide-react";
import { api, writeClipboard } from "./api";
import { SafetyMessage } from "./safety-message";
import { LocalConfigImport } from "./local-config-import";
import { getClientContext } from "./client-context.mjs";
import { ProxyYAMLInput } from "./proxy-yaml-input";
import "./proxy.css";

const bytes = (v) => {
  const n = Math.max(0, Number(v) || 0);
  if (n < 1024) return `${n.toFixed(0)} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KiB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MiB`;
  return `${(n / 1024 ** 3).toFixed(2)} GiB`;
};
function usageLabel(raw) {
  const values = Object.fromEntries(
    (raw || "").split(";").map((v) => v.trim().split("=")),
  );
  const used = Number(values.upload || 0) + Number(values.download || 0);
  return [
    values.total ? `${bytes(used)} / ${bytes(values.total)}` : "",
    Number(values.expire) > 0
      ? `到期 ${new Date(Number(values.expire) * 1000).toLocaleDateString()}`
      : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
const emptyForm = {
  name: "",
  url: "",
  content: "",
  interval_hours: 24,
};
const proxyAgentPrompt = `请将本机 Cage 的最终出口设为【节点名称】。以下命令中的 cage 代表安装包里的后台 CLI，请用它的实际路径执行。
先运行 cage agent capabilities 核对当前版本支持的操作，再用 cage agent call proxy.status 从 sources 中按名称找到节点 ID。找不到时，请引导我在“添加来源”中导入。重名时，请让我选定具体节点。
运行 cage agent call status，结合 vm_running 和 safety.gate.reason 核对联网状态。已手动暂停时保留暂停，只报告状态。首次配置或客机尚未启动时，network_open 可以为 false。若外网关闭的原因仍不明确，先问我是否允许应用节点并恢复联网。若首次应用会重启正在运行的客机，请先提醒我并等我确认。
若 selected 已是目标节点且 active 为 true，无需重新应用。需要应用时，按现有 route 选择下面一条命令，将示例中的 ID 换成实际 ID，通过标准输入传入 JSON。
单节点：cage agent call proxy.select --input - --wait 2m，输入 {"node_id":"目标ID"}。
已有中转链：cage agent call proxy.route --input - --wait 2m，输入 {"node_ids":["中转ID","目标ID"]}。保留 route 中全部中转 ID 和顺序，只替换最后一个 ID。
最后用 cage agent call proxy.status 读回 selected，按 ID 核对节点名称，并分别报告代理是否已应用（active）和客机外网是否已放行（network_open）。若任务失败或超时，请报告原因，先核对状态再决定下一步。请勿在对话中回显订阅地址或凭据。`;

const emptyManual = {
  name: "",
  type: "socks5",
  server: "",
  port: "1080",
  username: "",
  password: "",
  sshAuth: "password",
  privateKey: "",
  passphrase: "",
  hostKey: "",
};

export function ProxySettings({ status, onApplied, onConfirm, onDirty, initializing = false }) {
  const windowVisible = useWindowVisibility();
  const proxyPasswordId = useId();
  const [proxy, setProxy] = useState(null),
    [tab, setTab] = useState("nodes"),
    [search, setSearch] = useState(""),
    [source, setSource] = useState(""),
    [form, setForm] = useState(null),
    [mode, setMode] = useState("url"),
    [error, setError] = useState(""),
    [pending, setPending] = useState(""),
    [notice, setNotice] = useState(""),
    [delays, setDelays] = useState({}),
    [fastest, setFastest] = useState(""),
    [nodeEdit, setNodeEdit] = useState({ id: "", server: "", port: "" }),
    [connections, setConnections] = useState({ connections: [] }),
    [logs, setLogs] = useState([]),
    [port, setPort] = useState("17896"),
    [rates, setRates] = useState({ up: 0, down: 0 });
  const [manual, setManual] = useState(emptyManual);
  const [routeDraft, setRouteDraft] = useState(null);
  const [promptCopyState, setPromptCopyState] = useState("");
  const [readingFile, setReadingFile] = useState(false);
  const alive = useRef(true),
    loading = useRef(false),
    latest = useRef(null),
    measuring = useRef(false),
    portDirty = useRef(false);
  const reload = async () => {
    const value = await api("/proxy");
    if (alive.current) {
      setProxy(value);
      if (!portDirty.current) setPort(String(value.port));
    }
    return value;
  };
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);
  useEffect(() => {
    if (!windowVisible) return;
    const tick = async () => {
      if (loading.current) return;
      loading.current = true;
      try {
        await reload();
      } catch (e) {
        if (alive.current) setError(e.message);
      } finally {
        loading.current = false;
      }
    };
    tick();
    const timer = setInterval(tick, 4000);
    return () => {
      clearInterval(timer);
    };
  }, [windowVisible]);
  useEffect(() => {
    if (!windowVisible || (tab !== "connections" && tab !== "diagnostics")) return;
    let cancelled = false;
    const tick = async () => {
      try {
        if (tab === "diagnostics") {
          const result = await api("/proxy/logs");
          if (!cancelled) setLogs(result.lines);
        } else {
          const result = await api("/proxy/connections"),
            now = Date.now();
          if (cancelled) return;
          if (latest.current) {
            const seconds = (now - latest.current.time) / 1000;
            if (seconds > 0)
              setRates({
                up: Math.max(
                  0,
                  (result.uploadTotal - latest.current.uploadTotal) / seconds,
                ),
                down: Math.max(
                  0,
                  (result.downloadTotal - latest.current.downloadTotal) /
                    seconds,
                ),
              });
          }
          latest.current = { ...result, time: now };
          setConnections(result);
        }
      } catch (e) {
        if (!cancelled) setError(e.message);
      }
    };
    tick();
    const timer = setInterval(tick, 3000);
    return () => {
      cancelled = true;
      clearInterval(timer);
      latest.current = null;
    };
  }, [tab, windowVisible]);
  const busy = Boolean(pending) || Boolean(status.job?.running);
  const mutate = async (action, input = {}) => {
    setError("");
    setNotice("");
    setPending(action);
    try {
      const job = await api(`/proxy/${action}`, input);
      let current;
      do {
        await new Promise((resolve) => setTimeout(resolve, 500));
        current = (await api("/status")).job;
        if (current.id !== job.id)
          throw new Error("操作已被其他任务替代，请查看当前状态");
      } while (current.running);
      portDirty.current = false;
      const updated = await reload();
      await onApplied();
      if (current.error) throw new Error(current.error);
      if (alive.current) {
        setForm(null);
        setManual(emptyManual);
        if (action === "route" || action === "select") setRouteDraft(null);
        const importedSource =
          action === "import"
            ? updated.sources.at(-1)
            : action === "refresh"
              ? updated.sources.find((source) => source.id === input.id)
              : null;
        setNotice(
          importedSource
            ? `已导入 ${importedSource.nodes.length} 个节点，跳过 ${importedSource.skipped?.length || 0} 个${importedSource.skipped?.length ? "；可在来源下查看跳过原因" : ""}`
            : current.message || "已完成",
        );
        setDelays({});
      }
    } catch (e) {
      if (alive.current) setError(e.message);
    } finally {
      if (alive.current) setPending("");
    }
  };
  const applyRoute = async (nodeIDs) => {
    if (
      !proxy.active &&
      status.vm_running &&
      !(await onConfirm({
        title: "启用内置代理并重启环境？",
        body: "首次启用或修改代理端口需要重启，当前终端会结束。后续只切换节点会保留终端进程，但网络连接会重新建立。",
        confirm: "启用并重启",
      }))
    )
      return;
    mutate("route", { node_ids: nodeIDs, port: Number(port) });
  };
  const measure = async (ids) => {
    if (measuring.current) return;
    measuring.current = true;
    setPending("delay");
    setError("");
    try {
      const timings = {};
      if (ids.length > 1) setFastest("");
      // The running proxy handles at most four nodes concurrently.
      for (let offset = 0; offset < ids.length && alive.current; offset += 16) {
        const chunk = ids.slice(offset, offset + 16);
        const labels = {};
        try {
          const { results } = await api("/proxy/delay", { node_ids: chunk });
          for (const result of results) {
            if (result.delay > 0) timings[result.node_id] = result.delay;
            labels[result.node_id] = result.error || `${result.delay} ms`;
          }
        } catch (error) {
          for (const id of chunk) labels[id] = error.message || "测速失败";
        }
        if (alive.current) setDelays((old) => ({ ...old, ...labels }));
      }
      // Offer the fastest node as a draft only; applying it stays explicit and
      // runs the usual exit and network checks.
      if (ids.length > 1 && alive.current) {
        const best = Object.entries(timings).sort((a, b) => a[1] - b[1])[0];
        setFastest(best ? best[0] : "");
      }
    } finally {
      measuring.current = false;
      if (alive.current) setPending("");
    }
  };
  const submit = async () => {
    let value = {
      id: form.id || "",
      // Pasted node data has no file name to borrow; an empty name used to
      // leave "导入并验证" disabled with no visible reason (#410).
      name: form.name.trim() || (mode === "file" && !form.id ? "本地导入" : form.name),
      url: form.url,
      content: form.content,
      interval_hours: form.interval_hours,
    };
    if (mode === "manual" && !form.id) {
      if (!manualValid) return;
      const node = {
        name: manual.name.trim(),
        type: manual.type,
        server: manual.server.trim(),
        port: Number(manual.port),
        username: manual.username.trim(),
      };
      if (manual.type === "ssh" && manual.sshAuth === "private-key") {
        node["private-key"] = manual.privateKey;
        if (manual.passphrase) node["private-key-passphrase"] = manual.passphrase;
      } else {
        node.password = manual.password;
      }
      if (manual.type === "ssh" && manual.hostKey.trim())
        node["host-key"] = manual.hostKey.split(/\r?\n/).map((key) => key.trim()).filter(Boolean);
      value = {
        ...form,
        name: form.name || node.name,
        url: "",
        content: JSON.stringify({ proxies: [node] }),
        interval_hours: 0,
      };
    }
    if (form.id && !form.remote && form.content.trim()) {
      // A local source is updated in place from new YAML; node IDs, the
      // selection and exit rules follow unchanged node names (#507).
      const id = form.id, content = form.content;
      if (await mutate("edit", value)) await mutate("refresh", { id, content });
      return;
    }
    mutate(form.id ? "edit" : "import", value);
  };
  const editNodeAddress = () => {
    const port = Number(nodeEdit.port);
    if (!nodeEdit.id || !nodeEdit.server.trim() || !Number.isInteger(port) || port < 1 || port > 65535) return;
    mutate("edit-node", { id: form.id, node_id: nodeEdit.id, server: nodeEdit.server.trim(), server_port: port });
  };
  const savedRoute = proxy?.route?.length
    ? proxy.route
    : proxy?.selected
      ? [proxy.selected]
      : [""];
  const route = routeDraft ?? savedRoute;
  const routeChanged = JSON.stringify(route) !== JSON.stringify(savedRoute);
  const manualSSH = manual.type === "ssh";
  const manualValid = Boolean(
    manual.name.trim() && manual.server.trim() &&
    Number.isInteger(Number(manual.port)) && Number(manual.port) > 0 && Number(manual.port) <= 65535 &&
    (!manualSSH || manual.username.trim() &&
      (manual.sshAuth === "password" ? manual.password : manual.privateKey.includes("PRIVATE KEY"))),
  );
  useEffect(() => {
    onDirty?.(routeChanged || initializing && Boolean(form));
    return () => onDirty?.(false);
  }, [onDirty, routeChanged, initializing, Boolean(form)]);
  if (!proxy)
    return <div className="proxy-loading" role={error ? "alert" : "status"}>{error || "正在读取代理配置…"}</div>;
  const allNodes = proxy.sources.flatMap((s) =>
    s.nodes.map((n) => ({ ...n, source: s.name, sourceID: s.id })),
  );
  const selected = allNodes.find((n) => n.id === proxy.selected);
  const routeValid =
    route.every((id) => allNodes.some((n) => n.id === id)) &&
    new Set(route).size === route.length;
  const routeName = (id) => allNodes.find((n) => n.id === id)?.name || "待选择";
  const updateHop = (index, id) =>
    setRouteDraft(route.map((current, i) => (i === index ? id : current)));
  const nodes = allNodes.filter(
    (n) =>
      (!source || n.sourceID === source) &&
      `${n.name} ${n.source} ${n.type}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  return (
    <div className="proxy-manager">
      <div className="section-title">
        <div className="proxy-heading">
          <h3>内置代理</h3>
          <button
            type="button"
            title="复制给本机 AI 助手的代理配置提示词"
            onClick={async () => {
              try {
                await writeClipboard(proxyAgentPrompt);
                setPromptCopyState("copied");
              } catch {
                setPromptCopyState("manual");
              }
            }}
          >
            <Copy size={14} aria-hidden="true" />
            复制配置提示词
          </button>
        </div>
        <p>Cage 内的程序共用此出口，可按需添加中转。</p>
      </div>
      {promptCopyState === "copied" && (
        <p className="field-help" role="status">已复制。粘贴给本机 AI 助手，把【节点名称】换成要使用的节点。</p>
      )}
      {promptCopyState === "manual" && (
        <>
          <p className="field-help" role="alert">无法写入剪贴板，请复制下方提示词。</p>
          <textarea aria-label="代理配置提示词" readOnly rows={5} value={proxyAgentPrompt} />
        </>
      )}
      <div className="proxy-summary">
        <Server size={22} />
        <div>
          <strong>
            {selected ? `最终出口 · ${selected.name}` : "尚未配置代理节点"}
          </strong>
          {savedRoute.length > 1 && (
            <span className="proxy-current-route">
              当前链路：{savedRoute.map(routeName).join(" → ")}
            </span>
          )}
          <span>
            {proxy.active
              ? proxy.running
                ? "Cage 自带核心运行中"
                : "核心未就绪"
              : "请选择节点后应用，未配置时无法联网"}{" "}
            · 独立端口 {proxy.port}
          </span>
        </div>
        <span className={`proxy-badge ${proxy.network_open ? "online" : ""}`}>
          {proxy.state_label}
        </span>
      </div>
      {proxy.active && status.location && (
        <p className="field-help">
          最近检测出口：{status.location.ip} · {status.location.country}{" "}
          {status.location.city}。联网状态以 Cage 的网络检查结果为准。
        </p>
      )}
      {!proxy.core_available && (
        <div role="alert" className="error-message">
          安装包缺少随附代理核心，请重新构建或安装完整 Cage 应用。
        </div>
      )}
      <p className="field-help">
        仅允许经节点转发的 IPv4 TCP 和 DNS；公网 UDP、IPv6、ICMP
        持续阻断。切换会关闭旧网络连接并重新检查出口。
      </p>
      <div role="tablist" aria-label="代理管理" className="proxy-tabs">
        {[
          ["nodes", "节点"],
          ["sources", "订阅"],
          ["connections", "连接"],
          ["diagnostics", "诊断"],
        ].map(([id, label]) => (
          <button
            key={id}
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "nodes" && (
        <>
          {allNodes.length > 0 && (
            <section
              className="proxy-route"
              aria-labelledby="proxy-route-title"
            >
              <div className="proxy-route-heading">
                <div>
                  <h4 id="proxy-route-title">配置连接方式</h4>
                  <p>直接使用一个出口，或经中转连接住宅代理。</p>
                </div>
                <div
                  className="proxy-route-mode"
                  role="group"
                  aria-label="连接方式"
                >
                  <button
                    type="button"
                    aria-pressed={route.length === 1}
                    disabled={busy}
                    onClick={() => setRouteDraft([route.at(-1)])}
                  >
                    单节点
                  </button>
                  <button
                    type="button"
                    aria-pressed={route.length > 1}
                    disabled={busy}
                    onClick={() => {
                      if (route.length === 1) setRouteDraft(["", route[0]]);
                    }}
                  >
                    链式代理
                  </button>
                </div>
              </div>
              <ol className="proxy-route-hops">
                {route.map((id, index) => {
                  const final = index === route.length - 1;
                  const label = final
                    ? "最终出口"
                    : `中转节点${route.length > 2 ? ` ${index + 1}` : ""}`;
                  return (
                    <li
                      key={index}
                      className={`proxy-route-hop ${final ? "is-exit" : ""}`}
                    >
                      <span className="proxy-hop-number" aria-hidden="true">
                        {index + 1}
                      </span>
                      <div className="proxy-hop-control">
                        <label htmlFor={`proxy-hop-${index}`}>{label}</label>
                        <InlineSelect
                          id={`proxy-hop-${index}`}
                          aria-label={label}
                          value={id}
                          disabled={busy}
                          onValueChange={(next) => updateHop(index, next)}
                        >
                          <option value="" disabled>
                            请选择{label}
                          </option>
                          {Boolean(id) &&
                            !allNodes.some((n) => n.id === id) && (
                              <option value={id} disabled>
                                节点已被移除，请重新选择
                              </option>
                            )}
                          {proxy.sources.map((src) => (
                            <optgroup key={src.id} label={src.name}>
                              {src.nodes.map((n) => (
                                <option
                                  key={n.id}
                                  value={n.id}
                                  disabled={route.some(
                                    (hop, i) => i !== index && hop === n.id,
                                  )}
                                >
                                  {n.name}
                                </option>
                              ))}
                            </optgroup>
                          ))}
                        </InlineSelect>
                        {final && <small>目标网站看到此节点的出口 IP</small>}
                      </div>
                      {!final && (
                        <button
                          className="icon-button proxy-hop-remove"
                          type="button"
                          disabled={busy}
                          aria-label={`移除${label}`}
                          title={`移除${label}`}
                          onClick={() =>
                            setRouteDraft(route.filter((_, i) => i !== index))
                          }
                        >
                          <X size={15} />
                        </button>
                      )}
                    </li>
                  );
                })}
              </ol>
              {route.length > 1 && route.length < allNodes.length && (
                <button
                  type="button"
                  className="proxy-route-add"
                  disabled={busy || route.length >= allNodes.length}
                  onClick={() =>
                    setRouteDraft([...route.slice(0, -1), "", route.at(-1)])
                  }
                >
                  <Plus size={14} />
                  添加中转
                </button>
              )}
              <div className="proxy-route-preview" aria-label="待应用链路">
                <Route size={16} aria-hidden="true" />
                <span>Cage</span>
                {route.map((id, index) => (
                  <React.Fragment key={index}>
                    <ArrowRight size={13} aria-hidden="true" />
                    <strong>{routeName(id)}</strong>
                  </React.Fragment>
                ))}
                <ArrowRight size={13} aria-hidden="true" />
                <span>目标网站</span>
              </div>
              <div className="proxy-route-actions">
                <span aria-live="polite">
                  {routeChanged
                    ? "有未应用的代理修改"
                    : proxy.active
                      ? "当前配置已应用"
                      : "选择完成后应用代理"}
                </span>
                <div>
                  {routeDraft !== null && (
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => setRouteDraft(null)}
                    >
                      撤销修改
                    </button>
                  )}
                  <button
                    type="button"
                    className={routeChanged || !proxy.active ? "primary" : ""}
                    disabled={busy || !proxy.core_available || !routeValid}
                    onClick={() => applyRoute(route)}
                  >
                    {pending === "route" ? (
                      <LoaderCircle size={14} className="spin" />
                    ) : !routeChanged && proxy.active ? (
                      <RefreshCw size={14} />
                    ) : (
                      <Check size={14} />
                    )}
                    {routeChanged || !proxy.active ? "应用代理" : "重新应用"}
                  </button>
                </div>
              </div>
              {proxy.route_error && proxy.route_error !== error && (
                <p role="alert" className="proxy-source-error">
                  <SafetyMessage message={proxy.route_error} />
                </p>
              )}
              {error && (
                <div role="alert" className="error-message">
                  <SafetyMessage message={error} />
                </div>
              )}
            </section>
          )}
          {allNodes.length > 0 && (
            <div className="proxy-node-heading">
              <h4>可用节点</h4>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  setTab("sources");
                  setForm({ ...emptyForm });
                  setMode("url");
                }}
              >
                <Plus size={14} />
                添加来源
              </button>
            </div>
          )}
          <div className="proxy-toolbar">
            <SearchField label="搜索节点" placeholder="节点、来源或协议" value={search} onValueChange={setSearch} />
            <InlineSelect
              aria-label="节点来源"
              value={source}
              onValueChange={(next) => setSource(next)}
            >
              <option value="">全部来源</option>
              {proxy.sources.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </InlineSelect>
            <button
              disabled={busy || !proxy.running || !nodes.length}
              title="检测 HTTP 往返延迟，通常不含建连开销，不代表网页首开耗时"
              onClick={() => measure(nodes.map((n) => n.id))}
            >
              <Activity size={14} />
              测速
            </button>
            {fastest && fastest !== route.at(-1) && allNodes.some((n) => n.id === fastest) && (
              <button
                disabled={busy}
                title={"把测速最快的节点设为待应用的出口；点击「应用代理」后才会切换并重新检查网络"}
                onClick={() => setRouteDraft([fastest])}
              >
                <Check size={14} />
                {`选用最快：${routeName(fastest)}`}
              </button>
            )}
          </div>
          {!allNodes.length ? (
            <div className="proxy-empty">
              <Download size={26} />
              <strong>添加第一份节点来源</strong>
              <p>支持 Clash/Mihomo 订阅、分享链接或手动添加节点。</p>
              <button
                onClick={() => {
                  setTab("sources");
                  setForm({ ...emptyForm });
                  setMode("url");
                }}
              >
                <Plus size={15} />
                添加来源
              </button>
            </div>
          ) : (
            <div className="proxy-node-list">
              {nodes.map((n) => (
                <div
                  className={`proxy-node ${n.id === route.at(-1) ? "selected" : ""}`}
                  key={n.id}
                >
                  <button
                    className="proxy-node-choice"
                    disabled={
                      busy ||
                      !proxy.core_available ||
                      route.slice(0, -1).includes(n.id)
                    }
                    title={
                      route.slice(0, -1).includes(n.id)
                        ? "此节点已用作中转"
                        : "选为最终出口，点击应用代理后生效"
                    }
                    onClick={() => updateHop(route.length - 1, n.id)}
                    aria-pressed={n.id === route.at(-1)}
                    aria-label={`选择节点 ${n.name}`}
                  >
                    <span className="proxy-radio">
                      {n.id === route.at(-1) && <Check size={12} />}
                    </span>
                    <span>
                      <strong>{n.name}</strong>
                      <small>
                        {n.source} · {n.type.toUpperCase()}
                      </small>
                    </span>
                  </button>
                  {savedRoute.includes(n.id) && (
                    <span className="proxy-node-role">
                      {n.id === proxy.selected ? "当前出口" : "当前中转"}
                    </span>
                  )}
                  <span className="proxy-delay">
                    {delays[n.id] || "未测速"}
                  </span>
                  <button
                    aria-label={`测速 ${n.name}`}
                    title="检测此节点到 www.gstatic.com 的 HTTP 往返延迟，通常不含建连开销，不代表网页首开耗时"
                    disabled={busy || !proxy.running}
                    onClick={() => measure([n.id])}
                  >
                    <Activity size={14} />
                  </button>
                </div>
              ))}
              {!nodes.length && (
                <p className="field-help">没有符合搜索条件的节点。</p>
              )}
            </div>
          )}
        </>
      )}
      {tab === "sources" && (
        <>
          <div className="proxy-toolbar">
            <span>
              {proxy.sources.length} 个来源 · {allNodes.length} 个节点
            </span>
            <button
              disabled={busy}
              onClick={() => {
                setForm({ ...emptyForm });
                setMode("url");
              }}
            >
              <Plus size={14} />
              添加来源
            </button>
          </div>
          {proxy.sources.map((s) => (
            <div className="proxy-source" key={s.id}>
              <div>
                <strong>{s.name}</strong>
                <small>
                  {s.remote ? s.host : "本地导入"} · {s.nodes.length} 个节点 ·{" "}
                  {s.interval_hours && s.remote
                    ? `每 ${s.interval_hours} 小时更新`
                    : "手动更新"}
                </small>
                <small>
                  更新于 {new Date(s.updated_at).toLocaleString()}
                  {usageLabel(s.usage) && ` · ${usageLabel(s.usage)}`}
                </small>
                {s.error && (
                  <span className="proxy-source-error">{s.error}</span>
                )}
                {s.skipped?.length > 0 && (
                  <div className="proxy-source-skipped">
                    <strong>
                      已导入 {s.nodes.length} 个节点，跳过 {s.skipped.length} 个
                    </strong>
                    <ul>
                      {s.skipped.map((issue) => (
                        <li key={issue.index}>
                          第 {issue.index} 个节点
                          {issue.name && `「${issue.name}」`}
                          {issue.type && `（${issue.type}）`}：{issue.reason}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
              <div className="proxy-source-actions">
                {s.remote && (
                  <button
                    disabled={busy}
                    aria-label={`更新 ${s.name}`}
                    onClick={() => mutate("refresh", { id: s.id })}
                  >
                    <RefreshCw size={14} />
                  </button>
                )}
                <button
                  disabled={busy}
                  aria-label={`编辑 ${s.name}`}
                  onClick={() => {
                    setForm({
                      ...emptyForm,
                      id: s.id,
                      name: s.name,
                      interval_hours: s.interval_hours,
                      remote: s.remote,
                    });
                    const first = !s.remote && s.nodes[0];
                    setNodeEdit(first ? { id: first.id, server: String(first.server ?? ""), port: String(first.port ?? "") } : { id: "", server: "", port: "" });
                    setMode("url");
                  }}
                >
                  <Pencil size={14} />
                </button>
                <button
                  disabled={busy}
                  aria-label={`删除 ${s.name}`}
                  onClick={async () => {
                    if (
                      await onConfirm({
                        title: `删除来源“${s.name}”？`,
                        body: s.nodes.some((n) => n.id === proxy.selected)
                          ? "当前节点来自此来源。删除后 Cage 会保持离线，直到你选择其他节点。"
                          : "将移除此来源及其节点，本地项目文件不受影响。",
                        confirm: "删除来源",
                      })
                    )
                      mutate("delete", { id: s.id });
                  }}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            </div>
          ))}
          {form && (
            <div className="proxy-import">
              <h4>{form.id ? "编辑来源" : "添加节点来源"}</h4>
              {!form.id && (
                <div className="proxy-tabs">
                  {[
                    ["url", "订阅链接"],
                    ["file", "本地 YAML"],
                    ["manual", "手动节点"],
                  ].map(([id, label]) => (
                    <button
                      key={id}
                      className={mode === id ? "selected" : ""}
                      onClick={() => {
                        setMode(id);
                        setForm((old) => ({ ...old, content: "", url: "" }));
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              )}
              <label>
                来源名称
                <input
                  value={form.name}
                  maxLength={100}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="例如：日常代理"
                />
              </label>
              {mode === "url" && (!form.id || form.remote) && (
                <div className="proxy-import-pair proxy-subscription-fields">
                  <label>
                    {form.id ? "新订阅链接（留空保留）" : "订阅链接"}
                    <input
                      value={form.url}
                      type="url"
                      autoComplete="off"
                      onChange={(e) =>
                        setForm({ ...form, url: e.target.value })
                      }
                      placeholder="https://…"
                    />
                  </label>
                  <label>
                    自动更新间隔
                    <InlineSelect
                      aria-label="自动更新间隔"
                      value={form.interval_hours}
                      onValueChange={(next) =>
                        setForm({
                          ...form,
                          interval_hours: Number(next),
                        })
                      }
                    >
                      {[
                        [0, "仅手动更新"],
                        [1, "每小时"],
                        [6, "每 6 小时"],
                        [24, "每天"],
                        [168, "每周"],
                      ].map(([v, label]) => (
                        <option value={v} key={v}>
                          {label}
                        </option>
                      ))}
                    </InlineSelect>
                  </label>
                </div>
              )}
              {form.id && !form.remote && (() => {
                const source = proxy.sources.find((src) => src.id === form.id);
                const nodesOfSource = source?.nodes ?? [];
                return (
                  <>
                    <div className="proxy-node-edit">
                      <strong>{"修改节点地址"}</strong>
                      <div className="field-row">
                        <label>
                          {"节点"}
                          <select
                            value={nodeEdit.id}
                            disabled={busy}
                            onChange={(e) => {
                              const n = nodesOfSource.find((x) => x.id === e.target.value);
                              setNodeEdit({ id: e.target.value, server: String(n?.server ?? ""), port: String(n?.port ?? "") });
                            }}
                          >
                            {nodesOfSource.map((n) => (
                              <option key={n.id} value={n.id}>{n.name}</option>
                            ))}
                          </select>
                        </label>
                        <label>
                          {"服务器"}
                          <input value={nodeEdit.server} disabled={busy} onChange={(e) => setNodeEdit({ ...nodeEdit, server: e.target.value })} />
                        </label>
                        <label>
                          {"端口"}
                          <input inputMode="numeric" value={nodeEdit.port} disabled={busy} onChange={(e) => setNodeEdit({ ...nodeEdit, port: e.target.value })} />
                        </label>
                      </div>
                      <p className="field-help">{"只修改服务器和端口，认证信息与协议参数保持不变；修改后需重新通过出口检查。"}</p>
                      <button type="button" disabled={busy || !nodeEdit.id || !nodeEdit.server.trim() || !nodeEdit.port} onClick={editNodeAddress}>
                        {"保存地址"}
                      </button>
                    </div>
                    <p className="field-help">{"可粘贴或选择新的 YAML 更新此来源；名称不变的节点保留选择与出口规则。留空则只修改名称。"}</p>
                    <ProxyYAMLInput
                      content={form.content}
                      disabled={busy}
                      onReadingChange={setReadingFile}
                      onContentChange={(content) => setForm((old) => ({ ...old, content }))}
                      onFileRead={(_, content) => setForm((old) => ({ ...old, content }))}
                    />
                  </>
                );
              })()}
              {mode === "file" && !form.id && getClientContext().mode === "local" && (
                <LocalConfigImport busy={busy} onImport={(id) => mutate("import-local", { id })} />
              )}
              {mode === "file" && !form.id && (
                <ProxyYAMLInput
                  content={form.content}
                  disabled={busy}
                  onReadingChange={setReadingFile}
                  onContentChange={(content) =>
                    setForm((old) => ({ ...old, content }))
                  }
                  onFileRead={(value, content) =>
                    setForm((old) => ({
                      ...old,
                      content,
                      name:
                        old.name ||
                        value.name.replace(/\.[^.]+$/, "").slice(0, 100),
                      interval_hours: 0,
                    }))
                  }
                />
              )}
              {mode === "manual" && !form.id && (
                <>
                  <div className="proxy-import-pair">
                    <label>
                      节点名称
                      <input
                        value={manual.name}
                        onChange={(e) =>
                          setManual({ ...manual, name: e.target.value })
                        }
                      />
                    </label>
                    <label>
                      协议
                      <InlineSelect
                        inline={!initializing}
                        aria-label="协议"
                        value={manual.type}
                        onValueChange={(next) =>
                          setManual({
                            ...manual,
                            type: next,
                            port: manual.port === (manualSSH ? "22" : "1080")
                              ? next === "ssh" ? "22" : "1080"
                              : manual.port,
                          })
                        }
                      >
                        <option value="socks5">SOCKS5</option>
                        <option value="http">HTTP CONNECT</option>
                        <option value="ssh">SSH</option>
                      </InlineSelect>
                    </label>
                  </div>
                  <div className="proxy-import-pair">
                    <label>
                      服务器
                      <input
                        value={manual.server}
                        onChange={(e) =>
                          setManual({ ...manual, server: e.target.value })
                        }
                        placeholder="域名或 IP"
                      />
                    </label>
                    <label>
                      端口
                      <input
                        type="number"
                        min="1"
                        max="65535"
                        value={manual.port}
                        onChange={(e) =>
                          setManual({ ...manual, port: e.target.value })
                        }
                      />
                    </label>
                  </div>
                  {manualSSH && (
                    <label>
                      认证方式
                      <InlineSelect
                        inline={!initializing}
                        aria-label="认证方式"
                        value={manual.sshAuth}
                        onValueChange={(next) => setManual({
                          ...manual, sshAuth: next,
                          ...(next !== manual.sshAuth ? { password: "", privateKey: "", passphrase: "" } : {}),
                        })}
                      >
                        <option value="password">密码</option>
                        <option value="private-key">私钥</option>
                      </InlineSelect>
                    </label>
                  )}
                  <div className="proxy-import-pair">
                    <label>
                      {manualSSH ? "用户名（必填）" : "用户名"}
                      <input
                        value={manual.username}
                        autoComplete="off"
                        onChange={(e) =>
                          setManual({ ...manual, username: e.target.value })
                        }
                      />
                    </label>
                    {(!manualSSH || manual.sshAuth === "password") && <div className="secret-field">
                      <label htmlFor={proxyPasswordId}>{manualSSH ? "密码（必填）" : "密码"}</label>
                      <PasswordInput
                        id={proxyPasswordId}
                        label="代理密码"
                        disabled={busy}
                        value={manual.password}
                        autoComplete="new-password"
                        onChange={(e) =>
                          setManual({ ...manual, password: e.target.value })
                        }
                      />
                    </div>}
                  </div>
                  {manualSSH && <>
                    {manual.sshAuth === "private-key" && <>
                      <label>
                        私钥内容（必填）
                        <textarea
                          aria-label="私钥内容（必填）"
                          value={manual.privateKey}
                          rows={7}
                          spellCheck={false}
                          autoComplete="off"
                          autoCapitalize="none"
                          onChange={(e) => setManual({ ...manual, privateKey: e.target.value })}
                          placeholder="-----BEGIN OPENSSH PRIVATE KEY-----"
                        />
                      </label>
                      <p className="field-help">粘贴完整 PEM / OpenSSH 私钥内容，不支持填写本机文件路径。</p>
                      <label>
                        私钥口令（可选）
                        <input
                          type="password"
                          value={manual.passphrase}
                          autoComplete="new-password"
                          onChange={(e) => setManual({ ...manual, passphrase: e.target.value })}
                        />
                      </label>
                    </>}
                    <label>
                      服务器公钥（可选，建议填写）
                      <textarea
                        aria-label="服务器公钥（可选，建议填写）"
                        value={manual.hostKey}
                        rows={2}
                        spellCheck={false}
                        autoCapitalize="none"
                        onChange={(e) => setManual({ ...manual, hostKey: e.target.value })}
                        placeholder="ssh-ed25519 AAAA…"
                      />
                    </label>
                    <p className="field-help">填写可信的服务器公钥以核对服务器身份，每行一条；留空时不校验服务器身份。SSH 仅转发 TCP。</p>
                  </>}
                </>
              )}
              <div className="proxy-form-actions">
                <button disabled={busy} onClick={() => { setForm(null); setManual(emptyManual); }}>
                  取消
                </button>
                <button
                  className="primary"
                  disabled={
                    busy ||
                    readingFile ||
                    (!form.id &&
                      (mode === "url"
                        ? !form.url || !form.name
                        : mode === "file"
                          ? !form.content.trim()
                          : !manualValid))
                  }
                  onClick={submit}
                >
                  {form.id ? "保存来源" : "导入并验证"}
                </button>
              </div>
            </div>
          )}
        </>
      )}
      {tab === "connections" && (
        <>
          <div className="proxy-metrics">
            <span>
              上传 <strong>{bytes(rates.up)}/s</strong>
              <small>累计 {bytes(connections.uploadTotal)}</small>
            </span>
            <span>
              下载 <strong>{bytes(rates.down)}/s</strong>
              <small>累计 {bytes(connections.downloadTotal)}</small>
            </span>
          </div>
          <p className="field-help">
            流量统计包含 Cage 检测请求，重启代理核心后清零。
          </p>
          <div className="proxy-node-list">
            {connections.connections.map((c) => (
              <div className="proxy-connection" key={c.id}>
                <span>
                  {c.host}:{c.port}
                  <small>{c.network}</small>
                </span>
                <small>
                  ↑ {bytes(c.upload)} · ↓ {bytes(c.download)}
                </small>
              </div>
            ))}
            {!connections.connections.length && (
              <p className="proxy-empty">暂无活动连接</p>
            )}
          </div>
        </>
      )}
      {tab === "diagnostics" && (
        <>
          <p className="field-help">
            随附核心 {proxy.version || "未运行"}。以下为 Cage
            状态摘要；含凭据风险的核心原始日志不向页面公开。
          </p>
          <div className="proxy-diagnostics" role="log">
            {logs.map((line, i) => (
              <div key={i}>{line}</div>
            ))}
          </div>
          <label>
            独立代理端口
            <input
              type="number"
              min="1024"
              max="65535"
              value={port}
              onChange={(e) => {
                portDirty.current = true;
                setPort(e.target.value);
              }}
            />
          </label>
          <div className="proxy-toolbar">
            <button
              disabled={busy || !selected}
              onClick={async () => {
                if (
                  Number(port) !== proxy.port &&
                  status.vm_running &&
                  !(await onConfirm({
                    title: "更换代理端口并重启环境？",
                    body: "端口变化需要重启环境，当前终端会结束。",
                    confirm: "更换并重启",
                  }))
                )
                  return;
                mutate("restart", { port: Number(port) });
              }}
            >
              <RefreshCw size={14} />
              应用端口并重启核心
            </button>
            <button
              disabled={busy || !proxy.running}
              onClick={() => mutate("stop")}
            >
              <Square size={14} />
              停止核心
            </button>
          </div>
          <p className="field-help">
            Cage 不配置系统代理或主机 TUN。其他代理的 TUN 可能影响出口，请核对实际路由。
          </p>
        </>
      )}
      {pending && (
        <p className="proxy-progress" role="status">
          <LoaderCircle size={14} className="spin" />
          {pending === "delay"
            ? "正在检测节点延迟…"
            : status.job?.message || "正在处理…"}
        </p>
      )}
      {error && !(tab === "nodes" && allNodes.length > 0) && (
        <div role="alert" className="error-message">
          <SafetyMessage message={error} />
        </div>
      )}
      {notice && (
        <p role="status" className="proxy-notice">
          <Check size={14} />
          {notice}
        </p>
      )}
      <section
        id="proxy-help"
        className="proxy-help"
        aria-labelledby="proxy-help-title"
      >
        <h4 id="proxy-help-title">代理使用说明</h4>
        <p className="proxy-help-intro">
          Cage 自带代理核心。请准备自己的订阅或节点，无需另装 Clash。
        </p>
        <ol className="proxy-help-steps">
          <li>
            <strong>导入你的代理</strong>
            <p>在「订阅」中添加来源、命名并选择导入方式。</p>
            <ul>
              <li>
                <strong>订阅链接：</strong>从代理服务商处复制 Clash/Mihomo
                格式的 HTTPS
                订阅地址，粘贴后点击「导入并验证」。
              </li>
              <li>
                <strong>本地 YAML：</strong>拖入或选择配置文件，或粘贴含节点的
                YAML 配置，再点击「导入并验证」。可从已有代理客户端导出配置。
              </li>
              <li>
                <strong>手动节点：</strong>适用于 HTTP CONNECT 或
                SOCKS5。填写节点名称、服务器地址、端口，以及服务商提供的用户名和密码（如有），再点击「导入并验证」。
              </li>
            </ul>
          </li>
          <li>
            <strong>选择节点并启用</strong>
            <p>
              在「节点」中选择出口，再点击「应用代理」。住宅代理无法直连时，可用「链式代理」添加中转，节点可跨订阅。首次启用需重启运行中的环境，后续切换只重连网络。
            </p>
          </li>
          <li>
            <strong>确认可以联网</strong>
            <p>
              {initializing ? "点击「开始安装」，安装后查看网络检查结果。" : "返回首页启动环境，查看联网状态。"}「测速」显示节点延迟。浏览器、终端和开发工具共用所选节点。
            </p>
          </li>
        </ol>
        <div className="proxy-help-notes">
          <strong>导入失败或无法联网？</strong>
          <p>
            订阅支持 Clash/Mihomo YAML、节点分享链接列表及其 Base64 编码。链接应直接返回节点内容。
          </p>
          <p>
            订阅下载失败时，可检查主机是否能访问订阅地址，或改用本地
            YAML。节点不可用时，换一个节点并查看「诊断」；更换节点后仍需通过出口
            IP 和地区检查。
          </p>
        </div>
      </section>
    </div>
  );
}
