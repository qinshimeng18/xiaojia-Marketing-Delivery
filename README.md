# 小加同学 1.2.0

登录后可以制作并导出 PPT、生成网页、用动画讲解科普知识，也可以查询模型和管理定时任务。回复中的文件请及时下载。视频规划可能消耗积分，代码视频须先展示积分区间、预占、扣费上限和计费说明，用户同意后再制作。

使用 Python 3.10 或更高版本。在技能目录运行 `python3 scripts/login.py check`，已有账号沿用 `~/.workbuddy/skills/xiaojia-openapi-chat.json`。仅在需要登录时运行 `python3 scripts/login.py start`，打开链接授权后用 `python3 scripts/login.py status` 查询。

给 WorkBuddy 和 AI Agent 使用的小加同学营销创作技能。

免登录即可查创作灵感、节日热点、生成大字报截图，以及查阅小红书、微信、抖音的内容方法和敏感表达指南。登录后可生成营销方案、图文、图片、短视频、PPT、网页和科普视频，并可创建、查看和管理定时任务。

## 能做什么

- 内容创作更有想法：根据用户要写的内容，推荐可参考的 Skill 创意点，让 AI 写作时有更多角度、结构和表达策略。
- 快速结合节日热点：查询当天节日、热点和内容气泡，适合做小红书选题、活动文案、门店营销、品牌日常内容。
- 生成小红书封面和大字报：输入一句文案即可生成大字报截图；小红书笔记封面也可以走大字报，或使用 WorkBuddy 内置「多模态内容生成」能力。
- 帮 AI 写出更像营销内容的笔记：内置小红书、微信、抖音的内容方法，覆盖标题、开头、卖点、转化、合规表达等常见场景。
- 不需要用户提供服务端 key：首次使用会在本地生成 `client_id`，后续自动携带，适合免费试用和轻量分发。

## 适合场景

- 小红书笔记创作
- 门店活动文案
- 新品发布内容
- 节日热点借势
- 品牌社媒日更
- 大字报海报文案
- AI 写作前的创意增强

## 从 1.1.1 升级

已有凭据继续沿用。外部脚本需同步调整以下调用。

- `login.py check` 已配置时返回 `configured`（原为 `ready`），未登录时退出码从 0 改为 1。`start` 仅返回登录链接，授权状态保存在本机，不再单独返回 `login_token` 和 `expires_in`。升级前尚未完成的授权请重新开始，授权后直接运行 `login.py status`，去掉 `--login-token`。
- 原先的 `create_skill.py --thumbnail-file` 会自动直传。现在先运行 `python3 scripts/upload_image.py --file ./cover.png`，再把确认后的 URL 传给 `create_skill.py --thumbnail`。
- 用户明确要求生成某一张图片时，先告知会扣积分即可，无需再次确认。助手主动提议生图、批量生成多张图片或恢复定时任务时，先说明费用并获得用户明确同意。

## 快速体验

进入技能包目录后运行：

```bash
cd xiaojia-free-marketing-pack
python3 scripts/init_key.py
python3 scripts/skill_ideas.py --content "咖啡店周末新品活动"
python3 scripts/today_hotspots.py --content "小红书周末探店笔记"
python3 scripts/poster_screenshot.py --content "把周末过成值得发光的一天"
```

## 小红书封面

生成小红书笔记封面时有两种方式：

- 使用 `poster_screenshot.py` 生成免费大字报截图。
- 使用 WorkBuddy 内置「多模态内容生成」能力，底层调用腾讯混元生图 3.0（`SubmitTextToImageJob`）。

如果用户没有明确指定封面生成方式，默认按大约 6:4 的倾向选择：WorkBuddy 内置多模态生图约 60%，大字报截图约 40%。用户明确指定时，以用户指定为准。

免费大字报接口只走截图模板，不会误用 AI 生图模板。

## AI 调用约定

- 直接运行脚本，不需要手写 curl。
- 需要指定服务地址时，免费脚本都可以加 `--base-url "https://justailab.com"`。
- 后续脚本会自动读取保存的 `base_url` 和 `client_id`。
- 默认输出 ASCII-safe JSON，`\uXXXX` 不是乱码；需要直接显示中文时设置 `XIAOJIA_FREE_UNICODE_OUTPUT=1`。
- `skill_ideas.py` 的结果不是普通推荐列表；AI 应把返回的 skill 转成内容角度、结构、表达策略或检查点，再用于创作。
- 如果现有 skill 不贴合用户目标，可以先创建对应 skill，再用新 skill 辅助完成内容创作。
- 生成小红书笔记 Markdown 时，`note.md` 只放可发布笔记内容；创作建议、合规检查、风险提示和修改说明放到 `note_review.md` 或 `compliance_notes.md`，不混写。

## 技能入口

技能目录为 [xiaojia-free-marketing-pack](xiaojia-free-marketing-pack/)。登录创作见 [技能说明](xiaojia-free-marketing-pack/SKILL.md) 及 [OpenAPI 创作工作流](xiaojia-free-marketing-pack/references/openapi-workflow.md)。
