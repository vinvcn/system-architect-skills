---
title: 人与大模型如何围绕多张 UML 图沟通
layout: evidence
---

# 结论

每张图都能独立修改 PlantUML 并保存本地修订；受支持的时序图还可用 draw.io 修改图形。原始基线不可变，模型通过本机 manifest/API 阅读当前版本。

## 人类与模型的图形反馈 {id=payment-flow}

```plantuml
@startuml
actor Human as "人类"
participant "draw.io 编辑器" as Editor
participant "当前 UML 页面" as Host
participant "大模型" as Model
Human -> Editor: 修改节点、标签或连线
Editor -> Host: save / autosave
Host -> Host: 按稳定 cell ID 比较基线与当前 XML
Human -> Model: 复制结构化变更上下文
legend left
  <b>C1 保留两种模型边界</b>
  PlantUML 是只读语义基线；
  draw.io XML 是实际编辑模型。
endlegend
@enduml
```

> reading: 时序图支持 PlantUML 源码和 draw.io 两种候选修订路径。
> evidence: user:多图交互编辑需求
> status: proposal

## 编辑工作流的模块职责 {id=editor-modules}

```plantuml
@startuml
class RevisionStore {
  +append(diagramId, parentRevision)
  +read(diagramId)
}
class LocalRenderer {
  +patch(diagramId, source)
}
class ModelManifest {
  +current(diagramId)
}
RevisionStore --> LocalRenderer : 先验证局部预览
RevisionStore --> ModelManifest : 原子保存后发布
legend left
  <b>C2 每图独立修订链</b>
  原图不被覆盖；
  其他图 SVG 保持不变。
endlegend
@enduml
```

> reading: 非时序图证明任意图都可走 PlantUML 编辑、局部预览和版本保存路径。
> evidence: user:多图交互编辑需求
> status: proposal
