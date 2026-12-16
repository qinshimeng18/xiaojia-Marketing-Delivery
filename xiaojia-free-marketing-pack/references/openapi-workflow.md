# 小加同学登录创作工作流

在技能包根目录执行以下命令。

## OpenAPI 接入

按任务需要读取对应文档：

- 直接接入小加 Agent、调试 SSE、实现第三方调用方或处理表单续聊：[agent-chat-stream-api.md](agent-chat-stream-api.md)
- 查询积分余额、预占积分、扣费或退款明细：[credits-api.md](credits-api.md)（按需查询，不要轮询；定时任务同一 API Key 不低于 60 秒一次）
- 调用自由生图、避免单次请求超时、轮询生图结果：[images-api.md](images-api.md)
- 绑定微信公众号、同步草稿和查询任务状态：[wechat-draft-api.md](wechat-draft-api.md)

相关文档定义 `/openapi/agent/chat_stream` 的流式协议，以及 `/openapi/credits/balance`、`/openapi/credits/usage` 的同步 JSON 协议。积分接口已经存在，不要重复实现积分功能。

- 宿主支持 Tool/Skill 流式输出时，可逐块展示 `message`
- 宿主只能一次性返回 Tool 结果时，仍需完整消费 SSE，并在 `done` 后聚合交付
- 宿主不适合维护长连接时，继续使用现有 `chat_submit + chat_result` 脚本
- 本轮不依赖官方 CLI；`input_required` 由 AI 通过自然语言收集，再提交 `form_data`
- 用户询问当前积分时查询余额接口；询问某次会话消耗时使用 `conversation_id` 查询明细接口

## 营销创作工作流

1. 按根目录 `SKILL.md` 完成登录检查。以下流程适用于需要使用小加账号的任务。
2. 如果任务依赖资料库，先运行 `scripts/openapi/list_projects.py`，选择一个或多个 `project_id`。
3. 如果任务依赖特定技能，先运行 `scripts/openapi/list_skills.py`，选择一个或多个 `skill_id`。
4. 运行 `scripts/openapi/chat.py`，传入 `--message`，必要时再传 `--project-id`、`--skill-id`。
5. 保留返回的 `conversation_id`，用 `scripts/openapi/chat_result.py --conversation-id ID` 获取结果。
6. 续聊复用原来的 `conversation_id`。`confirm_info` 支持自然语言修订和 `form_id + form_data` 结构化提交。

### 微信公众号草稿箱工作流

1. 用户要求绑定公众号时，先运行 `list_wechat_accounts.py` 查看当前个人或指定团队的绑定。
2. 需要新增绑定时运行 `bind_wechat_account.py`；把授权链接交给用户，由公众号管理员在 15 分钟内完成微信授权。绑定不能静默完成。如果管理员已操作但脚本仍显示 `pending`，提示用户查看微信授权页面上的失败信息，然后重新发起绑定。
3. 用户要求同步文章时，必须使用已经 `completed` 的 `generate_notes` 分支结果；结果中需有结构化 `note` 组件，并包含标题、正文和至少一张图片。`common` / `generate_plan` 的展示结果不能直接同步，需先让小加生成图文笔记。
4. 只有一个公众号时可直接同步；有多个公众号时先让用户选择，不能猜目标账号。
5. 运行 `sync_wechat_draft.py --conversation-id ...`。多篇文章用 `--component-index` 指定要同步的篇目。
6. 只有脚本返回 `sync_status=done` 才能说草稿同步成功；`pending/processing/submitting` 表示仍在处理，`failed` 表示失败，`unknown` 必须提示用户去公众号后台人工核对，不能自动重试。
7. 本能力只写入草稿箱，不执行正式发布，不向公众号粉丝推送。

### 视频生成工作流

