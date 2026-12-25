#!/usr/bin/env node
import { parseArgs } from 'node:util'
import { readFile, mkdir, writeFile, realpath, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve, basename, extname } from 'node:path'
import { pathToFileURL } from 'node:url'
import { CLIClient, loadConfig, login } from './api.js'
import { validateImageUploadSize } from '../client.js'
import { collectArtifacts, mediaUrl, downloadMedia } from './media.js'
import { Marked } from 'marked'
import { markedTerminal } from 'marked-terminal'
import ora from 'ora'
import terminalImage from 'term-img'

const HELP = `小加 CLI — 原有 Skill / OpenAPI 的轻量命令行封装

  xiaojia login                         登录小加
  xiaojia doctor                        检查连接和凭证，不调用模型
  xiaojia chat "营销需求" [--image-file PATH]                 调用服务端小加
  xiaojia chat "继续修改" --conversation ID
  xiaojia chat-result ID                 查询已有对话结果
  xiaojia image "图片描述"                生成图片并自动内嵌显示
  xiaojia upload-image FILE              上传本地原图到 COS
  xiaojia image-result JOB_ID            查询已有图片任务
  xiaojia preview HTTPS_URL              显示已有图片，不重新生成
  xiaojia models                         查询账号可用模型
  xiaojia projects | skills | credits    查询资料库、技能或积分
  xiaojia tasks list [--limit N] [--offset N]
  xiaojia tasks detail|pause|resume TASK_ID
  xiaojia tasks delete TASK_ID --confirm  用户明确确认后删除，不可恢复
  xiaojia ppt export ID [--job-id JOB]    导出 PPTX
  xiaojia video plan "视频需求" [--engine auto|code|model] [--video-model ID]  生成方案，暂不提交视频生成
  xiaojia video result ID [--action ACTION]                查询方案或视频结果
  xiaojia video approve ID --action ACTION --revision N --confirm
  xiaojia video reject ID --action ACTION

对话/视频规划：--billing-mode personal|team --team-id ID --image-file PATH（可重复）
      --reference-conversation-id ID --language zh-CN --text-model ID --image-model ID
选项：--json 结构化输出；--output FILE 保存结果；--download DIR 下载媒体
      --conversation ID 续聊；--project ID / --skill ID 可重复指定
      --model image-2|image-flash|doubao-5.0；--scale 3:4
      --price-token TOKEN 确认最新视频报价；--no-preview 关闭图片展示
生图及营销任务使用小加积分；视频批准必须显式确认。
在 iTerm2 中自动显示原图；没有本地 Agent、文件编辑或系统命令执行。
环境：XIAOJIA_BASE_URL / XIAOJIA_API_KEY；兼容既有 Skill 登录配置。
`

export const safe = value => String(value).replace(/\x1b(?:\][^\x07]*(?:\x07|\x1b\\)|\[[0-?]*[ -/]*[@-~])/g, '').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f]/g, '')

export function renderMarkdown(text, width = 80) {
  const renderer = new Marked(markedTerminal({ width: Math.max(20, width), reflowText: true, showSectionPrefix: false, unescape: false }))
  return renderer.parse(safe(text)).trimEnd()
}

export function inlineImagesSupported(env = process.env) {
  return ['iTerm.app', 'WezTerm', 'vscode', 'rio'].includes(env.TERM_PROGRAM) || Boolean(env.KONSOLE_VERSION)
}

async function previewArtifact(artifact, signal) {
  if (artifact.type !== 'image' || !process.stdout.isTTY || !inlineImagesSupported()) return false
  const directory = await mkdtemp(join(tmpdir(), 'xiaojia-preview-'))
  try {
    const file = join(directory, 'image')
    await downloadMedia(artifact.url, file, signal, { maxBytes: 20 * 1024 * 1024 })
    const output = terminalImage(await readFile(file), { width: Math.min(process.stdout.columns || 80, 64), height: 20, preserveAspectRatio: true, fallback: () => '' })
    if (output) process.stdout.write(output + '\n')
    return Boolean(output)
  } finally { await rm(directory, { recursive: true, force: true }) }
}

