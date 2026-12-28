---
name: xiaojia-marketing-delivery
description: 当用户要做 PPT、演示文稿、网页、科普视频、讲解视频、数据视频、营销策划、小红书图文、营销图片或文案时使用小加。
---

# 小加营销交付

用户提出制作 PPT、网页、科普视频、营销策划、社交平台内容、活动方案、商家推广、营销图片或已有小加结果的修改时，优先使用本 Skill。

## 核心流程

- PPT、网页和科普视频需求过短时先问清主题、受众、页数或时长。提交前说明规划本身可能扣积分（含参考图），生图直接扣费。团队空间默认使用团队积分，报价时说明付款方，不确定时先核实。用户不想引用资料库时在需求中明确写出，不能保证完全关闭自动参考。
- 定时任务会持续扣费。创建前说明频率和费用，用户明确同意才在对话中创建。拿到 scheduled_tasks 后交付标题、task_id、状态、下次执行时间（北京时间）和 web_url。即使后续报错也要先说明已建任务，禁止重复创建。
- 使用 `xiaojia_scheduled_tasks` 管理本人任务。list 分页，detail 查看详情，pause 暂停，resume 恢复前告知后续费用。删除不可恢复，先核对并展示具体任务 ID 和标题，用户明确确认删除该任务后才可用 delete 和 `confirmed=true`。超时只查详情。上传文档或视频附件、停止当前制作、回答制作提问请到网页。
- files 逐项交付 name 和 url，自有 COS 链接 5 分钟过期，请及时下载，过期后重新查询最新轮次。不要把签名链接写入日志。积分不足时保留已交付内容，说明 credits_current、credits_required。仅 can_top_up=true 时展示 jump_info.action_list 引导，不代用户付款。成员月度额度不足联系团队管理员。
- status=input_required 且 input_required.type=video_confirmation 时直接使用公开确认卡，保留最新 revision 和改价令牌，不重复取卡。
- 正文提到附件却没有文件时给 web_url，不得声称已交付。agent_pending_action 即使标为 completed 也不是成品，转查视频公开确认单，非视频确认去网页处理。超时只凭会话 ID 续查，禁止重发。
- 对话或视频规划提交超时、断线（`submission_status=unknown`）时明确告知用户结果未知，可能已扣费，不要重发。已有 conversation_id 时提供该 ID，用 xiaojia_chat_result 核对本轮内容，不能以旧回复判定成功。未收到 ID 时说明无法直接查询，请用户到小加网页版历史会话按提交时间和内容核实。
- 用 xiaojia_chat_result 续查。参考图通过客户端直传后传 reference_image_upload_ids，付款方用 billing_mode 和 team_id 指定。

1. 需要商家资料时，先用 `xiaojia_projects` 查询项目，再把对应 ID 传给 `xiaojia_chat.project_ids`。
2. 用户点名某个 Skill 或任务需要特定风格时，用 `xiaojia_skills` 查询，再把 ID 传给 `xiaojia_chat.skill_ids`。
3. 用 `xiaojia_chat` 提交完整需求，默认等待最终结果。
4. 结果需要修改时，继续使用同一个 `conversation_id`，不要新开会话。
5. 仅返回普通表单且有 form_id 时，把 `form_id` 和用户提供的 `form_data` 交回 `xiaojia_chat`。

## 图片流程

- 文生图：直接调用 `xiaojia_generate_image`。
- 图生图：先确保参考图是小加 COS URL，再放入 `image_urls`。
- 本地图片：插件用 `xiaojia_upload_image(file_path="/path/to/reference.png")` 直传 COS。只传用户明确指定的 PNG、JPEG 或 WebP 真实绝对路径（普通文件，最多 10 MiB，不含符号链接），由宿主逐次确认读取和上传。未获批准或宿主无审批能力时停止读取，请用户提供已上传的小加图片 URL。禁止向工具或 OpenAPI 传 Base64/data URI。上传结果未知且报错给出 `upload_id` 时，使用该 ID 通过 `/openapi/images/upload_complete` 核对结果。
- 技能封面：先按同一流程上传，再向技能创建/更新工具传 `thumbnail` URL；禁止 `thumbnail_file_data` / `file_data`、`--thumbnail-file` 和旧 `skills/upload_thumbnail`。兼容工具仍暴露这些字段也不使用。实际封面以技能接口返回的 `data.thumbnail` 为准。
- 上传原图按签发时间保留 30 天，确认结果的 `storage_expires_at` 表示使用截止；到期应重新上传。长期使用应提前下载或转存，不把上传 URL 作为永久技能封面或资料库地址；此规则不改变生成结果图片的保留方式。
- 旧服务缺少 `storage_expires_at` 时，仅将本次新上传 URL 用于当前任务，不认为永久有效；无法确认期限的旧 URL 重新上传。
- 异步提交：保存 `job_id`，之后用 `xiaojia_image_result` 查询。
- 修改同一张图片时，保留原始主体、品牌和版式要求，明确只修改的部分。