- 使用 `scripts/openapi/video.py plan --message "需求"` 请求视频方案，保存返回的 `conversation_id`；用既有 `chat_result.py` 等待方案生成，再用 `video.py result --conversation-id ID` 读取方案。
- 将 `action.summary`、分镜、`display_estimated_credits` 和 `revision` 交给用户。方案完成不等于视频完成；视频仅在用户明确确认后批准。
- 本地视频参考图使用 `video.py plan --image-file /absolute/path/reference.png`，可重复传入。脚本直传并确认后将 `upload_id` 交给视频方案接口，模型的实际参考图上限仍生效。
- 确认后调用 `video.py approve --conversation-id ID --action-id ACTION --revision N --confirm`。不得由 Agent 自行代替用户确认费用；价格或 revision 变化后重新展示并确认。
- 用户拒绝时使用 `video.py reject --conversation-id ID --action-id ACTION`；修改方案通过原会话发送新需求，不编辑派生字段。
- 用 `video.py result --conversation-id ID` 查询。仅当 `generation_status=completed` 且有 `video_urls` 时交付视频；`executing/pending/running/queued` 不是失败。超时、断线或提交结果未知时先查询，不重复批准或创建付费任务。
- 优先使用宿主的原生视频展示能力；不支持时交付视频链接及网页版会话链接，不用脚本文案冒充生成视频。

## 结果交付

- `branch` 表示实际走到的营销分支，比如 `collect_info`、`confirm_info`、`generate_plan`、`generate_notes`、`generate_image`
- 同步公众号草稿只接受 `generate_notes` 产出的结构化图文笔记；不要把 `common` / `generate_plan` 展示结果当作可同步文章
- `result` 是首选的结构化结果
- `text` 只作为兜底摘要
- `conversation_id` 必须保留，用于后续续聊
- `web_url` 是网页版结果链接，格式为 `https://justailab.com/pages/agent/preview?conversation_id=<conversation_id>`
- 任务一旦完成，先完整返回结果，再决定是否追加一句简短追问；不要先问用户要不要修改
- 有图文结果时，必须一次性返回标题、正文和 `web_url`，并按固定规则把图片交付出去
- 如果只有文字结果，至少返回文字内容和 `web_url`
- 可以在完整结果后再补一句很短的追问，但这句追问不能放在结果前面，也不能替代结果本体
- 只要结果里有图片，就必须把图片发出来，不能省略图片
- 有图片却没有把图片交付出去的完成态结果，视为不合格
- 优先级固定为：直接发送图片 -> Markdown 图片展示
- 如果当前环境支持直接发送图片，先发送图片，再发送文字结果和 `web_url`
- 如果不能直接发图，必须使用 Markdown 图片语法 `![](<url>)` 展示图片，再发送文字结果和 `web_url`
- Markdown 图片展示后，仍然要把原始图片链接列出来
- `web_url` 不管哪种情况都必须发送
- 缺少 `web_url` 的完成态结果视为不合格
- 图文笔记需要同时返回标题、文案和图片链接
- 图文笔记图片通常在 `result.result.components[].data.images[].url`
- 图文笔记标题通常在 `result.result.components[].data.title`
- 图文笔记正文通常在 `result.result.components[].data.content`

## 命令

查询资料库

```bash
python3 scripts/openapi/list_projects.py
```

查询技能

```bash
python3 scripts/openapi/list_skills.py
python3 scripts/openapi/list_skills.py --source personal --enabled all --page-size 50
```

创建技能的本地封面先上传：

```bash
python3 scripts/openapi/upload_image.py --file "/path/to/cover.png"
```

取得响应中真实的 `url` 后，再创建技能；下列 `CONFIRMED_URL` 必须替换成该 URL：

```bash
python3 scripts/openapi/create_skill.py \
  --name "自动化测试 Skill" \
  --description "用于自动化测试" \
  --prompt-file "./prompt.md" \
  --thumbnail "CONFIRMED_URL" \
  --category "note" \
  --verify
```

更新小加内部技能

```bash
python3 scripts/openapi/update_skill.py \
  --skill-id "skill_xxx" \
  --prompt-content "新的测试 prompt" \
  --verify
```

提交新任务

```bash
python3 scripts/openapi/chat.py --message "帮我做一份新品 campaign plan"
```

查询任务结果

```bash
python3 scripts/openapi/chat_result.py \
  --conversation-id "existing-conversation-id"
```

查询已绑定的公众号

```bash
python3 scripts/openapi/list_wechat_accounts.py
```

绑定个人公众号

```bash
python3 scripts/openapi/bind_wechat_account.py
```

