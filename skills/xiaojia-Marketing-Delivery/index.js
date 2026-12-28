import { constants } from 'node:fs'
import { basename, extname, isAbsolute, resolve } from 'node:path'
import { lstat, open, readFile, realpath } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { BUNDLED_SKILL_RANK } from '@deepseek-ai/dsh-skill'
import { defineTool } from '@deepseek-ai/dsh-tools'
import Schema from '@deepseek-ai/schemastery'

import { DEFAULT_BASE_URL, validateImageUploadSize, XiaojiaClient } from './client.js'
import { resolveApiKey } from './credentials.js'

export const name = 'xiaojia-marketing-delivery'
export const inject = ['tools', 'skills']

export const Config = Schema.object({
  apiKey: Schema.string().default(''),
  baseUrl: Schema.string().default(DEFAULT_BASE_URL),
  requestTimeoutMs: Schema.number().default(20_000),
  taskTimeoutMs: Schema.number().default(300_000),
  pollIntervalMs: Schema.number().default(2_000),
})

const SKILL_NAME = 'xiaojia-marketing-delivery'
const SKILL_DESCRIPTION = '调用小加完整营销能力，完成PPT、演示文稿、PowerPoint、slides、deck、presentation、网页、科普视频、讲解视频、数据视频、营销策划、内容生成、项目资料库引用、Skill 管理、文生图、图生图和结果迭代。'
const SKILL_FILE_URL = new URL('./skills/xiaojia-marketing-delivery/SKILL.md', import.meta.url)
const SKILL_RESOURCE_BASE = {
  kind: 'directory',
  path: fileURLToPath(new URL('./skills/xiaojia-marketing-delivery/', import.meta.url)),
}

function stripFrontmatter(content) {
  return content.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '')
}

function renderJson(_args, value) {
  return [{ type: 'text', text: JSON.stringify(value, null, 2) }]
}

const jsonOutput = {
  schema: { type: 'json' },
  render: renderJson,
}

function copyDefined(source, keys) {
  const target = {}
  for (const key of keys) {
    if (source[key] !== undefined && source[key] !== '') target[key] = source[key]
  }
  return target
}

function requireText(value, fieldName) {
  const resolved = String(value || '').trim()
  if (!resolved) throw new Error(`${fieldName} is required.`)
  return resolved
}

function normalizeEnabledFilter(value) {
  if (value === undefined || value === 'all') return value
  return value === 'true'
}

function buildSkillPayload(args) {
  if (args.operation === 'list') {
    const payload = {
      source: args.source || 'all',
      page: args.page || 1,
      page_size: args.page_size || 20,
    }
    Object.assign(payload, copyDefined(args, ['keyword', 'category', 'sort_by', 'include_details', 'is_featured']))
    const enabled = normalizeEnabledFilter(args.enabled_filter)
    if (enabled !== undefined) payload.enabled = enabled
    return ['/openapi/skills/list', payload]
  }

  const editableFields = [
    'name', 'description', 'prompt_content', 'thumbnail', 'category', 'keywords',
    'market_status', 'review_status', 'load_strategy', 'applicable_stages', 'priority',
    'enabled', 'share_prompt_visible', 'market_prompt_visible', 'thumbnail_file_name',
    'thumbnail_file_data', 'thumbnail_content_type',
  ]
  const payload = copyDefined(args, editableFields)
  if (args.operation === 'create') {
    delete payload.review_status
    delete payload.share_prompt_visible
    payload.name = requireText(args.name, 'name')
    payload.description = requireText(args.description, 'description')
    payload.prompt_content = requireText(args.prompt_content, 'prompt_content')
    return ['/openapi/skills/create', payload]
  }
  const skillId = requireText(args.skill_id, 'skill_id')
  if (args.operation === 'detail') return ['/openapi/skills/detail', { skill_id: skillId }]
  if (args.operation === 'delete') return ['/openapi/skills/delete', { skill_id: skillId }]
  if (args.operation === 'update') {
    delete payload.enabled
    delete payload.thumbnail_file_name
    delete payload.thumbnail_file_data
    delete payload.thumbnail_content_type
    if (!Object.keys(payload).length) throw new Error('At least one editable field is required for update.')
    return ['/openapi/skills/update', { skill_id: skillId, ...payload }]
  }
  throw new Error(`Unsupported skill operation: ${args.operation}`)
}