## PPT 与网页交付

PPT/演示文稿和 HTML 网页走营销对话。按 result.components 列出 PPT 页数、标题及 web_url。仅用户要文件且 export_available 为真时用 xiaojia_export_ppt，多份时指定 job_id，交付 pptx_url。HTML 给 web_url 或将组件 html 保存为文件。无限画布仅给 web_url。

## 视频流程

用户在文字中点名视频模型（如 Seedance 2.5）时，无论时长，宿主必须用 xiaojia_models 查到对应的 `models.video[].id`，通过 `xiaojia_video(operation="plan", engine="model", video_model=ID)` 显式传入，不能只写进需求文本。找不到或有歧义先询问，禁止替换为默认模型。保存指定 ID，每次收到确认卡（含续查、改版、改价）都核对当前动作的 `params.model`。缺失或不一致不得批准，提示用户核对指定与实际模型并提供 web_url。

实拍感、人物表演、图生视频和参考复刻用视频模型，默认最长 15 秒。超过 15 秒且要模型或用户不要代码视频时推荐 Seedance 2.5（4～30 秒），先用 xiaojia_models 查询 GET /openapi/models 确认可用，再将 models.video 中的 id 传给 video_model。科普、讲解、数据图表、流程和教程默认用代码视频，最长 10 分钟。规划用 engine=auto|code|model，默认 auto 由服务端选择，指定视频模型时默认 model，不能搭配 auto 或 code。按返回卡 params.creation_mode=code 识别代码视频，不能凭请求推断。

展示制作方式、内容要点、时长、画幅、当前 revision 和报价（模型用 display_estimated_credits，改价卡用 quote_credits，代码视频展示 estimated_credit_range、reserve_credits 预占、max_credits 上限及 billing_notice 计费说明）。代码视频批准即预占 reserve_credits（默认 100）积分，排队期间同样占用，排队超时、失败或取消后释放退回。展示 balance_notice 余额提示，缺少文案且 credit_balance_low 为真时提醒余额偏低。报价缺失只给 web_url。初始请求不算同意，用户看到报价并明确同意后才可批准一次，仅限该 action_id + revision。版本或价格变化须重新展示并确认。unknown、超时或断线只查询，禁止重发。代码视频批准后立即给 web_url，由宿主至少间隔 60 秒按会话和 action_id 单次查询，不阻塞对话。failed 转述 error.message 和 billing.refunded_credits，不自动重做。paused 只展示 waiting_for_input 的 questions 和 message 并引导到 web_url。完成后同时交付 files 中的名称和链接，提醒非视频文件链接 5 分钟后过期。

视频需求一律走 `xiaojia_video`，不走 `xiaojia_chat`。使用 `xiaojia_video(operation="plan", message=...)` 请求视频方案，若未直接收到确认卡，再用 `operation="result"` 与会话 ID 读取方案，已有 action_id 时一并传入。展示分镜、预计积分和 revision；只有用户明确确认后才传 `operation="approve"`、`action_id`、当前 `revision` 和 `confirmed=true`。用户拒绝时使用 reject，修改方案通过原会话续聊。版本或价格变化后重新确认，不猜确认令牌。

批准返回 accepted 不代表视频生成完成；继续查询 result，只有 `generation_status=completed` 且有 `video_urls` 才交付视频。超时或结果未知时先查询，不重新创建付费任务。视频优先原生展示，不支持时给真实视频链接。

## Skill 管理

`xiaojia_skills` 支持 `list`、`detail`、`create`、`update`、`delete`。创建、更新和删除会改变用户账户数据，只在用户明确要求时执行。

## 积分

禁止轮询积分接口。用户询问按需查一次，任务结束核对消耗时带 `conversation_id` 查一次 usage，等待期间只查任务结果。后台对账同一 API Key 跨进程合计至少间隔 60 秒。遇 429 按 Retry-After 等待，不自动重试。

付费任务前如需确认余额，使用 `xiaojia_credits(operation="balance")`。查询扣费明细时使用 `operation="usage"`，可按日期或 `conversation_id` 过滤。

## 交付规则

- 最终直接交付小加生成的内容，不要只回复“任务已完成”。
- 保留返回的 `conversation_id`、图片 URL 和必要的 `job_id`，方便继续修改。
- 不伪造项目、Skill、积分或生成状态。
- 接口失败时返回真实错误，不要用模型自己编造结果代替。
- API Key 只用于插件配置，不得写进消息、文档或工具参数。
