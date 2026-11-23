# 0.1.48 候选适配记录

2026-11-22。维护分支的已提交基线为 `dd950c0a`（0.1.47）。本次核对上次评审区间 `1804bcab..163b3c5e` 的 18 个主线合并，另核对相关 issue 和 Windows 社区补丁。下表按适配和验收顺序排列。[上游提交范围](https://github.com/Lee-xeo/Claude-Cage/compare/1804bcab...163b3c5e)

## 已适配

| 上游 | 候选行为 | 已验证的范围 |
| --- | --- | --- |
| [#674](https://github.com/Lee-xeo/Claude-Cage/pull/674) | 健康检查临时关闭外网后，核心恢复时安排完整联网复检；用户主动暂停、换配置和复检失败分别处理。状态栏仍由用户单次测速。 | 恢复调度、过期结果、手动暂停、既有出口租约回归。 |
| [#664](https://github.com/Lee-xeo/Claude-Cage/pull/664) | 输入探测等待实际回执；并行探测共享一次按键。 | 延迟回执、并发、超时。宿主输入法切换仍需实机体验。 |
| [#659](https://github.com/Lee-xeo/Claude-Cage/pull/659) | Debian 默认 Desktop 在计划停止时先标记，再通知本服务的应用进程退出；显示服务处理断连。 | Linux 停止标记、正常退出与崩溃、显示控制测试。独立账号实例见下表。 |
| [#658](https://github.com/Lee-xeo/Claude-Cage/pull/658) | Windows 支持发布到被占用的空目录，拒绝普通文件或准备期间变为非空的目录；构建脚本直接调用项目内的 JS 入口。 | 保留现有安装回执、提权与升级回滚协议。15 项事务断言、8 项构建脚本测试通过。 |
| [#661](https://github.com/Lee-xeo/Claude-Cage/pull/661) | 提高 Debian 初始化时 sshd 可接受的并发握手数。 | 模板测试、Debian 13 内 sshd 配置校验及重复执行；生效值为 `64:30:128`。 |
| [#646](https://github.com/Lee-xeo/Claude-Cage/pull/646)、[#680](https://github.com/Lee-xeo/Claude-Cage/issues/680) | 订阅可为本来源节点域名单独指定 HTTPS DNS；本机配置预览显示具体的 DNS 错误。 | Windows 随包 Mihomo 配合本地代理、DNS 和 HTTP 服务验证两个来源、普通节点、业务查询和持久化。 |
| [#657](https://github.com/Lee-xeo/Claude-Cage/pull/657)、[#672](https://github.com/Lee-xeo/Claude-Cage/issues/672) | 按系统路由处理 Tailscale 和私网直连入口，支持发现额外 FlClash 目录并提示加密配置。 | 私网及公网分流、代理链、接口变化、发现和预览；真实 Tailscale/多网卡拓扑待验。 |
| [#665](https://github.com/Lee-xeo/Claude-Cage/pull/665) | 官方 CLI 在默认账号下使用默认配置目录。 | Linux 账号脚本 32 项通过。 |
| [#678](https://github.com/Lee-xeo/Claude-Cage/pull/678) | 保存失败、文件仍可恢复的浏览器下载单独保留，可以重试或显式丢弃。 | Linux 下载记录、客机操作入口、空闲浏览器的完成事件。 |
| [#639](https://github.com/Lee-xeo/Claude-Cage/pull/639) | 文件选择器支持 Portal v4，按运行目录选择文件通道和下载目录。 | 隔离 Linux D-Bus 会话实测 FileChooser v4、OpenURI v3、打开文件及目录；文件与桌面下载共 16 项通过。此前已适配普通浏览器审计修复。 |
| [#676](https://github.com/Lee-xeo/Claude-Cage/issues/676)、[#681](https://github.com/Lee-xeo/Claude-Cage/issues/681) | 全新 Windows 安装跳过 AppData、临时目录及指向它们的目录联接；只调整初次推荐位置。 | 在有效安装位置、AppData 和 junction 上测试；已有配置继续使用既有位置。 |
| [#666](https://github.com/Lee-xeo/Claude-Cage/pull/666) | 支持 Surge 本机配置转换及单节点代理组的明确引用。 | 配置、局部包含文件、协议和代理链的样例通过。未读取用户的 Surge 配置，macOS 实机发现待验。 |
| [#667](https://github.com/Lee-xeo/Claude-Cage/issues/667) | noVNC 准备脚本显式使用 `uv run --no-project`。 | 在损坏的父级 pyproject.toml 下，原命令退出 2，修订后的实际资源准备脚本退出 0。 |

已有等价实现也单独核对。镜像站下载失败的逐站原因已在 0.1.47，TLS 握手中断有专用错误分类，跨平台客户端路径测试使用本机分隔符，Windows 原生输入控件已使用 `ImeMode.NoControl`。[#645](https://github.com/Lee-xeo/Claude-Cage/pull/645) · [#650](https://github.com/Lee-xeo/Claude-Cage/issues/650) · [#673](https://github.com/Lee-xeo/Claude-Cage/issues/673) · [#677](https://github.com/Lee-xeo/Claude-Cage/pull/677)

## 待审阅与单独验收

| 项目 | 处理依据和下一步 |
| --- | --- |
| [#669](https://github.com/Lee-xeo/Claude-Cage/issues/669) | Windows WebView2 停止竞态。用现有 0.1.47 程序和八个独立配置连续自检，8/8 到达 completed，后台回执为 prepared。当前保留退出检查；后续若复现，需对照浏览器进程退出时间与事件订阅时间。 |
| [#683](https://github.com/Lee-xeo/Claude-Cage/issues/683) | 后续已适配 [#694](https://github.com/Lee-xeo/Claude-Cage/pull/694)。Windows 的 CPU 预算上限为 16，已验证大核数输入和平台差异；64/192 线程主机实际启动仍待硬件验收。 |
| [#663](https://github.com/Lee-xeo/Claude-Cage/issues/663)、[#641](https://github.com/Lee-xeo/Claude-Cage/issues/641)、[#614](https://github.com/Lee-xeo/Claude-Cage/issues/614) | 含中文的 junction 和短路径、环境降级、TUN 与公网节点路由分别需要对应目录布局、启动日志或真实双出口拓扑。此次私网路由测试不能代替这些场景。 |
| [#639](https://github.com/Lee-xeo/Claude-Cage/pull/639)、[#654](https://github.com/Lee-xeo/Claude-Cage/issues/654)、[#668](https://github.com/Lee-xeo/Claude-Cage/pull/668) | 独立 Desktop 实例管理、账号删除、跨实例输入与剪贴板、macOS Bash 3.2 独立实例脚本涉及上游另一套生命周期。需先确定实例模型与数据归属，再测试删除和并发粘贴。 |
| [#659](https://github.com/Lee-xeo/Claude-Cage/pull/659)、[#675](https://github.com/Lee-xeo/Claude-Cage/issues/675)、[#682](https://github.com/Lee-xeo/Claude-Cage/issues/682) | macOS 虚拟化权限提示、ARM64 低速镜像切换或缓存导入、Intel Mac 构建时的 CA 缺失分别需要相应平台。现有镜像选择和校验逻辑应一并复验。 |
| [#655](https://github.com/Lee-xeo/Claude-Cage/pull/655)、[#647](https://github.com/Lee-xeo/Claude-Cage/pull/647)、[#649](https://github.com/Lee-xeo/Claude-Cage/issues/649)、[#640](https://github.com/Lee-xeo/Claude-Cage/issues/640) | 远程插件执行和审批、插件说明本地化、Agent 本机配置导入、复用宿主 SSH agent 均需明确入口及授权范围。 |
| [#660](https://github.com/Lee-xeo/Claude-Cage/pull/660)、[#642](https://github.com/Lee-xeo/Claude-Cage/issues/642) | 容器命名、配对码兼容和请求标识涉及不同接口，应拆开评审。LIMA_HOME 污染另需在同一后台进程验证查询后停止及更新工具的行为。 |
| [#679](https://github.com/Lee-xeo/Claude-Cage/pull/679) | 上游主线最新合并为俄语本地化。覆盖约 30 个文件，直接覆盖会影响本分支的界面和文案；先决定支持的语言范围。 |
| [#140](https://github.com/Lee-xeo/Claude-Cage/issues/140)、[#393](https://github.com/Lee-xeo/Claude-Cage/issues/393) | 继续等待隔离 Hyper-V 实机配对验收。 |

## 上游尚未进入 main 的分支

查询时上游共有 9 个分支，开放 PR 为 0。下表列出其余 8 个分支，数量按 Git 中不在本次主线提交历史里的提交计算；不同分支可能共享同一提交。[上游分支](https://github.com/Lee-xeo/Claude-Cage/branches) · [开放 PR](https://github.com/Lee-xeo/Claude-Cage/pulls)

| 分支末端 | 提交数 | 审阅意见 |
| --- | --- | --- |
| Windows ISO 启动 [c9b9969c](https://github.com/Lee-xeo/Claude-Cage/commit/c9b9969c) | 4 | 涉及遗留 Windows 客机首次启动与失败重试，和 Hyper-V 场景一起验。 |
| pluginRelease [9cb9e549](https://github.com/Lee-xeo/Claude-Cage/commit/9cb9e549) | 25 | 涉及运行目录、凭据目录迁移和服务命名；须先评估现有安装、安装器回滚和旧环境兼容性。 |
| neutralNames [26abb616](https://github.com/Lee-xeo/Claude-Cage/commit/26abb616) | 75 | 包含上述迁移的相关工作，范围进一步扩大。待上游收敛，单独复核升级、中断恢复及数据完整性。 |
| macOS 完成提醒 [5f4b5468](https://github.com/Lee-xeo/Claude-Cage/commit/5f4b5468) | 2 | 原生通知需要 macOS 端验证授权、重复通知和跳转。 |
| v0.1.7 发布组装 [589ad1d1](https://github.com/Lee-xeo/Claude-Cage/commit/589ad1d1) | 2 | 旧版本签名及附件锁定，当前候选继续采用本地发布流程。 |
| v0.1.7 Linux 构建 [2e2cedcf](https://github.com/Lee-xeo/Claude-Cage/commit/2e2cedcf) | 2 | 旧版 Ubuntu 构建器和容器进程回收实验，可在下次构建工具链评审时参考。 |
| Codex 对话桥接 [45e7fef2](https://github.com/Lee-xeo/Claude-Cage/commit/45e7fef2) | 4 | 引入跨应用的对话、长回复和附件关联，先确认功能需求及权限。 |
| Windows 本机浏览器预览 [d161855f](https://github.com/Lee-xeo/Claude-Cage/commit/d161855f) | 1 | 通过 MCP 桥接宿主浏览器，需要先审阅调用权限与宿主边界。 |

前端 250 项测试通过，复用了 0.1.47 的本地依赖。Windows Go 全仓通过编译检查，用上次构建的嵌入式前端资源作为测试输入。完整 Windows 安装事务脚本在当前账户创建普通文件符号链接时受权限限制；本轮未执行真实升级、UAC、macOS 验收或安装包构建。候选源码保留在工作区供审阅。

## Windows 测试包补充

- [#701](https://github.com/Lee-xeo/Claude-Cage/pull/701)、[#755](https://github.com/Lee-xeo/Claude-Cage/pull/755) 扩充出口检测服务，在全部超时时经同一代理做连通性诊断。连通性结果不代替出口证明。
- [#698](https://github.com/Lee-xeo/Claude-Cage/pull/698) 在有 CA 包时优先使用 HTTPS 引导 APT，保留 HTTP 回退和软件包签名校验。
- [#702](https://github.com/Lee-xeo/Claude-Cage/pull/702) 在安装文件事务准备阶段预检 Windows PowerShell 编译环境，临时路径含非 ANSI 字符时使用兼容路径。
- [#724](https://github.com/Lee-xeo/Claude-Cage/pull/724) 忽略不采用的标准节点解析器；非法 DoH 仍会使更新失败并保留旧配置。
- [#748](https://github.com/Lee-xeo/Claude-Cage/issues/748) 隔离设置测试复现保存时仍使用旧引导解析器。修复后先关闭客机网络授权，加载候选 DNS 验证出口；验证失败恢复原设置。
- [#739](https://github.com/Lee-xeo/Claude-Cage/issues/739) 隔离 Linux Chromium 中在普通窗口关闭后连续四次触发原始建页错误。已有修复四次均完成浏览器设置检查与模拟出口请求，未复现持续断网。