export async function main(argv = process.argv.slice(2)) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true, options: {
    help: { type: 'boolean', short: 'h' }, json: { type: 'boolean' }, 'no-preview': { type: 'boolean' },
    output: { type: 'string' }, download: { type: 'string' }, conversation: { type: 'string' },
    project: { type: 'string', multiple: true }, skill: { type: 'string', multiple: true },
    model: { type: 'string' }, scale: { type: 'string' }, action: { type: 'string' },
    limit: { type: 'string' }, offset: { type: 'string' },
    'job-id': { type: 'string' }, engine: { type: 'string' },
    'billing-mode': { type: 'string' }, 'team-id': { type: 'string' },
    'image-file': { type: 'string', multiple: true }, 'reference-conversation-id': { type: 'string', multiple: true },
    language: { type: 'string' }, 'text-model': { type: 'string' }, 'image-model': { type: 'string' },
    'video-model': { type: 'string' },
    revision: { type: 'string' }, confirm: { type: 'boolean' }, 'price-token': { type: 'string' },
  } })
  if (values.help || !positionals.length) {
    console.log(values.json ? JSON.stringify({ help: HELP }) : HELP); return
  }
  const command = positionals[0]
  if (values['job-id'] !== undefined && (command !== 'ppt' || positionals[1] !== 'export')) throw new Error('--job-id 仅用于 ppt export')
  if ((values.engine || values['video-model']) && (command !== 'video' || positionals[1] !== 'plan')) throw new Error('--engine 和 --video-model 仅用于视频规划')
  if (!['login', 'doctor', 'chat', 'chat-result', 'image', 'upload-image', 'image-result', 'preview', 'models', 'projects', 'skills', 'credits', 'tasks', 'ppt', 'video'].includes(command)) {
    throw new Error('未知命令；本地 Agent 已移除，请用 xiaojia chat "需求" 或 xiaojia --help')
  }
  const controller = new AbortController()
  const interrupt = () => controller.abort(new Error('已中断，不会自动重新提交任务'))
  process.on('SIGINT', interrupt)
  const spinner = ora({ stream: process.stderr, isEnabled: Boolean(process.stderr.isTTY && !values.json), isSilent: Boolean(values.json || !process.stderr.isTTY), discardStdin: false })
  const log = message => { spinner.stop(); console.error(safe(message)) }
  const emit = async result => {
    spinner.stop()
    const artifacts = collectArtifacts(result)
    const json = JSON.stringify({ ...result, artifacts }, null, 2)
    if (values.output) await writeFile(resolve(values.output), json + '\n', { flag: 'wx', mode: 0o600 })
    if (values.download) {
      const destination = resolve(values.download); await mkdir(destination, { recursive: true })
      for (const [index, artifact] of artifacts.entries()) {
        await downloadMedia(artifact.url, join(destination, `${index + 1}-${artifact.name || basename(new URL(artifact.url).pathname) || 'media'}`), controller.signal)
      }
    }
    if (values.json) console.log(json)
    else {
      for (const [index, artifact] of artifacts.entries()) {
        console.log(`\n${artifact.type === 'file' ? '文件 ' + safe(artifact.name) : artifact.type === 'image' ? '图片' : '视频'} ${index + 1}`)
        let previewed = false
        if (!values['no-preview']) {
          try { previewed = await previewArtifact(artifact, controller.signal) }
          catch { log('图片预览暂不可用，生成结果仍已保留。') }
        }
        if (!previewed) {
          if (artifact.type === 'image' && process.stdout.isTTY && !values['no-preview']) log('未能内嵌显示原图，可在 iTerm2 中使用自动预览。')
          console.log(artifact.url)
        }
      }
      console.log(renderMarkdown(humanResult(result, JSON.stringify(result, null, 2))))
      if (result.conversation_id) console.log(`会话：${safe(result.conversation_id)}`)
      if (result.job_id) console.log(`任务：${safe(result.job_id)}`)
    }
    if (result.status === 'error' || result.status === 'failed' || (typeof result.status === 'number' && result.status < 0) || result.generation_status === 'failed') process.exitCode = 1
    else if (['running', 'pending', 'timeout'].includes(result.status) || ['pending', 'queued', 'running', 'executing', 'timeout'].includes(result.generation_status)) process.exitCode = 2
  }
  try {
    if (command === 'preview') {
      const url = mediaUrl(positionals[1])
      if (!url) throw new Error('请提供 HTTPS 图片或视频地址')
      await emit({ status: 'ok', artifacts: collectArtifacts({ url }) }); return
    }
    const config = await loadConfig()
    if (command === 'login') { await login(config, { signal: controller.signal, log }); await emit({ status: 'ok', message: '登录成功' }); return }
    if (!config.apiKey) throw new Error('尚未登录，请运行 xiaojia login')
    const client = new CLIClient(config)
    if (command === 'doctor') {
      await client.checkReady({ signal: controller.signal })
      await emit({ status: 'ok', message: '连接正常，凭证有效；未调用模型。', base_url: config.baseUrl }); return
    }
    spinner.start(command === 'image' ? '正在生成图片…' : '请求小加…')
    const options = { signal: controller.signal }
    const upload = async file => {
      const types = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' }
      const contentType = types[extname(file).toLowerCase()]
      if (!contentType) throw new Error('仅支持 PNG、JPEG 或 WebP 文件。')
      const metadata = await stat(file)
      if (!metadata.isFile()) throw new Error('请提供本地图片文件。')
      validateImageUploadSize(metadata.size)
      return client.uploadImage({ filename: basename(file), contentType, bytes: await readFile(file), ...options })
    }
    const planOptions = async () => {
      const files = values['image-file'] || []
      if (files.length > 9) throw new Error('最多提供 9 张参考图')
      const referenceImageUploadIds = []
      for (const file of files) referenceImageUploadIds.push((await upload(file)).upload_id)
      return {
        referenceImageUploadIds, referenceConversationIds: values['reference-conversation-id'],
        billingMode: values['billing-mode'], teamId: values['team-id'], language: values.language,
        imageModel: values['image-model'], textModel: values['text-model'],
        onSubmitted: id => log(`已提交，会话 ${id}`),
      }
    }
    if (command === 'upload-image') {
      if (positionals.length !== 2) throw new Error('请提供一个本地图片路径')
      await emit(await upload(positionals[1]))
      return
    }
    if (command === 'models') { await emit(await client.listModels(options)); return }
    if (['projects', 'skills', 'credits'].includes(command)) { await emit(await client.call(command === 'credits' ? '/openapi/credits/balance' : `/openapi/${command}/list`, {}, options)); return }
    if (['chat-result', 'image-result'].includes(command)) {
      if (!positionals[1]) throw new Error('缺少任务或会话 ID')
      if (command === 'chat-result') await emit(await client.pollChat(positionals[1], options))
      else await emit(await client.call('/openapi/images/result', { job_id: positionals[1] }, options))
      return
    }
    if (command === 'chat') { await emit(await client.chat({ ...await planOptions(), message: positionals.slice(1).join(' '), conversationId: values.conversation, projectIds: values.project || [], skillIds: values.skill || [], ...options })); return }
    if (command === 'image') { await emit(await client.generateImage({ prompt: positionals.slice(1).join(' '), conversationId: values.conversation, model: values.model, picScale: values.scale, ...options })); return }
    if (command === 'tasks') {
      const [, operation, taskId] = positionals
      if (positionals.length > 3) throw new Error('一次只能操作一个任务')
      await emit(await client.scheduledTasks({ operation, taskId, confirmed: values.confirm,
        limit: values.limit === undefined ? undefined : Number(values.limit),
        offset: values.offset === undefined ? undefined : Number(values.offset), ...options }))
      return
    }
    if (command === 'ppt') {
      if (positionals[1] !== 'export' || positionals.length !== 3) throw new Error('请使用 xiaojia ppt export ID [--job-id JOB]')
      await emit(await client.exportPpt({ conversationId: positionals[2], jobId: values['job-id'], ...options }))
      return
    }
    if (command === 'video') {
      const [operation, id] = positionals.slice(1)
      if (operation === 'plan') {
        if (!positionals.slice(2).join(' ').trim()) throw new Error('缺少视频需求')
        const result = await client.chat({ ...await planOptions(), videoPlan: true, videoModel: values['video-model'], engine: values.engine, message: positionals.slice(2).join(' '), conversationId: values.conversation, signal: controller.signal })
        await emit(result); return
      }
      if (!id) throw new Error('缺少视频会话 ID')
      if (operation === 'result') { await emit(await client.videoResult({ conversationId: id, actionId: values.action, ...options })); return }
      if (!['approve', 'reject'].includes(operation) || !values.action) throw new Error('请提供 approve/reject 及 --action')
      if (operation === 'approve' && (!values.confirm || !Number.isInteger(Number(values.revision)) || Number(values.revision) < 1)) throw new Error('批准视频会产生费用，必须提供 --revision N --confirm')
      const pending = { op: `${operation}_pending_action`, action_id: values.action }
      if (operation === 'approve') {
        await emit(await client.approveVideo({ conversationId: id, actionId: values.action, revision: Number(values.revision), priceConfirmationToken: values['price-token'], ...options })); return
      }
      await emit(await client.request('/openapi/agent/chat_stream', { conversation_id: id, pending_action: pending, stream: false }, options)); return
    }
  } finally {
    spinner.stop(); process.removeListener('SIGINT', interrupt)
  }
}

