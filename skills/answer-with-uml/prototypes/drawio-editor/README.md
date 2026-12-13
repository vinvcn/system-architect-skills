# 多图 UML / draw.io 编辑原型

这是一个明确标记为 **PROTOTYPE** 的交互验证。每张图可独立编辑 PlantUML、局部渲染并保存；支持的时序图还可在官方 draw.io 中编辑，导出 XML 候选、语义差异和模型上下文。默认 `scripts/uml.mjs` 渲染器及离线输出未修改。

## 启动

需要 Node.js 20+ 和 Java；运行不安装 npm 依赖：

```bash
cd skills/answer-with-uml/prototypes/drawio-editor
node build.mjs
node serve.mjs --open
```

默认页面：`http://127.0.0.1:8765/prototype.html`。端口占用时不会停止已有进程，请换端口：

```bash
node serve.mjs --port 8903 --open
```

本机服务提供页面与 revision API，因此应通过 loopback HTTP 使用，不建议双击 HTML。无远程应用服务、数据库或账号；主动启动 draw.io 后才访问 `https://embed.diagrams.net`。

默认状态为 `.workspace/`。测试可指定独立启动目录，避免覆盖用户修改：

```bash
WORKSPACE_DIR=/tmp/uml-prototype-test node serve.mjs --port 8903
```

`WORKSPACE_DIR` 是启动配置，不接受浏览器传入路径。已有 manifest 损坏会拒绝启动，不会重建覆盖。

## 操作

### 每张图：PlantUML

1. 在目标 panel 点击“编辑 UML”，确认标题和 diagram ID。
2. 修改源码，点击“验证、更新预览并保存”。
3. 成功才更新该图 SVG 和 revision；其他图 SVG 保持不变。
4. 语法错误保留弹窗、旧预览和磁盘版本。过期 parent 返回 409，重新读取后再提交。

### 支持子集：draw.io

仅 `payment-flow` 当前覆盖的 sequence 子集：`actor`/`participant`（含 alias）及 `A -> B: message`。不支持的源码会列出并禁止启动，不会静默丢图。

1. 启动前恢复当前 PlantUML revision 和 draw.io candidate；恢复失败不会加载旧首图。
2. 双击标签修改。autosave 表示未同步变化。
3. 点击 draw.io Save 或宿主“导出并同步当前版本”。独立自动化覆盖的是宿主 Export XML。
4. 导出后先进入 `saving`，复制、下载和再次导出禁用；本机 record 落盘成功才进入 `ready` 并开放这些操作。失败保留未落盘 XML，点击同一按钮直接重试持久化，不会用旧 parent 重复 export。
5. 查看 cell ID 语义差异、XML 线性比较、复制/下载模型上下文。

`pageWidth` 由 participant 数量计算。新增 header/lifeline/port 只有在几何和 parent 关系唯一匹配时才归为 `participant-candidate`，并保留 `layoutCellIds`；这只是 `inferred` 候选，不是已确认 UML 类型。自由 edge 保留 `unmapped`，XML 原文始终可审查。没有通用图形语义转换。

## 持久化与 revision

默认文件：

```text
.workspace/manifest.json
.workspace/prototype.html
.workspace/candidates/<diagram>-<revision>-<sha256>.json
```

- PlantUML 通过隔离目录调用 stock `patch`，成功后原子发布预览；失败不推进 revision。
- draw.io candidate 先写 immutable JSON record，再原子更新 manifest；record 包含 XML、语义差异、unmapped、parent 和对应 PlantUML revision/hash。
- manifest 保存相对 record 引用和 SHA-256，API 回读 XML。候选保存不修改 PlantUML 或 SVG。
- 每图独立 revision 链。draw.io rN 后再保存 PlantUML 使用 rN 作为 parent；之后旧 candidate 标为 `stale`，启动时从当前 PlantUML 重建，旧 record 保留。
- 导出撤销后的 candidate 会产生新 revision；`changes=0` 不表示删除历史。

这是原型级原子性：单进程内串行写入，manifest/preview 发布失败会回滚内存 current。它不是跨进程锁、多用户协作或完整文档历史系统；当前 record 可恢复，但没有历史浏览 API。

## 模型读取与写入

```text
GET /api/documents/main
GET /api/documents/main/diagrams/:diagramId
```

第一个返回各图 revision、drawioRevision/status 和读取地址；第二个返回 baseline、当前 PlantUML、parent、文本差异及 candidate XML/semanticDiff/unmapped。模型不需要前端复制整段 XML。

写入示例（必须与启动 Host 的 Origin 完全一致）：

```bash
curl -X POST http://127.0.0.1:8765/api/documents/main/diagrams/payment-flow/revisions \
  -H 'Origin: http://127.0.0.1:8765' \
  -H 'Content-Type: application/json' \
  --data '{"parentRevision":0,"plantUml":"@startuml\nA -> B: revised\n@enduml"}'
```

draw.io 写入使用 `kind:"drawio-candidate"`、`parentRevision`、`xml`、`semanticDiff`、`unmappedChanges`。服务限制 loopback Host、精确同源 Origin、JSON content-type 和请求大小；固定 diagram ID 与文件路径，不执行浏览器提供的命令。

## 模型边界

- PlantUML 是语义源；draw.io XML 是独立候选，绝不自动回写或宣称无损互转。
- legend 保留在原 PlantUML，不进入 draw.io。
- draw.io JSON 上下文的 `revision`/`drawioStatus` 对应本机 current；`baseline.plantUml` 是当前 PlantUML，`baseline.drawioXml` 由它生成，current 是最近已落盘 candidate。保存/undo 不删除 revision。
- `editorDiffSync` 只将未保存画布 patch 标为 `unsaved-diagnostic`；recover 或成功落盘后清空，不把旧 patch 混入新 candidate。
- iframe 消息校验官方 origin 和对应 source。原型 CSP 只在生成页开放官方连接。
- patch runner 固定 argv、`shell:false`，30 秒超时，stdout/stderr 2 MiB 上限，处理 stdin 错误。

## 重复验收

运行原型不需要 Playwright；验收驱动可隔离安装：

```bash
mkdir -p /tmp/uml-playwright
npm install --prefix /tmp/uml-playwright playwright-core --no-audit --no-fund
```

环境变量：`PLAYWRIGHT_MODULE`、`CHROME_BIN`、`PROTOTYPE_URL`、`WORKSPACE_DIR`、`ARTIFACT_DIR`。

```bash
node source-acceptance.mjs
node drawio-persistence-acceptance.mjs
node acceptance.mjs
```

- `source-acceptance.mjs`：两图独立保存、另一图 SVG 不变、parent、刷新恢复、非法源不写盘。
- `drawio-persistence-acceptance.mjs`：真实标签编辑/autosave/export、磁盘 record、reload、第二 candidate、源码保存后 stale/rebuild，以及 layout fixture 和有限 pageWidth。等待 HTTP、弹窗关闭和 recover 状态，不使用 mock 消息。
- `acceptance.mjs`：原几何、复制/下载、undo 后导出 candidate 且 `changes=0`、原 viewer drawer。

真实 draw.io 使用 headed Chrome；headless 曾出现 iframe 403。官方服务可用性会影响结果，失败会明确报告，不会伪造保存。
