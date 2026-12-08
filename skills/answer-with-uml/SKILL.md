---
name: answer-with-uml
description: 用文字和 UML 图同步叙事，把复杂软件问题讲清楚。适用于模块交互、状态生命周期、领域关系、故障路径、部署拓扑，或用户要求图解、UML、PlantUML、离线 HTML 和按图局部修订时。先核对代码与语义，再选择最少视图；答案包含 UML 时默认生成并在浏览器打开可视化 HTML，计划模式或用户明确要求纯文本时才只给 PlantUML。
---

# Answer with UML

先回答问题，再用最少的 UML 视图支撑结论。文字解释图中的关键元素、消息和约束，图承担关系、顺序与状态，不把同一内容讲两遍。答案包含 UML 时，默认把文字与图渲染成离线 HTML 并在浏览器打开；只有只读计划模式、用户明确要求纯文本或不要文件，以及环境无法渲染时，才停在 PlantUML 代码块。

## 工作流

### 1. 先确定问题与证据

阅读相关代码、日志或规范，区分事实、推断、提案和未知项。先读最多 6 个直接相关文件，更多细节只在用户追问时补充。

用一句话写出每张图要回答的问题。简单问题直接回答，不为画图而画图。完成标准是每个关键结论都有来源，未核实内容明确标出。

### 2. 选择最少视图

按问题选择图种：消息顺序用 sequence，生命周期用 state machine，类型关系用 class，工作流用 activity，模块契约用 component，部署用 deployment。通常先画一张，第二张必须回答另一个独立问题。

写图前阅读 [UML-SEMANTICS.md](UML-SEMANTICS.md) 中对应图种的小节，核对箭头、 multiplicity、guard 与 ownership。需要语法模板时阅读 [PLANTUML.md](PLANTUML.md)。完成标准是每个元素都服务于开头的问题，图与代码事实一致。

### 3. 让文字与图同步叙事

多图答案按“为什么存在 → 如何运转 → 内部构造”由粗到细展开，借鉴 C4 的渐进式下钻，不把 C4 当作 UML 图种。先交代业务边界，再讲动态协作，最后按需解释静态实现；局部问题直接深入相关层次，不强行凑齐三组视图。

| 阶段 | 叙事与选图 | 串联方式 |
| --- | --- | --- |
| **业务边界** | “角色—目标—流程”：先用 use case 对齐谁在使用系统、要达到什么目标；需要展开核心流程或异常分支时用 activity。 | 系统服务于哪些角色，核心目标是什么；哪条业务流程和异常分支需要重点说明。 |
| **动态协作** | “触发—响应—流转”：用 sequence 解释调用、消息和异常链路；用 state machine 约束关键对象的生命周期。评审中覆盖与结论相关的超时、重试和并发冲突，不只画 happy path。 | 当事件发生时，消息经过哪些参与者；哪个步骤处理失败或竞争；状态规则怎样限制后续行为。 |
| **静态实现** | “职责—边界—扩展”：用 component 解释模块职责、接口和依赖方向，用 class 解释支撑上述交互的关键抽象与扩展点。 | 哪些模块和接口承载前述协作；变化点被隔离在哪里，新增需求应扩展哪个边界。 |

把短说明放在对应图或图组旁边，用元素 alias、消息名或步骤编号指出它解释的对象。

**文本—图关联叙事**：开头的每条主要结论都必须有图内承接。给结论编号，如 `C1`、`C2`，文字同时写对应图题；在同一编号的图内节点、消息、guard、note 或边界上复用该标记，让读者不用猜“哪根箭头证明这段话”。一张图可承接多组相关结论，一组结论也可拆到多张图；现有图没有表达的关系、边界或交付链路，就补一张回答该问题的图，不能只在旁边放一段文字。标题旁的相关词、源码证据引用和 `reading` 不算图内标记。

渲染前做双向覆盖检查：逐条将主要结论定位到图内编号，再逐图说明它支撑哪些结论；缺一项就补标记、补图，或收窄结论。不要把实现细节全塞进总览：总览图标记结论对应的阶段或边界，细节图承接该结论的机制与异常路径。

**图内说明文字**：把该图承接的结论复制成精简说明，用 PlantUML `legend left` 标注；渲染器将它排成 SVG 图面左侧的说明区，原 UML 内容整体右移。说明保留结论编号和关键边界，不伪装成业务节点或流程连线。图题、`reading` 与证据仍留在原页面左栏，不另建图外结论文本栏，不画跨文字与 SVG 的连线。

在图末、`@enduml` 前写纯文本短行；用独立 `<b>C1 结论名</b>` 行标记标题，空行分隔结论，不在说明中写 HTML 布局或其他标签：

```plantuml
legend left
  <b>C1 路由兼容</b>
  Worker 原样发送 builtin；
  仅 Agent 在自己的 options 副本中改用 library。
endlegend
@enduml
```

没有 `legend left` 的图保持原渲染。带说明的图不要再用其他 `legend`，以免说明来源不明确。

遵守三条原则：

