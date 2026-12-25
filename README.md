# xiaojia-Marketing-Delivery

## PPT、演示文稿、PowerPoint、slides、deck、presentation、网页、科普视频、讲解视频、数据视频

PPT/演示文稿和 HTML 网页走营销对话。按 result.components 列出 PPT 页数、标题及 web_url。仅用户要文件且 export_available 为真时用 scripts/export_ppt.py --conversation-id ID [--job-id JOB]、xiaojia ppt export ID [--job-id JOB] 或插件 xiaojia_export_ppt，多份时指定 job_id，交付 pptx_url。HTML 给 web_url 或将组件 html 保存为文件。无限画布仅给 web_url。

实拍感、人物表演、图生视频和参考复刻用视频模型，默认最长 15 秒。超过 15 秒且要模型或用户不要代码视频时推荐 Seedance 2.5（4～30 秒），先用 scripts/list_models.py、xiaojia models 或插件 xiaojia_models 查询 GET /openapi/models 确认可用，再将 models.video 中的 id 传给 --video-model（插件 video_model）。科普、讲解、数据图表、流程和教程默认用代码视频，最长 10 分钟。规划用 --engine auto|code|model（插件 engine），默认 auto 由服务端选择，指定视频模型时默认 model，不能搭配 auto 或 code。按返回卡 params.creation_mode=code 识别代码视频，不能凭请求推断。

展示制作方式、内容要点、时长、画幅、当前 revision 和报价（模型用 display_estimated_credits，改价卡用 quote_credits，代码视频展示 estimated_credit_range、reserve_credits 预占、max_credits 上限及 billing_notice 计费说明）。代码视频批准即预占 reserve_credits（默认 100）积分，排队期间同样占用，排队超时、失败或取消后释放退回。展示 balance_notice 余额提示，缺少文案且 credit_balance_low 为真时提醒余额偏低。报价缺失只给 web_url。初始请求不算同意，用户看到报价并明确同意后才可批准一次，仅限该 action_id + revision。版本或价格变化须重新展示并确认。unknown、超时或断线只查询，禁止重发。代码视频批准后立即给 web_url，由宿主至少间隔 60 秒按会话和 action_id 单次查询，不阻塞对话。failed 转述 error.message 和 billing.refunded_credits，不自动重做。paused 展示 waiting_for_input 并引导到 web_url。 脚本与 CLI 批准必须传 --revision N --confirm。


![AI Skill](https://img.shields.io/badge/AI%20Skill-Marketing-black)
![Xiaohongshu Ready](https://img.shields.io/badge/Xiaohongshu-Ready-red)
![Campaign Planning](https://img.shields.io/badge/Campaign-Planning-blue)
![GitHub Install](https://img.shields.io/badge/Install-From%20GitHub-success)
![DeepSeek Harness](https://img.shields.io/badge/DeepSeek%20Harness-Plugin-4b6bfb)
[![npm version](https://img.shields.io/npm/v/dsh-xiaojia-marketing-delivery.svg)](https://www.npmjs.com/package/dsh-xiaojia-marketing-delivery)

面向真实营销交付的 AI skill 仓库。

这个仓库不是放一堆零散 prompt 的地方，而是用来分发一套真正能把营销需求推进成结果的 skill。当前核心内容是 `skills/xiaojia-Marketing-Delivery`。

> [!TIP]
> 这不是一个只会临时生成一段文案的仓库，而是一套面向真实营销交付的 skill。

## 在哪里找到

| 入口 | 地址 | 适合谁 |
| --- | --- | --- |
| npm 插件 | [`dsh-xiaojia-marketing-delivery`](https://www.npmjs.com/package/dsh-xiaojia-marketing-delivery) | DeepSeek Harness 用户，直接按包名安装 |
| GitHub 源码 | [`qinshimeng18/xiaojia-Marketing-Delivery`](https://github.com/qinshimeng18/xiaojia-Marketing-Delivery) | 查看源码、完整文档，或安装到其他 Agent |

目前最直接的查找方式是：在 npm 搜索 `dsh-xiaojia-marketing-delivery`，或在 GitHub 搜索 `xiaojia-Marketing-Delivery`。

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
dsh plugin --profile web add dsh-xiaojia-marketing-delivery
dsh web
```

确认 npm 上的公开版本：

```bash
npm view dsh-xiaojia-marketing-delivery version
```

无界面调用可以安装到 `headless` profile。已有小加 Skill 登录凭证会被自动复用，原有 Codex、Claude 和 OpenClaw 安装方式不受影响。

完整说明见 [`skills/xiaojia-Marketing-Delivery/README.md`](skills/xiaojia-Marketing-Delivery/README.md)。

## 进一步了解

- [OpenAPI 接入：查询可用模型、指定生图／视频／文本模型和输出语言](skills/xiaojia-Marketing-Delivery/references/agent-chat-stream-api.md#模型选择与目录)
- [`skills/xiaojia-Marketing-Delivery/README.md`](skills/xiaojia-Marketing-Delivery/README.md)
- [`skills/xiaojia-Marketing-Delivery/SKILL.md`](skills/xiaojia-Marketing-Delivery/SKILL.md)
- [`skills/xiaojia-Marketing-Delivery/references/deepseek-harness-install.md`](skills/xiaojia-Marketing-Delivery/references/deepseek-harness-install.md)