const quoteArg = value => "'" + String(value).replaceAll("'", "'\\''") + "'"

function validModelQuote(value) {
  if (typeof value === 'string' && /^\d+(?:\.\d+)?$/.test(value.trim())) value = Number(value)
  return Number.isFinite(value) && value >= 0
}

export function humanResult(result, json) {
  if (result.pptx_url) return '演示文稿已导出。'
  const tasks = result.tasks || result.scheduled_tasks || (result.task ? [result.task] : [])
  const lines = tasks.map(task => [task.task_id, task.title, task.status,
    task.next_run_at && `下次执行（北京时间）${task.next_run_at}`].filter(Boolean).join(' · '))
  if (result.has_more) lines.push('还有任务，请用 --offset 继续查询。')
  if (['insufficient_credits', 'member_monthly_credit_limit_exceeded'].includes(result.code)) {
    lines.push(result.code, result.message)
    if (result.credits_required != null) lines.push(`需要 ${result.credits_required} 积分`)
    if (result.credits_current != null) lines.push(`当前 ${result.credits_current} 积分`)
    if (result.code === 'member_monthly_credit_limit_exceeded') lines.push('请联系团队管理员。')
    if (result.can_top_up === true) {
      lines.push(result.jump_info?.modal_title, result.jump_info?.modal_content)
      for (const item of result.jump_info?.action_list || []) lines.push([item.text, item.type, item.jump_paths, item.jump_paths_ios].filter(Boolean).join(' '))
    }
    return [...lines, result.web_url].filter(Boolean).join('\n')
  }
  if (result.tasks || result.task) return lines.join('\n') || '暂无任务。'
  if (result.files?.length) lines.push('附件链接有效期有限，请及时下载，过期可重新查询。')
  const detail = resultDetail(result, lines.length ? '' : json)
  if (lines.length && result.web_url && !detail.includes(result.web_url)) lines.push(result.web_url)
  return [...lines, detail].filter(Boolean).join('\n')
}

