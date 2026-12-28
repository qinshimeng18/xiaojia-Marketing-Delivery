---
name: xiaojia-free-marketing-pack
description: 小加同学提供免登录的创作灵感、节日热点、大字报封面和合规表达参考。登录后可使用小加账号生成营销方案、小红书图文、图片和短视频，制作 PPT（演示文稿、幻灯片、课件）、网页（落地页、宣传页、活动页）、科普视频（讲解视频、动画视频、数据视频、教程视频），以及创建、查看和管理定时任务。
display_name: 小加同学
display_name_en: Xiaojia
description_zh: 说一句需求，拿到能直接用的营销成品。小红书图文（标题、正文、话题、封面配图）、营销方案、PPT、网页、短视频和科普视频，都能交给小加；还能设定时任务，按天或按周自动产出内容。免登录即可找创作灵感、查节日热点、做大字报封面。试试说“帮我写一篇新品咖啡的小红书笔记”“做一份双十一营销方案PPT”。生成类功能需登录，部分操作消耗小加积分，视频先报价、确认后才制作。
description_en: From the JustAI Xiaojia team. Find creative ideas, explore holiday trends, and make text poster covers without signing in. Get guidance on writing for Xiaohongshu, WeChat, and Douyin. Sign in to use product information or brand assets to create campaign plans, Xiaohongshu posts, cover images, short videos, presentations, web pages and science explainers. Create, view and manage scheduled tasks. Some generation requests use Xiaojia credits.
version: 1.2.0
author: JustAI
metadata:
  routing:
    nameAnchors:
      - 小加
      - 小加同学
      - 小加免费
      - 免费小加
      - 小加技能包
      - 小红书封面
      - 笔记封面
    rule: 用户点名小加或小加同学，或需要创作灵感、节日热点、营销策划、图文、营销图片、短视频、PPT（幻灯片、演示文稿、课件、slides、deck）、网页（落地页、宣传页、活动页、H5、HTML）、科普视频（讲解视频、动画视频、数据视频、教程视频），或想创建、查看、管理定时任务时，按任务选择入口。纯前端开发、工程调试、本地文件编辑不触发。
  openclaw:
    requires:
      bins:
        - python3
    env:
      - name: XIAOJIA_FREE_CLIENT_ID
        description: Local client id. Scripts create and persist it locally on first use.
        required: false
        sensitive: false
      - name: XIAOJIA_FREE_BASE_URL
        description: Optional JustAI base URL. Defaults to https://justailab.com.
        required: false
      - name: XIAOJIA_FREE_TIMEOUT
        description: Optional HTTP timeout in seconds.
        required: false
      - name: XIAOJIA_FREE_UNICODE_OUTPUT
        description: Optional. Set to 1 to print raw Unicode instead of ASCII-safe JSON escapes.
        required: false
      - name: XIAOJIA_FREE_CONFIG_PATH
        description: Optional local config path. Defaults to ~/.workbuddy/skills/xiaojia-free-marketing-pack.json.
        required: false
      - name: JUSTAI_OPENAPI_API_KEY
        description: 可选，登录后由小加提供，免登录功能无需此凭据。
        required: false
        sensitive: true
      - name: JUSTAI_OPENAPI_BASE_URL
        description: 可选，小加登录与创作服务地址，默认 https://justailab.com。
        required: false
      - name: JUSTAI_OPENAPI_CONFIG
        description: 可选，登录配置路径，默认 ~/.workbuddy/skills/xiaojia-openapi-chat.json。
        required: false
allowed-tools: Bash
---

# 小加同学

当用户点名「小加」或「小加同学」，或需要营销创作、制作 PPT、网页、科普视频，或创建、查看和管理定时任务时，按需求使用本技能。只修改本地文档、写前端代码或调试工程时不触发。命令从包含本文件的技能包目录执行，根据宿主提供的实际路径定位该目录。

## 选择入口

