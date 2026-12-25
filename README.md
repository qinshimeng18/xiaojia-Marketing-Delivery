# xiaojia-Marketing-Delivery

可用小加制作 PPT、演示文稿、网页、科普视频和营销内容。源码支持 `xiaojia video plan "需求" --engine code` 和 `xiaojia ppt export ID --job-id JOB --download DIR`。代码视频的附带文件链接 5 分钟后过期。用 `xiaojia chat-result ID --download DIR` 下载回复附件。

用 `xiaojia tasks list --limit 50 --offset 0` 查看本人定时任务，用 `xiaojia tasks detail ID` 查看详情。pause 暂停，resume 恢复后可能继续扣费。删除不可恢复，仅在明确确认目标后执行 `xiaojia tasks delete ID --confirm`。请核对已安装包的版本和命令帮助。

![AI Skill](https://img.shields.io/badge/AI%20Skill-Marketing-black)
![Xiaohongshu Ready](https://img.shields.io/badge/Xiaohongshu-Ready-red)
![Campaign Planning](https://img.shields.io/badge/Campaign-Planning-blue)
![GitHub Install](https://img.shields.io/badge/Install-From%20GitHub-success)
![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-Plugin-4b6bfb)
[![npm version](https://img.shields.io/npm/v/@qinshimeng81/dsh-xiaojia-marketing-delivery.svg)](https://www.npmjs.com/package/@qinshimeng81/dsh-xiaojia-marketing-delivery)

面向真实营销交付的 AI skill 仓库。

这个仓库不是放一堆零散 prompt 的地方，而是用来分发一套真正能把营销需求推进成结果的 skill。当前核心内容是 `skills/xiaojia-Marketing-Delivery`。

> [!TIP]
> 这不是一个只会临时生成一段文案的仓库，而是一套面向真实营销交付的 skill。

## 在哪里找到

| 入口 | 地址 | 适合谁 |
| --- | --- | --- |
| npm 插件 | [`@qinshimeng81/dsh-xiaojia-marketing-delivery`](https://www.npmjs.com/package/@qinshimeng81/dsh-xiaojia-marketing-delivery) | DeepSeek Harness 用户，直接按包名安装 |
| GitHub 源码 | [`qinshimeng18/xiaojia-Marketing-Delivery`](https://github.com/qinshimeng18/xiaojia-Marketing-Delivery) | 查看源码、完整文档，或安装到其他 Agent |

目前最直接的查找方式是：在 npm 搜索 `@qinshimeng81/dsh-xiaojia-marketing-delivery`，或在 GitHub 搜索 `xiaojia-Marketing-Delivery`。

## 这个仓库里的 skill 能做什么

| 能力 | 结果 |
| --- | --- |
| 营销方案 | 输出营销方案、内容规划和 campaign plan |
| 小红书内容 | 生成小红书图文、小红书笔记、标题、正文和配图 |
| 品牌表达 | 提炼人群、卖点、定位和差异化表达 |
| 参考驱动内容 | 基于资料库生成参考驱动内容 |
| 可追踪结果 | 返回文案、图片链接和网页版结果链接 |

## 为什么值得装

因为它不是只会说几句漂亮话，而是更接近一条完整的营销生成链路。

你可以拿它做：

- 新品营销方案
- 品牌种草内容
- 小红书图文内容
- 卖点和人群梳理
- 图文一体的营销交付物

## 安装方式

安装方式很简单：把这个独立 skill 仓库地址发给你的 Agent，然后告诉它帮你安装 `xiaojia-Marketing-Delivery` 就可以。

```text
请帮我安装这个 skill：
https://github.com/qinshimeng18/xiaojia-Marketing-Delivery

skill 名称：
xiaojia-Marketing-Delivery
```

> [!NOTE]
> 安装方式就是一句话：把这个独立 skill 仓库地址给 Agent，然后说“帮我安装 `xiaojia-Marketing-Delivery`”。

### DeepSeek Harness

安装到 DSH Web profile：

```bash
dsh plugin --profile web add @qinshimeng81/dsh-xiaojia-marketing-delivery
dsh web
```

确认 npm 上的公开版本：

```bash
npm view @qinshimeng81/dsh-xiaojia-marketing-delivery version
```

无界面调用可以安装到 `headless` profile。已有小加 Skill 登录凭证会被自动复用，原有 Codex、Claude 和 OpenClaw 安装方式不受影响。

完整说明见 [`skills/xiaojia-Marketing-Delivery/README.md`](skills/xiaojia-Marketing-Delivery/README.md)。

## 进一步了解

- [OpenAPI 接入：查询可用模型、指定生图／视频／文本模型和输出语言](skills/xiaojia-Marketing-Delivery/references/agent-chat-stream-api.md#模型选择与目录)
- [`skills/xiaojia-Marketing-Delivery/README.md`](skills/xiaojia-Marketing-Delivery/README.md)
- [`skills/xiaojia-Marketing-Delivery/SKILL.md`](skills/xiaojia-Marketing-Delivery/SKILL.md)
- [`skills/xiaojia-Marketing-Delivery/references/deepseek-harness-install.md`](skills/xiaojia-Marketing-Delivery/references/deepseek-harness-install.md)