1. **一图一主旨**：每张图只回答一个核心问题，通常包含 5–9 个主要节点；规模超过当前问题的表达需要时，按场景、链路或层次拆图。异常路径只保留支撑当前结论的部分，不堆成一张全量流程图。
2. **图前给结论，图后讲细节**：图前用一句话说明结论和读图重点，图后按 1–2–3 拆解关键步骤，并补充图中无法表达的约束、证据与未知项；不逐箭头复述图面。
3. **优先动态，按需静态**：系统如何运转或变化的问题先选 sequence、state machine 或 activity；需要解释模块契约、代码结构或扩展点时才补 component 或 class。不要罗列完整属性和方法，也不要用自动生成的全量类图代替设计说明。

答案包含 UML 时，默认把完整草稿写入 `answer.md`，执行下一节的 `check` 和 `render`。CLI 会生成离线 HTML 并打开系统浏览器。聊天回复保留简短结论、图意和 HTML 路径，不重复整页内容。只有只读计划模式、用户明确要求纯文本或不要文件时，才直接输出完整 `plantuml` fenced block。计划模式的完成标准是未写任何文件，并说明退出计划模式后可渲染；其他情况的完成标准是浏览器已经打开可视化页面，或明确说明为何只能输出文本。

### 4. 生成并打开有证据的离线 HTML

每个 `##` 是一个 UML panel，必须有 `{id=...}` 和一张图。实测记录、附录与纯文本说明放在开头的结论中，不另立 panel。

~~~markdown
---
title: 支付回调如何更新订单
layout: evidence
---

# 结论

支付成功只写 outbox，订单状态由消费者更新。

## 支付回调 {id=payment-flow}

```plantuml
@startuml
participant Gateway
participant Consumer
Gateway -> Consumer: payment.succeeded
@enduml
```

> reading: 订单更新发生在异步消费者中。
> evidence: src/PaymentConsumer.ts#L81-L104
> status: fact
~~~

`reading + evidence + status` 组成一条独立论断。项目内代码使用 `evidence: src/file.ts#L10-L30`，CLI 会保存真实快照。用户提供的材料使用 `user:`、`log:` 或 `document:` 前缀，不声称已核实本地文件。没有证据时使用 `inference` 或 `proposal`，不要伪装成事实。

ID 以字母开头，只能含字母、数字、点和连字符。每张长期维护的图都显式命名，不能用 SVG hash 代替 ID。

生成前先运行 `doctor` 确认环境，再运行 `check`，修复具体诊断后才运行 `render`：

```bash
node "<skill-dir>/scripts/uml.mjs" doctor
node "<skill-dir>/scripts/uml.mjs" check answer.md --root .
node "<skill-dir>/scripts/uml.mjs" render answer.md --root .
```

计划模式遵守宿主的只读限制，不创建 `answer.md`、HTML 或任何临时文件，直接输出 PlantUML 代码块。退出计划模式后，或仅需避免写入项目目录时，创建本次专用临时目录，把完整草稿写入其中的 `answer.md`，再生成同目录的 HTML；`--root` 仍指向项目根目录，以便读取和核对证据：

```bash
UML_TMP="$(mktemp -d "${TMPDIR:-/tmp}/answer-with-uml.XXXXXX")"
# 将完整草稿写入 "$UML_TMP/answer.md"
node "<skill-dir>/scripts/uml.mjs" check "$UML_TMP/answer.md" --root .
node "<skill-dir>/scripts/uml.mjs" render "$UML_TMP/answer.md" --root . --output "$UML_TMP/answer.html"
```

最终回复给出临时 HTML 的绝对路径。

`render` 默认打开系统浏览器。无图形环境、自动化测试或用户明确要求不打开时，才追加 `--no-open`。

生成需要 Node.js 20+ 和 Java，Skill 自带固定版 PlantUML MIT JAR。最终 HTML 不需要 Java、Chrome 或网络。完成标准是 `check` 与 `render` 成功，浏览器已打开页面，最终回复再给文字结论、未验证项和 HTML 路径。

### 5. 局部修订

从 HTML 恢复源稿，只替换用户要求的图：

```bash
node "<skill-dir>/scripts/uml.mjs" patch page.html --diagram payment-flow --source revised-flow.puml
```

也可用 `--stdin` 传入单个 `.puml` 或 `plantuml` fence。找不到 ID、语法错误或渲染失败时不得覆盖原 HTML。未变图必须复用原 SVG。patch 不刷新证据快照，代码或证据变化时重新 render。

## 检查边界

- PlantUML 语法正确不证明 UML 语义正确，也不证明设计事实正确。确认箭头、消息、状态与代码事实一致。
- 使用自包含 PlantUML，禁用 `!include`、远程主题、图片与 `svgInteractive`。不要自动改用 Mermaid，不要把源码上传到公共渲染服务。
- 模型只写 Markdown 和 PlantUML，CLI 负责渲染与清理 SVG。不要手写 HTML、CSS 或 SVG 代替答案。
- 分享 HTML 前检查嵌入的代码与日志，避免泄露秘密。
