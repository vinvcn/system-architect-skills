# System Architect Skills

面向系统架构工作的 agent skills 集合。每个 `skills/<name>/` 目录都是自包含的：说明、参考资料、脚本和运行时资产放在同一个目录中，便于按目录复制或安装。

## Skills

- **[answer-with-uml](./skills/answer-with-uml/SKILL.md)** - 用文字和 UML 图同步叙事，核对真实代码与 UML 语义，默认生成并打开带证据快照的离线 HTML，并支持按图局部修订。

## 安装 answer-with-uml

要求 Node.js 20+ 和 Java。普通渲染不需要 Graphviz、Chrome 或网络。

把整个目录复制到 OpenCode 的全局 skills 目录：

```bash
mkdir -p ~/.config/opencode/skills
cp -a skills/answer-with-uml ~/.config/opencode/skills/answer-with-uml
node ~/.config/opencode/skills/answer-with-uml/scripts/uml.mjs doctor
```

也可以复制到某个项目的 `.opencode/skills/answer-with-uml`，作为项目级 skill 使用。