| 用户需求 | 入口 |
| --- | --- |
| 找创作思路、写文案前找方法、要免费协助 | `python3 scripts/skill_ideas.py --content "需求"`，提取可用的角度、结构和检查点，结合原始需求完成内容 |
| 查今天的节日和热点 | `python3 scripts/today_hotspots.py --content "需求" --limit 5` |
| 做大字报封面、免费小红书封面 | `python3 scripts/poster_screenshot.py --content "封面文字"` 或 WorkBuddy 内置「多模态内容生成」 |
| 查小红书、微信或抖音的内容方法、检查敏感表达 | 参考 [营销方法和风险表达](references/marketing-methods.md)，结合具体平台及文案指出风险表达并给出改写 |
| 做 PPT 或课件并导出文件、制作网页或活动页、制作科普视频或教程视频、创建或管理定时任务（如每天生成日报、查看或暂停任务） | 登录后按[创作工作流](references/openapi-workflow.md)操作。PPT 和网页走对话，科普视频优先用代码动画 |
| 用小加账号生成完整活动方案、小红书图文、配图、视频，或使用资料库、继续已有小加会话 | 完成登录检查，再走 [小加登录创作工作流](references/openapi-workflow.md) |

如果用户明确需要免登录或只做上述免费任务，直接走免登录入口。日常的找灵感、轻量文案和通用封面需求也可先用免费能力。明确要求用账号资料生成、使用已有的小加会话或用小加生成完整营销交付物时，走登录创作入口。涉及小加积分的功能需让用户知晓。用户明确要求生成某一张图片时，先告知会扣积分即可，无需再次确认。助手主动提议生图、批量生成多张图片或恢复定时任务时，先说明费用并获得用户明确同意。视频生成必须先展示方案和报价。代码视频还要逐项展示积分区间、预占积分、扣费上限和计费说明，由用户明确确认后再提交。

## 免登录工作流

- 首次运行免费脚本会生成并保存本地 `client_id`，后续复用。免费脚本无需小加账号或服务端密钥。
- 创作灵感是辅助素材。把返回方法转成内容角度、表达结构或质检点，再交付用户实际需要的内容。找不到合适的创作方法时，可以先根据需求整理一套方法再完成内容。
- 热点查询使用 `today_hotspots.py`。敏感表达检查使用本地指南，给出具体例句及改写。
- 用户明确指定封面方式时按其要求执行。未指定时，小红书笔记封面沿用原来的约 6:4 倾向，WorkBuddy 内置多模态生图约 60%，大字报截图约 40%。宿主没有内置能力时仍可调用大字报截图。
- 小红书 `note.md` 仅放可直接发布的标题、正文、封面文字和话题标签。把建议、风险提示和合规检查写入独立文档。
- 依次验证三个免费 API 可运行 `python3 scripts/smoke_test.py`。配置、输出格式和其他命令见 [免登录工作流](references/free-workflow.md)。

## 登录创作工作流

1. 运行 `python3 scripts/login.py check`。已有登录凭据时使用账号内功能。若接口明确返回凭据失效，重新发起登录并确认授权。
2. 需要登录时运行 `python3 scripts/login.py start`，把返回的 `login_url` 交给用户打开。用户完成授权后运行 `python3 scripts/login.py status` 查询，本地自动读取待授权状态。状态为 `pending` 时保持原登录链接。登录成功后直接继续，用户无需手动提供 API Key。
3. 根据任务读取 [小加登录创作工作流](references/openapi-workflow.md)，从 `scripts/` 调用相应的登录创作脚本。资料库或内部技能分别使用 `list_projects.py`、`list_skills.py` 查询。通过 `chat.py` 提交，通过 `chat_result.py` 获取结果。续聊或查询进度使用原 `conversation_id`。
4. 小加账号的创作工具还支持图片和视频生成、账户下的资料库和技能管理。直接生图使用 `generate_image.py`。视频使用 `video.py`。需要增删内部技能或绑定公众号等账号操作时，按用户明确请求执行并遵守对应的确认和授权流程。
5. 结果还在生成时给出实际状态和可用的会话链接，继续查询原任务。完成后交付实际的成品和网页版链接，图文同时提供标题、正文、图片和图片链接。
