import { randomUUID } from 'node:crypto'

export const CLIENT_SOURCE = 'deepseek-harness'
export const CLIENT_VERSION = '0.3.1'
export const DEFAULT_BASE_URL = 'https://justailab.com'

export function validateImageUploadSize(size) {
  if (size <= 0 || size > 10 * 1024 * 1024) {
    throw new Error('invalid_image_size: 请选择 1 字节至 10 MiB 的图片，尚未发起上传。')
  }
}

const IMAGE_MODEL_KEYS = {
  'image-flash': 'google/gemini-3.1-flash-image-preview',
  'image-2': 'apimart-gpt-image-2',
  'doubao-5.0': 'doubao-seedream-5-0-260128',
}

function positiveInteger(value, fallback, fieldName) {
  const resolved = value === undefined ? fallback : Number(value)
  if (!Number.isInteger(resolved) || resolved <= 0) {
    throw new Error(`${fieldName} must be a positive integer.`)
  }
  return resolved
}

function abortError(message) {
  const error = new Error(message)
  error.name = 'AbortError'
  return error
}

function wait(milliseconds, signal) {
  if (signal?.aborted) return Promise.reject(abortError('Xiaojia request was cancelled.'))
  return new Promise((resolve, reject) => {
    const finish = () => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    const timer = setTimeout(finish, milliseconds)
    const onAbort = () => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      reject(abortError('Xiaojia request was cancelled.'))
    }
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

function redact(text, secret) {
  const value = String(text || '')
  return secret ? value.split(secret).join('[REDACTED]') : value
}

function responseMessage(payload, fallback) {
  if (!payload || typeof payload !== 'object') return fallback
  return String(payload.message || payload.msg || payload.code || fallback)
}

// 服务端每个事件携带一行 JSON。meta 到达时立即交给宿主，读到 done 才视为结束。
async function readChatStream(response, onMeta) {
  let buffer = '', event = '', text = ''
  const result = { status: 'completed' }
  for await (const chunk of response.body.pipeThrough(new TextDecoderStream())) {
    buffer += chunk
    const lines = buffer.split(/\r?\n/)
    buffer = lines.pop()
    for (const line of lines) {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      if (!line.startsWith('data:')) continue
      const data = JSON.parse(line.slice(5))
      if (event === 'result' || event === 'input_required') {
        for (const key of ['files', 'scheduled_tasks']) {
          const entries = data[key] ?? data.data?.[key]
          if (Array.isArray(entries)) result[key] = entries
        }
      }
      if (event === 'meta') {
        Object.assign(result, data)
        onMeta(data.conversation_id)
      } else if (event === 'message') text += data.content || ''
      else if (event === 'result') Object.assign(result, { content_type: data.content_type, result: data.data })
      else if (event === 'input_required') Object.assign(result, { status: 'input_required', input_required: data })
      else if (event === 'error') Object.assign(result, data, { status: 'error' })
      else if (event === 'done') {
        if (data.finish_reason === 'error') result.status = 'error'
        if (text) result.text = text
        return result
      }
    }
  }
  throw new TypeError('响应中断，禁止重新提交。')
}

function unknownSubmission(error) {
  return ['AbortError', 'TimeoutError', 'TypeError', 'SyntaxError'].includes(error.name)
    || [502, 503, 504].includes(error.httpStatus)
    || (error.invalidJson && error.httpStatus >= 200 && error.httpStatus < 300)
}

function checkVideoModel(result, expected) {
  const card = result.input_required || result.action
  if (!card || !expected || expected === 'auto' || result.status !== 'input_required') return result
  const actual = (card.action || card).params?.model
  if (actual === expected) return result
  return { ...result, model_mismatch: true,
    message: `指定模型为 ${expected}，确认卡模型为 ${actual || '未提供'}，无法核对一致，不得批准。请核对模型目录与方案。` }
}

export class XiaojiaClient {
  constructor({
    apiKey = '',
    baseUrl = DEFAULT_BASE_URL,
    requestTimeoutMs = 20_000,
    taskTimeoutMs = 300_000,
    pollIntervalMs = 2_000,
    fetchImpl = globalThis.fetch,
    source = CLIENT_SOURCE,
  } = {}) {
    if (typeof fetchImpl !== 'function') throw new Error('A fetch implementation is required.')
    this.apiKey = String(apiKey || '').trim()
    this.baseUrl = String(baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '')
    this.requestTimeoutMs = positiveInteger(requestTimeoutMs, 20_000, 'requestTimeoutMs')
    this.taskTimeoutMs = positiveInteger(taskTimeoutMs, 300_000, 'taskTimeoutMs')
    this.pollIntervalMs = positiveInteger(pollIntervalMs, 2_000, 'pollIntervalMs')
    this.fetchImpl = fetchImpl
    this.source = source
  }

  async request(path, payload = {}, { signal, timeoutMs, method = 'POST', onMeta } = {}) {
    if (!this.apiKey) {
      throw new Error('JUSTAI_OPENAPI_API_KEY is not configured. Set an API key or complete Xiaojia Skill login first.')
    }

    const controller = new AbortController()
    const requestTimeout = positiveInteger(timeoutMs, this.requestTimeoutMs, 'timeoutMs')
    const timer = setTimeout(() => controller.abort('timeout'), requestTimeout)
    timer.unref?.()
    const onAbort = () => controller.abort(signal?.reason || 'cancelled')
    signal?.addEventListener('abort', onAbort, { once: true })
    if (signal?.aborted) onAbort()

    try {
      const response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        redirect: 'error',
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
          'X-Xiaojia-Source': this.source,
          'X-Xiaojia-Version': CLIENT_VERSION,
        },
        body: method === 'GET' ? undefined : JSON.stringify(payload),
        signal: controller.signal,
      })
      if (response.status === 429) {
        const retry = response.headers.get('retry-after') || ''
        const seconds = /^\d+$/.test(retry) ? Number(retry) : Math.ceil((Date.parse(retry) - Date.now()) / 1000)
        const hint = Number.isSafeInteger(seconds) && seconds >= 0 ? `请等待 ${seconds} 秒后再试` : '请稍后再试'
        await response.body?.cancel()
        throw Object.assign(new Error(`HTTP 429 请求过于频繁，${hint}，不会自动重试。`), {
          httpStatus: 429, code: 'rate_limited',
        })
      }
      if (onMeta && response.ok && response.headers.get('content-type')?.includes('text/event-stream')) {
        return await readChatStream(response, onMeta)
      }
      const text = await response.text()
      let result
      try {
        result = text ? JSON.parse(text) : {}
      } catch {
        throw Object.assign(new Error(`Xiaojia returned invalid JSON (HTTP ${response.status}).`), { httpStatus: response.status, invalidJson: true })
      }
      if (!response.ok) {
        const message = redact(responseMessage(result, `HTTP ${response.status}`), this.apiKey)
        const error = new Error(`Xiaojia OpenAPI request failed: ${message}`)
        if (/^[a-z][a-z0-9_]{0,63}$/.test(result?.code || '')) error.code = result.code
        error.httpStatus = response.status
        throw error
      }
      if (!result || typeof result !== 'object' || Array.isArray(result)) {
        throw new Error('Xiaojia returned a non-object JSON response.')
      }
      return result
    } catch (error) {
      if (controller.signal.aborted) {
        if (signal?.aborted) throw abortError('Xiaojia request was cancelled.')
        throw abortError(`Xiaojia request timed out after ${requestTimeout}ms.`)
      }
      throw error
    } finally {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
    }
  }

  async uploadImage({ filename, contentType, bytes, signal }) {
    validateImageUploadSize(bytes.length)
    let ticket
    try {
      ticket = await this.request('/openapi/images/upload_url', {
        filename,
        content_type: contentType,
        size_bytes: bytes.length,
      }, { signal })
    } catch (error) {
      throw new Error(`${error.code || 'upload_ticket_failed'}: ${error.message} 图片尚未发送。`)
    }
    if (ticket.status !== 'ok' || !ticket.upload_id || ticket.method !== 'PUT'
        || typeof ticket.upload_url !== 'string' || !ticket.upload_url.startsWith('https://') || !ticket.headers) {
      throw new Error('invalid_upload_ticket: 小加未返回有效的 COS 上传凭证，图片尚未发送。请检查服务版本。')
    }

    const { upload_id: uploadId, headers } = ticket
    const confirmHint = `使用同一个 upload_id ${uploadId} 调用 /openapi/images/upload_complete 核对结果。`
    // 保留 CLI 原有的长超时，另给慢速上行预留按 256 KiB/s 估算的传输时间。
    const timeout = AbortSignal.timeout(150_000 + Math.ceil(bytes.length * 1000 / (256 * 1024)))
    let response
    try {
      response = await this.fetchImpl(ticket.upload_url, {
        method: 'PUT',
        headers: { 'Content-Type': headers['Content-Type'], 'x-cos-acl': headers['x-cos-acl'] },
        body: bytes,
        credentials: 'omit',
        redirect: 'error',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      })
    } catch {
      throw new Error(`upload_put_unknown: 未取得 COS 上传结果。${confirmHint}`)
    }
    await response.body?.cancel()
    if (!response.ok) {
      throw new Error(`upload_put_rejected: COS 拒绝上传（HTTP ${response.status}），未确认成品。请检查图片或重新申请上传地址。`)
    }

    let confirmed
    try {
      confirmed = await this.request('/openapi/images/upload_complete', { upload_id: uploadId }, { signal })
    } catch (error) {
      if ([401, 403, 404, 410, 422].includes(error.httpStatus)) {
        const action = error.httpStatus === 422 ? '请检查文件或更换参考图。'
          : error.httpStatus === 410 ? '上传已过期，请重新申请上传地址。'
            : '请检查 API Key 及上传归属。'
        throw new Error(`${error.code || 'upload_confirm_rejected'}: ${error.message} ${action}`)
      }
      const reason = error.code ? error.message : '成品确认结果未知。'
      throw new Error(`${error.code || 'upload_confirm_unknown'}: 原图已发送。${reason} ${confirmHint}`)
    }
    if (confirmed.status !== 'ok' || !confirmed.url) {
      throw new Error(`upload_confirm_unknown: 小加未返回成品地址。${confirmHint}`)
    }
    return {
      ...confirmed,
      upload_id: uploadId,
      cos_key: new URL(confirmed.url).pathname,
      content_type: contentType,
      size: bytes.length,
    }
  }

  async chat({
    message = '',
    conversationId = '',
    projectIds = [],
    skillIds = [],
    formId = '',
    formData,
    waitForCompletion = true,
    billingMode, teamId, referenceImageUploadIds = [], referenceConversationIds = [],
    language, imageModel, textModel, onSubmitted,
    videoPlan = false,
    videoModel,
    engine = videoModel?.trim() ? 'model' : 'auto',
    timeoutMs = this.taskTimeoutMs,
    signal,
  } = {}) {
    if (!String(message).trim() && !String(formId).trim()) {
      throw new Error('message or form_id is required.')
    }
    if (formData !== undefined && (formData === null || typeof formData !== 'object' || Array.isArray(formData))) {
      throw new Error('form_data must be an object.')
    }
    const payload = {}
    if (billingMode && !['team', 'personal'].includes(billingMode)) throw new Error('计费方式无效')
    if (teamId != null && (!/^[1-9][0-9]*$/.test(teamId) || billingMode === 'personal')) throw new Error('团队 ID 无效或与个人计费冲突')
    if (referenceImageUploadIds.length > 9) throw new Error('最多提供 9 张参考图')
    if (billingMode) payload.billing_mode = billingMode
    if (teamId) payload.team_id = teamId
    if (referenceImageUploadIds.length) payload.reference_image_upload_ids = referenceImageUploadIds
    if (referenceConversationIds.length) payload.reference_conversation_id = referenceConversationIds
    if (language) payload.language = language
    if (imageModel) payload.image_model = imageModel
    if (textModel) payload.text_model = textModel
    if (videoPlan) {
      if (!['auto', 'code', 'model'].includes(engine)) throw new Error('视频引擎仅支持 auto、code 或 model')
      if (engine !== 'model' && videoModel?.trim()) throw new Error('指定 video_model 时仅支持 model 引擎')
      payload.video_plan = true
      if (engine !== 'model') payload.allow_code_video = true
      const prefix = engine === 'code' ? '用代码制作：' : ''
      const detail = engine === 'model' ? '分镜' : '制作要求'
      message = `${prefix}请生成视频方案，展示${detail}和预计积分，等待确认后再生成视频。需求：${message}`
      if (videoModel?.trim()) payload.video_model = videoModel.trim()
    }
    if (String(message).trim()) payload.message = String(message)
    if (String(conversationId).trim()) payload.conversation_id = String(conversationId).trim()
    if (projectIds.length) payload.project_id = projectIds.filter(Boolean)
    if (skillIds.length) payload.skill_id = skillIds.filter(Boolean)
    if (String(formId).trim()) payload.form_id = String(formId).trim()
    if (formData !== undefined) payload.form_data = formData

    if (payload.video_model || payload.image_model || payload.text_model || payload.language) {
      let id = conversationId
      let receivedMeta = false
      try {
        const response = await this.request('/openapi/agent/chat_stream', { ...payload, stream: true }, {
          signal, timeoutMs,
          onMeta(value) { id = value; receivedMeta = true; onSubmitted?.(value) },
        })
        const result = await this.chatResponse(response, response.conversation_id || id, { signal })
        return checkVideoModel(result, payload.video_model)
      } catch (error) {
        if (!unknownSubmission(error)) throw error
        return this.unknownChat(id, receivedMeta)
      }
    }
    let submitted
    try {
      submitted = await this.request('/openapi/agent/chat_submit', payload, { signal })
    } catch (error) {
      if (!unknownSubmission(error)) throw error
      return this.unknownChat(conversationId)
    }
    if (!submitted.status) return this.unknownChat(submitted.conversation_id || conversationId)
    const id = String(submitted.conversation_id || conversationId || '').trim()
    if (!id || !['accepted', 'running', 'pending'].includes(submitted.status)) {
      return this.chatResponse(submitted, id, { signal, videoPlan })
    }
    onSubmitted?.(id)
    if (!waitForCompletion) return this.withConversationUrl(submitted, id)
    const result = await this.pollChat(id, { timeoutMs, signal, videoPlan })
    if (submitted.billing_mode) result.billing_mode = submitted.billing_mode
    if (submitted.team_id) result.team_id = submitted.team_id
    return result
  }

  async chatResponse(result, id, { signal } = {}) {
    if (result.input_required?.type === 'video_confirmation') {
      result = { ...result, result: null }
    } else if (result.content_type === 'agent_pending_action' && !result.input_required && !['error', 'failed'].includes(result.status)) {
      const delivery = {}
      for (const key of ['files', 'scheduled_tasks']) if (Array.isArray(result[key])) delivery[key] = result[key]
      const web = { ...delivery, status: 'input_required', message: '请前往网页处理确认单。' }
      if (!id || (result.branch && result.branch !== 'video')) return this.withConversationUrl(web, id)
      try {
        result = { ...delivery, ...await this.videoResult({ conversationId: id, signal }) }
      } catch (error) {
        if (error.httpStatus === 404) return this.withConversationUrl(web, id)
        if (!signal?.aborted && (error.name === 'AbortError' || error instanceof TypeError)) return this.pendingChat(id)
        throw error
      }
      if (result.status === 'ok' && result.action && !result.job_id &&
          [result.generation_status, result.action.status].every(state => state == null || state === 'pending')) {
        result = { ...result, status: 'input_required', message: '请展示当前版本及报价，用户明确同意后才可批准。' }
      }
    }
    if (result.code === 'invalid_api_key') result.message = (result.message || '') + ' 请重新登录。'
    return this.withConversationUrl(result, id)
  }

  withConversationUrl(result, conversationId) {
    if (!conversationId) return result
    return {
      ...result,
      conversation_id: conversationId,
      web_url: result.web_url || `${this.baseUrl}/pages/agent/preview?conversation_id=${encodeURIComponent(conversationId)}`,
    }
  }

  async pollChat(conversationId, { timeoutMs = this.taskTimeoutMs, signal, videoPlan } = {}) {
    const deadline = Date.now() + positiveInteger(timeoutMs, this.taskTimeoutMs, 'timeoutMs')
    let result = {}
    while (Date.now() < deadline) {
      try {
        result = await this.request(
          '/openapi/agent/chat_result',
          { conversation_id: conversationId },
          { signal, timeoutMs: Math.min(this.requestTimeoutMs, Math.max(deadline - Date.now(), 1)) },
        )
        if (['completed', 'failed', 'error', 'input_required'].includes(result.status) || result.content_type === 'agent_pending_action') {
          return await this.chatResponse(result, conversationId, { signal, videoPlan })
        }
      } catch (error) {
        if (signal?.aborted || (error.name !== 'AbortError' && !(error instanceof TypeError))) throw error
        result = { status: 'running' }
        break
      }
      const remaining = deadline - Date.now()
      if (remaining > 0) await wait(Math.min(this.pollIntervalMs, remaining), signal)
    }
    return this.pendingChat(conversationId)
  }

  unknownChat(id, receivedMeta = false) {
    const result = receivedMeta ? { status: 'running' } : { status: 'pending', submission_status: 'unknown' }
    const hint = id ? `请按原会话 ID 查询 ${this.chatQuery(id)}，核对本轮记录。`
      : '未收到会话 ID，无法直接查询。请到小加网页版的历史会话按提交时间和内容核实。'
    const message = receivedMeta ? '已收到会话 ID，最终结果未知，不要重发。' : '提交结果未知，可能已创建任务并扣费，不要重发。'
    return this.withConversationUrl({ ...result, message: message + hint }, id)
  }

  chatQuery(id) {
    return this.source === CLIENT_SOURCE ? `xiaojia_chat_result(conversation_id="${id}")` : `xiaojia chat-result ${id}`
  }

  pendingChat(id) {
    return this.withConversationUrl({ status: 'running', message: `仍在生成，会话 ${id}。请查询 ${this.chatQuery(id)}` }, id)
  }

  async listModels({ signal } = {}) {
    return this.request('/openapi/models', {}, { signal, method: 'GET' })
  }

  async scheduledTasks({ operation, taskId, limit, offset, confirmed, signal } = {}) {
    const payload = {}
    if (operation === 'list') {
      if (taskId != null) throw new Error('列表不接受任务 ID')
      if (limit !== undefined) {
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) throw new Error('每页 1 至 100 条')
        payload.limit = limit
      }
      if (offset !== undefined) {
        if (!Number.isInteger(offset) || offset < 0 || offset >= 2 ** 31) throw new Error('offset 超出范围')
        payload.offset = offset
      }
    } else {
      if (!['detail', 'pause', 'resume', 'delete'].includes(operation)) throw new Error('无效的定时任务操作')
      if (!taskId?.trim() || taskId.trim().length > 64 || limit != null || offset != null) throw new Error('请仅提供有效任务 ID')
      if (operation === 'delete' && confirmed !== true) throw new Error('删除不可恢复，须用户明确确认')
      payload.task_id = taskId.trim()
    }
    return this.request(`/openapi/scheduled_tasks/${operation}`, payload, { signal })
  }

  async exportPpt({ conversationId, jobId, signal } = {}) {
    if (!conversationId?.trim()) throw new Error('需要会话 ID')
    const payload = { conversation_id: conversationId.trim() }
    if (jobId != null && !jobId.trim()) throw new Error('任务 ID 不能为空')
    if (jobId) payload.job_id = jobId.trim()
    return this.request('/openapi/ppt/export', payload, { signal, timeoutMs: Math.max(this.requestTimeoutMs, 150_000) })
  }

  async videoResult({ conversationId, actionId, signal } = {}) {
    if (!conversationId?.trim()) throw new Error('需要会话 ID')
    const payload = { conversation_id: conversationId }
    if (actionId) payload.action_id = actionId
    const result = await this.request('/openapi/videos/result', payload, { signal })
    return this.withConversationUrl(result, conversationId)
  }

  async approveVideo({ conversationId, actionId, revision, priceConfirmationToken, signal } = {}) {
    if (!String(conversationId || '').trim() || !String(actionId || '').trim() || !Number.isInteger(revision) || revision < 1) throw new Error('Video approval requires a conversation, action and current revision.')
    const pending_action = { op: 'approve_pending_action', action_id: actionId, revision }
    if (priceConfirmationToken) pending_action.price_confirmation_token = priceConfirmationToken
    try {
      const result = await this.request('/openapi/agent/chat_stream', { conversation_id: conversationId, pending_action, stream: false }, { signal, timeoutMs: 150_000 })
      if (!result.status) throw new TypeError('批准响应缺少状态')
      return this.withConversationUrl(result, conversationId)
    } catch (error) {
      const gateway = [502, 503, 504].includes(error.httpStatus)
      const truncated = error.invalidJson && error.httpStatus >= 200 && error.httpStatus < 300
      if (!gateway && !truncated && error.name !== 'AbortError' && !(error instanceof TypeError)) throw error
      return this.withConversationUrl({
        status: 'pending', submission_status: 'unknown', conversation_id: conversationId, action_id: actionId,
        message: '批准响应超时或连接中断，提交结果尚未确认；请查询视频结果，不要重复批准。',
      }, conversationId)
    }
  }

  async generateImage({
    prompt,
    model = 'image-2',
    reqKey = '',
    picScale = '3:4',
    templateId = 1,
    conversationId = '',
    negativePrompt = '',
    imageUrls = [],
    rawPrompt = false,
    idempotencyKey = '',
    waitForCompletion = true,
    timeoutMs = this.taskTimeoutMs,
    signal,
  } = {}) {
    if (!String(prompt || '').trim()) throw new Error('prompt is required.')
    if (!Object.hasOwn(IMAGE_MODEL_KEYS, model)) throw new Error(`Unsupported image model: ${model}`)
    if (imageUrls.length > 14) throw new Error('At most 14 reference images are supported.')
    const totalTimeout = positiveInteger(timeoutMs, this.taskTimeoutMs, 'timeoutMs')
    const payload = {
      prompt: String(prompt),
      model,
      req_key: String(reqKey || IMAGE_MODEL_KEYS[model]),
      pic_scale: String(picScale || '3:4'),
      template_id: Number(templateId || 1),
      max_wait_time: Math.ceil(totalTimeout / 1000),
      poll_interval: Math.max(1, Math.ceil(this.pollIntervalMs / 1000)),
      wait_for_completion: false,
      prompt_mode: rawPrompt ? 'raw' : 'enhanced',
      idempotency_key: String(idempotencyKey || randomUUID().replaceAll('-', '')),
    }
    if (String(conversationId).trim()) payload.conversation_id = String(conversationId).trim()
    if (String(negativePrompt).trim()) payload.negative_prompt = String(negativePrompt)
    if (imageUrls.length) payload.image_urls = imageUrls.filter(Boolean)

    const submitted = await this.request('/openapi/images/generate', payload, { signal })
    if (!waitForCompletion || submitted.status !== 'ok') return submitted
    const jobId = String(submitted.job_id || '').trim()
    const generationStatus = String(submitted.generation_status || '').toLowerCase()
    if (!jobId || ['completed', 'failed'].includes(generationStatus)) return submitted
    return this.pollImage(jobId, { timeoutMs: totalTimeout, signal })
  }

  async pollImage(jobId, { timeoutMs = this.taskTimeoutMs, signal } = {}) {
    const deadline = Date.now() + positiveInteger(timeoutMs, this.taskTimeoutMs, 'timeoutMs')
    let result = {}
    while (Date.now() < deadline) {
      result = await this.request(
        '/openapi/images/result',
        { job_id: jobId },
        { signal, timeoutMs: Math.min(this.requestTimeoutMs, Math.max(deadline - Date.now(), 1)) },
      )
      const status = String(result.generation_status || '').toLowerCase()
      if (result.status !== 'ok' || ['completed', 'failed'].includes(status)) return result
      const remaining = deadline - Date.now()
      if (remaining > 0) await wait(Math.min(this.pollIntervalMs, remaining), signal)
    }
    return {
      ...result,
      status: result.status || 'ok',
      generation_status: result.generation_status || 'timeout',
      message: result.message || 'Xiaojia image polling timed out.',
    }
  }
}