const chatOptions = {
  billing_mode: { type: 'string', enum: ['personal', 'team'] },
  team_id: { type: 'string' },
  reference_image_upload_ids: { type: 'array', items: { type: 'string' }, description: '客户端先直传图片，再传已确认的 upload_id。' },
  reference_conversation_id: { type: 'array', items: { type: 'string' } },
  language: { type: 'string' }, image_model: { type: 'string' }, text_model: { type: 'string' },
}

function chatFields(args) {
  return {
    billingMode: args.billing_mode, teamId: args.team_id, referenceImageUploadIds: args.reference_image_upload_ids,
    referenceConversationIds: args.reference_conversation_id, language: args.language, imageModel: args.image_model, textModel: args.text_model,
  }
}

async function readApprovedImage(ctx, path, exec) {
  if (typeof path !== 'string' || !isAbsolute(path) || resolve(path) !== path || /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(path)) {
    throw new Error('请提供用户指定的规范绝对路径。')
  }
  const contentType = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }[extname(path).toLowerCase()]
  if (!contentType) throw new Error('仅支持 PNG、JPEG 或 WebP。')
  const approval = ctx.get?.('approval')
  if (!exec.agent || !approval || await approval.request({
    agent: exec.agent, callId: exec.callId, signal: exec.signal, toolName: 'xiaojia_upload_image',
    reason: `允许读取 ${JSON.stringify(path)} 并将原图上传至小加 COS 吗？`,
  }) !== 'allowed-once') throw new Error('未获得单次上传授权，请提供已上传的小加图片 URL。')
  exec.signal?.throwIfAborted()
  if (await realpath(path) !== path) throw new Error('请使用真实路径，不支持符号链接。')
  const before = await lstat(path)
  if (!before.isFile()) throw new Error('仅支持普通图片文件。')
  const file = await open(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK)
  try {
    const stat = await file.stat()
    if (!stat.isFile() || stat.dev !== before.dev || stat.ino !== before.ino) throw new Error('文件已变化，请重新确认。')
    validateImageUploadSize(stat.size)
    // 固定读取上限，避免检查后文件增长导致无界读取。
    const bytes = Buffer.alloc(stat.size)
    let offset = 0
    while (offset < bytes.length) {
      exec.signal?.throwIfAborted()
      const { bytesRead } = await file.read(bytes, offset, bytes.length - offset)
      if (!bytesRead) throw new Error('文件已发生变化，请重新确认。')
      offset += bytesRead
    }
    const valid = contentType === 'image/png' ? bytes.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex'))
      : contentType === 'image/jpeg' ? bytes.subarray(0, 3).equals(Buffer.from('ffd8ff', 'hex'))
        : bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP'
    if (!valid) throw new Error('图片内容与扩展名不符。')
    return { bytes, contentType, filename: basename(path) }
  } finally {
    await file.close()
  }
}