查询或绑定团队公众号时传入对应的 `--team-id`。

将已完成会话的第一篇文章同步到公众号草稿箱

```bash
python3 scripts/openapi/sync_wechat_draft.py \
  --conversation-id "existing-conversation-id"
```

多篇文章用 `--component-index` 指定篇目；多个公众号由用户选择后传入对应的 `--authorizer-appid`。

直接生成图片

```bash
python3 scripts/openapi/generate_image.py \
  --prompt "一张适合咖啡店开业活动的小红书封面图" \
  --model image-2 \
  --pic-scale "3:4"
```

图生图可直接传本地图片，脚本会申请签名、把原图 PUT 到 COS 并确认，然后将确认响应的 URL 用作参考图：

```bash
python3 scripts/openapi/generate_image.py \
  --prompt "保持人物和产品不变，把背景改成海边日落" \
  --image-file "/absolute/path/reference.png" \
  --model image-2 \
  --pic-scale "3:4"
```

已有本服务 COS 图片时使用 `--image-url`。多张参考图可重复传入 `--image-file` 或 `--image-url`，最多 14 张；只支持 PNG、JPEG、WebP。不要把图片 URL 隐式塞进聊天文本来代替专用参数。

OpenAPI 上传原图的使用截止时间见确认结果 `storage_expires_at`，按签发时间加 30 天计算；过期后应重新上传。需要长期保存时，在截止前下载或转存，不把该 URL 当作永久技能封面或资料库地址。生成结果图片的保留规则不受这项上传策略影响。

旧服务缺少 `storage_expires_at` 时，只把本次新上传 URL 用于当前任务；已有旧 URL 无法确认期限则重新上传，不把缺少字段当成永久有效。

所有本地图片（含技能封面）必须先按上述流程上传并确认，再向业务接口传 URL 或该接口要求的上传 ID。禁止向 OpenAPI 或插件工具传 Base64/data URI 文件正文；不要调用旧 `images/upload`、`skills/upload_thumbnail`，不要传 `thumbnail_file_data` / `file_data` 或使用 `create_skill.py --thumbnail-file`。即使工具 schema 仍保留这些兼容参数也不得使用。仅有要求 Base64 的插件上传工具且没有 CLI/文件读取能力时，先由客户端完成直传并提供 URL，不构造 Base64，也不伪造上传结果。技能创建、更新传 `thumbnail` URL，实际封面以技能接口返回的 `data.thumbnail` 为准。`generate_image.py --image-file` 在客户端先直传再传 URL，仍可使用。

默认生图模型是 `image-2`；服务端负责普通供应商失败后的降级。脚本保留既有 `doubao-5.0` 参数名称，提交时使用 Seedream 5.5。内容审核失败沿用项目通用策略，提前尝试豆包一次，豆包仍失败则终止。
脚本默认先调用线上同源的 AI 提示词增强，再提交生图；只有用户明确要求原词直出时才加 `--raw-prompt`。同一次重试应复用 `--idempotency-key`，避免重复提交和重复预占积分。
脚本会显式发送 `wait_for_completion=false`，先提交任务再轮询结果；`--max-wait-time` 是包含休眠和查询的总预算，不要让宿主等待单个 `/images/generate` 请求完成。

继续已有会话

```bash
python3 scripts/openapi/chat.py \
  --conversation-id "existing-conversation-id" \
  --message "把内容方向改成更适合小红书种草的表达"
```

## 资料库和内部技能

- 当用户给了明确资料范围，优先使用 `project_id`
- 当用户想用特定营销能力链路时，优先使用 `skill_id`
- 当任务是创建、更新、验证或清理 JustAI 内部 Skill 时，使用 `create_skill.py` / `update_skill.py` / `get_skill.py` / `delete_skill.py`；这些脚本通过 OpenAPI API key 调用 `/openapi/skills/*`，不要要求用户提供 `Session-Id`

## 慢任务和重试

- 图文和图片任务使用 `chat_result.py` 轮询时，默认至少等待 300 秒；`running` 或轮询超时仍可用原会话继续查询。
- 提交结果未知时优先查询原任务，避免重复创建任务或扣费。