function resultDetail(result, json) {
  const type = result.content_type || result.branch
  if (['ppt', 'html'].includes(type) && result.status && !['ok', 'completed'].includes(result.status)) {
    return [result.status, result.message, result.web_url].filter(Boolean).join('\n')
  }
  if (type === 'html' && result.web_url) return result.web_url
  if (type === 'ppt') {
    const lines = []
    for (const deck of result.result?.components || []) {
      if (deck.type !== 'ppt') continue
      lines.push(`${deck.slide_count} 页（${deck.job_id}）`)
      for (const slide of deck.slides || []) lines.push(`${slide.index}. ${slide.title || ''}`)
      if (result.result?.export_available && result.conversation_id && deck.job_id) {
        lines.push(`需要文件时用 xiaojia ppt export ${quoteArg(result.conversation_id)} --job-id ${quoteArg(deck.job_id)}`)
      }
    }
    return [...lines, result.web_url].filter(Boolean).join('\n') || json
  }
  const video = result.video || result
  const url = video.web_url || result.web_url
  const state = (video.engine || video.action || video.video_urls || result.video) && video.generation_status
  const conversationId = video.conversation_id || result.conversation_id
  const actionId = video.action_id || video.action?.action_id || video.input_required?.action_id
  const query = `xiaojia video result ${JSON.stringify(conversationId)}` + (actionId ? ` --action ${JSON.stringify(actionId)}` : '')
  const display = (...lines) => [...lines, url].filter(Boolean).join('\n')
  if (video.submission_status === 'unknown' || video.status === 'unknown') {
    if (!actionId && video.message) return display(video.message)
    return display('提交结果未知，不要重发。至少 60 秒后查询', conversationId && query)
  }
  if (state === 'failed') {
    const refunded = video.billing?.refunded_credits
    return display(video.error?.message || '制作失败', refunded != null && `已退回 ${refunded} 积分`, '不要自动重做。')
  }
  if (state === 'paused') {
    const question = video.waiting_for_input
    const questions = Array.isArray(question?.questions) ? question.questions.filter(q => typeof q === 'string') : []
    const message = typeof question === 'string' ? question : question?.message
    return display('制作暂停，请前往网页处理。', ...questions, typeof message === 'string' && message)
  }
  if (['rejected', 'expired', 'superseded', 'cancelled'].includes(state)) return display(`方案已结束（${state}）`)
  if (state === 'completed') {
    const hasFiles = collectArtifacts(video).some(item => item.type === 'file')
    return display(video.video_urls?.length ? '视频生成完成。' : '暂无视频链接，请到网页查看。',
      hasFiles && '附带文件链接 5 分钟后过期，请及时下载。')
  }
  if (state === 'queued') {
    const code = video.engine === 'code' || video.action?.params?.creation_mode === 'code'
    return display(code ? '视频排队中，排队期间同样占用预占积分。' : '视频排队中。', '至少 60 秒后再查询，可继续对话。', query)
  }
  if (['running', 'executing'].includes(state) || video.status === 'accepted' && video.engine === 'code') {
    return display(video.message || '视频正在制作。', '至少 60 秒后再查询，可继续对话。', query)
  }
  const confirmation = result.input_required || video.action
  if (confirmation && (confirmation.action_id || confirmation.action?.action_id || confirmation.type === 'video_confirmation')) {
    const action = { ...(confirmation.action || {}), ...confirmation }
    const conversation = conversationId
    const code = action.params?.creation_mode === 'code'
    const quote = code ? undefined : action.quote_credits ?? action.display_estimated_credits
    const range = code && action.estimated_credit_range
    const valid = value => Number.isFinite(value) && value >= 0
    const quoted = code
      ? [range?.min, range?.max, action.reserve_credits, action.max_credits].every(valid)
        && range.min <= range.max && typeof action.billing_notice === 'string' && action.billing_notice.trim()
      : validModelQuote(quote)
    if (!quoted) return url || '请到小加网页查看方案，暂不可批准。'
    if (result.model_mismatch) return display(result.message)
    const payer = result.billing_mode === 'team' ? '付款方为团队' : result.billing_mode === 'personal' ? '付款方为个人' : '请核对付款方，团队空间默认扣团队积分。'
    const lines = [code ? '代码视频' : '视频模型', payer, action.summary || '视频方案']
    if (action.params?.model) lines.push(`确认卡模型：${action.params.model}`)
    if (action.msg) lines.push(action.msg)
    if (code) {
      if (action.params.brief) lines.push(action.params.brief)
      lines.push(`预估 ${range.min}～${range.max} 积分，上限 ${action.max_credits} 积分`,
        `批准即预占 ${action.reserve_credits} 积分，排队期间同样占用，排队超时、失败或取消后释放退回。`, action.billing_notice)
      if (typeof action.balance_notice === 'string' && action.balance_notice.trim()) lines.push(action.balance_notice)
      else if (action.credit_balance_low === true) lines.push('余额偏低，请核对可用积分。')
    } else {
      if (action.old_quote_credits !== undefined) lines.push(`原报价：${action.old_quote_credits} 积分`)
      lines.push(`当前报价：${quote} 积分`)
    }
    if (action.revision !== undefined) lines.push(`方案版本：${action.revision}`)
    if (!code && action.params?.script) lines.push('', action.params.script)
    if (conversation && action.action_id && Number.isInteger(action.revision) && action.revision > 0 && !video.job_id
        && ['pending', undefined].includes(video.generation_status) && !['accepted', 'error', 'failed'].includes(video.status)
        && ['pending', undefined].includes(action.status)) {
      let command = `xiaojia video approve ${quoteArg(conversation)} --action ${quoteArg(action.action_id)} --revision ${action.revision} --confirm`
      if (!code && action.price_confirmation_token) command += ` --price-token ${quoteArg(action.price_confirmation_token)}`
      lines.push('', '请核对最新方案和费用，确认后执行：', command)
    }
    if (conversation) lines.push(`查询：${query}`)
    return lines.join('\n')
  }
  if (result.message?.includes('仍在生成')) return result.message
  if (['accepted', 'pending'].includes(result.status) && result.conversation_id) {
    return `${result.message || '任务正在处理，请查询结果。'}\n查询：xiaojia video result ${JSON.stringify(result.conversation_id)}`
  }
  if (result.status === 'ok' && result.artifacts?.length) return ''
  if (typeof result.text === 'string' && result.text) return result.text
  if (typeof result.content === 'string' && result.content) return result.content
  if (typeof result.message === 'string') return result.message
  if (result.generation_status === 'completed' && collectArtifacts(result).length && !result.video) return '生成完成。'
  return json
}

if (process.argv[1] && import.meta.url === pathToFileURL(await realpath(process.argv[1])).href) {
  main().catch(error => {
    if (process.argv.includes('--json')) console.log(JSON.stringify({ status: 'error', message: safe(error.message) }))
    else console.error(safe(error.message))
    process.exitCode = 1
  })
}