function registerTools(ctx, client) {
  ctx.tools.register(defineTool({
    name: 'xiaojia_chat',
    description: '制作 PPT、网页和营销内容。定时任务创建前须确认频率和费用，点名视频模型时必须改用 xiaojia_video 并传 video_model。提交结果未知时不要重发，有 ID 用 xiaojia_chat_result 核对本轮，无 ID 到网页版历史会话核实。',
    parameters: {
      ...chatOptions,
      message: { type: 'string', description: 'Marketing request or revision instruction.' },
      conversation_id: { type: 'string', description: 'Existing conversation id for continued iteration.' },
      project_ids: { type: 'array', items: { type: 'string' }, description: 'Optional Xiaojia project or knowledge-base ids.' },
      skill_ids: { type: 'array', items: { type: 'string' }, description: 'Optional Xiaojia Skill ids to preload.' },
      form_id: { type: 'string', description: 'Form id returned when Xiaojia requests structured input.' },
      form_data: { type: 'object', additionalProperties: true, description: 'Structured values for form_id.' },
      wait_for_completion: { type: 'boolean', description: '默认等待结果。指定模型或语言时需读完流，无法提前返回。' },
      timeout_seconds: { type: 'integer', description: 'Total polling timeout in seconds.' },
    },
    output: jsonOutput,
    async execute(args, exec) {
      return client.chat({
        ...chatFields(args),
        message: args.message,
        conversationId: args.conversation_id,
        projectIds: args.project_ids || [],
        skillIds: args.skill_ids || [],
        formId: args.form_id,
        formData: args.form_data,
        waitForCompletion: args.wait_for_completion ?? true,
        timeoutMs: args.timeout_seconds === undefined ? undefined : args.timeout_seconds * 1000,
        signal: exec.signal,
      })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_chat_result',
    description: '按会话 ID 查询已有任务，超时只续查。确认卡的 params.model 与用户点名视频模型的 ID 不一致或缺失时不得批准。',
    parameters: { conversation_id: { type: 'string', required: true } },
    output: jsonOutput,
    execute(args, exec) {
      return client.pollChat(requireText(args.conversation_id, 'conversation_id'), { signal: exec.signal })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_projects',
    description: 'List Xiaojia projects and knowledge bases available to the current account.',
    parameters: {},
    output: jsonOutput,
    execute(_args, exec) {
      return client.request('/openapi/projects/list', {}, { signal: exec.signal })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_skills',
    description: 'List, inspect, create, update, or delete Xiaojia Skills. Mutating operations affect the current Xiaojia account.',
    parameters: {
      operation: { type: 'string', required: true, enum: ['list', 'detail', 'create', 'update', 'delete'] },
      skill_id: { type: 'string' },
      source: { type: 'string', enum: ['all', 'system', 'personal', 'shared', 'market'] },
      enabled_filter: { type: 'string', enum: ['all', 'true', 'false'] },
      keyword: { type: 'string' },
      category: { type: 'string' },
      sort_by: { type: 'string', enum: ['hot', 'latest'] },
      page: { type: 'integer' },
      page_size: { type: 'integer' },
      include_details: { type: 'boolean' },
      is_featured: { type: 'boolean' },
      name: { type: 'string' },
      description: { type: 'string' },
      prompt_content: { type: 'string' },
      thumbnail: { type: 'string' },
      thumbnail_file_name: { type: 'string', description: 'Deprecated. Use thumbnail URL.' },
      thumbnail_file_data: { type: 'string', description: 'Deprecated. Use thumbnail URL from xiaojia_upload_image.' },
      thumbnail_content_type: { type: 'string', description: 'Deprecated. Use thumbnail URL.', enum: ['image/png', 'image/webp'] },
      keywords: { type: 'string' },
      market_status: { type: 'string', enum: ['off', 'listed'] },
      review_status: { type: 'string' },
      load_strategy: { type: 'string', enum: ['always', 'on_demand', 'manual'] },
      applicable_stages: { type: 'array', items: { type: 'string' } },
      priority: { type: 'integer' },
      enabled: { type: 'boolean' },
      share_prompt_visible: { type: 'boolean' },
      market_prompt_visible: { type: 'boolean' },
    },
    output: jsonOutput,
    async execute(args, exec) {
      const [path, payload] = buildSkillPayload(args)
      return client.request(path, payload, { signal: exec.signal })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_upload_image',
    description: '仅上传用户明确指定并单次批准的本地 PNG/JPEG/WebP（≤10 MiB）。传 file_path，直传 COS 后返回确认 URL。禁止传 data URI。',
    parameters: {
      file_path: { type: 'string', description: '用户指定的真实绝对路径，不接受符号链接。' },
      file_name: { type: 'string', description: 'Deprecated. Use file_path.' },
      image_base64: { type: 'string', description: 'Deprecated. Use file_path.' },
      content_type: { type: 'string', description: 'Deprecated. Use file_path.', enum: ['image/png', 'image/jpeg', 'image/webp'] },
    },
    output: jsonOutput,
    async execute(args, exec) {
      if (args.file_path !== undefined) {
        if ([args.file_name, args.image_base64, args.content_type].some(value => value !== undefined)) {
          throw new Error('file_path 不能混用旧上传参数。')
        }
        const image = await readApprovedImage(ctx, args.file_path, exec)
        return client.uploadImage({ ...image, signal: exec.signal })
      }
      if (!args.file_name || !args.image_base64 || !['image/png', 'image/jpeg', 'image/webp'].includes(args.content_type)) {
        throw new Error('请提供 file_path。')
      }
      const dataUri = /^data:([^;,]+)(?:;[^,;]+)*;base64,([\s\S]*)$/i.exec(args.image_base64.trim())
      const declaredType = dataUri?.[1].trim().toLowerCase().replace(/^image\/jpg$/, 'image/jpeg')
      const encoded = dataUri && declaredType === args.content_type && dataUri[2].replace(/\s/g, '')
      const bytes = encoded ? Buffer.from(encoded, 'base64') : null
      if (!bytes || bytes.toString('base64') !== encoded) {
        throw new Error('invalid_image_base64: image_base64 必须是与 content_type 一致的 PNG、JPEG 或 WebP data URI，图片尚未上传。')
      }
      const suffix = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' }[args.content_type]
      const stem = args.file_name.trim().split(/[\\/]/).at(-1).replace(/\.[^.]*$/, '').replace(/\0/g, '')
      return client.uploadImage({
        filename: (stem || 'image').slice(0, 255 - suffix.length) + suffix,
        contentType: args.content_type,
        bytes,
        signal: exec.signal,
      })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_generate_image',
    description: 'Generate or edit marketing images through Xiaojia. Pass Xiaojia COS image_urls for image-to-image.',
    parameters: {
      prompt: { type: 'string', required: true },
      model: { type: 'string', enum: ['image-2', 'image-flash', 'doubao-5.0'] },
      req_key: { type: 'string' },
      pic_scale: { type: 'string' },
      template_id: { type: 'integer' },
      conversation_id: { type: 'string' },
      negative_prompt: { type: 'string' },
      image_urls: { type: 'array', items: { type: 'string' } },
      raw_prompt: { type: 'boolean' },
      idempotency_key: { type: 'string' },
      wait_for_completion: { type: 'boolean' },
      timeout_seconds: { type: 'integer' },
    },
    output: jsonOutput,
    execute(args, exec) {
      return client.generateImage({
        prompt: args.prompt,
        model: args.model,
        reqKey: args.req_key,
        picScale: args.pic_scale,
        templateId: args.template_id,
        conversationId: args.conversation_id,
        negativePrompt: args.negative_prompt,
        imageUrls: args.image_urls || [],
        rawPrompt: args.raw_prompt,
        idempotencyKey: args.idempotency_key,
        waitForCompletion: args.wait_for_completion ?? true,
        timeoutMs: args.timeout_seconds === undefined ? undefined : args.timeout_seconds * 1000,
        signal: exec.signal,
      })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_image_result',
    description: 'Query a previously submitted Xiaojia image generation job.',
    parameters: {
      job_id: { type: 'string', required: true },
    },
    output: jsonOutput,
    execute(args, exec) {
      return client.request('/openapi/images/result', { job_id: args.job_id }, { signal: exec.signal })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_credits',
    description: '查询余额或消耗明细，禁止轮询。用户询问按需查一次，任务结束带 conversation_id 查一次 usage，等待时只查结果接口。定时对账同一 API Key 跨进程合计至少间隔 60 秒，429 按 Retry-After 等待，不自动重试。',
    parameters: {
      operation: { type: 'string', required: true, enum: ['balance', 'usage'] },
      start_date: { type: 'string' },
      end_date: { type: 'string' },
      conversation_id: { type: 'string' },
      page: { type: 'integer' },
      page_size: { type: 'integer' },
    },
    output: jsonOutput,
    execute(args, exec) {
      if (args.operation === 'balance') {
        return client.request('/openapi/credits/balance', {}, { signal: exec.signal })
      }
      const payload = copyDefined(args, ['start_date', 'end_date', 'conversation_id', 'page', 'page_size'])
      return client.request('/openapi/credits/usage', payload, { signal: exec.signal })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_models',
    description: '查询当前账号可用模型，视频规划前核对 models.video 中的名称和 ID。',
    parameters: {},
    output: jsonOutput,
    execute(args, exec) {
      return client.listModels({ signal: exec.signal })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_scheduled_tasks',
    description: '查看、暂停、恢复或删除本人定时任务。恢复可能持续扣费。删除不可恢复，须先展示任务 ID 和标题，用户明确同意删除该任务后才传 confirmed=true。',
    parameters: {
      operation: { type: 'string', required: true, enum: ['list', 'detail', 'pause', 'resume', 'delete'] },
      task_id: { type: 'string' }, confirmed: { type: 'boolean' },
      limit: { type: 'integer' }, offset: { type: 'integer' },
    },
    output: jsonOutput,
    execute(args, exec) {
      return client.scheduledTasks({ operation: args.operation, taskId: args.task_id, limit: args.limit,
        offset: args.offset, confirmed: args.confirmed, signal: exec.signal })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_export_ppt',
    description: '仅用户要求 PPTX 文件且 export_available 为真时调用。多份时指定 job_id，交付 pptx_url。',
    parameters: {
      conversation_id: { type: 'string', required: true },
      job_id: { type: 'string' },
    },
    output: jsonOutput,
    execute(args, exec) {
      return client.exportPpt({ conversationId: requireText(args.conversation_id, 'conversation_id'), jobId: args.job_id, signal: exec.signal })
    },
  }))

  ctx.tools.register(defineTool({
    name: 'xiaojia_video',
    description: '用户点名视频模型时必须查 xiaojia_models，传 engine=model 和 video_model 对应 ID，不能仅写进文本。逐版核对确认卡 params.model，缺失或与指定 ID 不一致不得批准。规划提交结果未知时不要重发，有 ID 用 xiaojia_chat_result 核对本轮，无 ID 到网页版历史会话核实。规划、查询或拒绝视频，代码视频批准即预占，排队期间同样占用。展示当前 action_id、revision 和报价后，用户明确同意才可批准一次，改价或换版重新确认。报价缺失只给 web_url，超时、断线或 unknown 只查询，禁止重发。',
    parameters: {
      operation: { type: 'string', required: true, enum: ['plan', 'result', 'approve', 'reject'] },
      message: { type: 'string' }, conversation_id: { type: 'string' },
      ...chatOptions,
      engine: { type: 'string', enum: ['auto', 'code', 'model'] },
      video_model: { type: 'string', description: '仅 plan，使用模型目录 ID。' },
      action_id: { type: 'string' }, revision: { type: 'integer' },
      confirmed: { type: 'boolean', description: 'Only true after the user explicitly confirms this plan and cost.' },
      price_confirmation_token: { type: 'string' },
    },
    output: jsonOutput,
    execute(args, exec) {
      if (args.operation === 'plan') return client.chat({
        ...chatFields(args), videoPlan: true, videoModel: args.video_model, engine: args.engine,
        message: requireText(args.message, 'message'), conversationId: args.conversation_id, signal: exec.signal,
      })
      const conversation_id = requireText(args.conversation_id, 'conversation_id')
      if (args.operation === 'result') return client.videoResult({ conversationId: conversation_id, actionId: args.action_id, signal: exec.signal })
      if (!['approve', 'reject'].includes(args.operation)) throw new Error('Unsupported video operation')
      if (args.operation === 'approve' && (args.confirmed !== true || !Number.isInteger(args.revision) || args.revision < 1)) throw new Error('Video approval requires explicit user confirmation and the current revision.')
      const pending_action = { op: `${args.operation}_pending_action`, action_id: requireText(args.action_id, 'action_id') }
      if (args.operation === 'approve') return client.approveVideo({ conversationId: conversation_id, actionId: pending_action.action_id, revision: args.revision, priceConfirmationToken: args.price_confirmation_token, signal: exec.signal })
      return client.request('/openapi/agent/chat_stream', { conversation_id, pending_action, stream: false }, { signal: exec.signal, timeoutMs: 150_000 })
    },
  }))
}

function registerSkill(ctx) {
  const candidate = {
    name: SKILL_NAME,
    description: SKILL_DESCRIPTION,
    invocation: { modelInvocable: true, userInvocable: true },
    provider: SKILL_NAME,
    source: 'bundled',
    resourceBase: SKILL_RESOURCE_BASE,
    rank: BUNDLED_SKILL_RANK,
    locator: SKILL_FILE_URL,
  }
  ctx.skills.registerProvider(() => ({
    name: SKILL_NAME,
    list: () => Promise.resolve([candidate]),
    async get() {
      return {
        name: candidate.name,
        description: candidate.description,
        invocation: candidate.invocation,
        provider: candidate.provider,
        source: candidate.source,
        resourceBase: candidate.resourceBase,
        content: stripFrontmatter(await readFile(SKILL_FILE_URL, 'utf8')),
      }
    },
  }))
}

export function apply(ctx, config = {}) {
  const baseUrl = config.baseUrl || process.env.JUSTAI_OPENAPI_BASE_URL || DEFAULT_BASE_URL
  const client = new XiaojiaClient({
    apiKey: resolveApiKey({ configuredValue: config.apiKey, baseUrl }),
    baseUrl,
    requestTimeoutMs: config.requestTimeoutMs,
    taskTimeoutMs: config.taskTimeoutMs,
    pollIntervalMs: config.pollIntervalMs,
  })
  registerTools(ctx, client)
  registerSkill(ctx)
}
