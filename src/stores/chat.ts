import { defineStore } from 'pinia'
import { fetchEventSource } from '@microsoft/fetch-event-source'
import {
  sessionStart,
  getSessionlist,
  deleteSession,
  getSessionTree,
  getEmotion,
} from '@/api/frontend'
import type { ApiRecord, ChatMessage, ChatSession, EmotionAnalysis } from '@/types'

const STORAGE_KEY = 'healthai_chat_state'
const STREAM_URL = '/api/psychological-chat/stream'

type PersistedState = {
  sessions: ChatSession[]
  currentSessionId: string | number | null
  messages: ChatMessage[]
}

/** 非响应式的流式控制变量，避免 AbortController 被 Pinia 代理 */
let activeController: AbortController | null = null
let receivedIds: Set<string> = new Set()
let retryCount = 0

function makeId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 9)}`
}

export const useChatStore = defineStore('chat', {
  state: () => ({
    sessions: [] as ChatSession[],
    currentSessionId: null as string | number | null,
    messages: [] as ChatMessage[],
    isStreaming: false,
    /** 从发起流式请求到首个有效 content 分片渲染的时间（ms） */
    firstTokenMs: null as number | null,
    emotion: null as EmotionAnalysis | null,
    error: '' as string,
  }),

  getters: {
    currentSession(state): ChatSession | null {
      const found = state.sessions.find(
        (item) => String(item.id ?? item.sessionId) === String(state.currentSessionId),
      )
      if (found) return found
      if (state.currentSessionId && String(state.currentSessionId).startsWith('temp_')) {
        return {
          sessionId: state.currentSessionId,
          status: 'TEMP',
          sessionTitle: '新对话',
        } as ChatSession
      }
      return null
    },
  },

  actions: {
    /** 会话与最近消息本地持久化，刷新后不丢失上下文 */
    hydrate() {
      try {
        const raw = localStorage.getItem(STORAGE_KEY)
        if (!raw) return
        const saved: PersistedState = JSON.parse(raw)
        this.sessions = Array.isArray(saved.sessions) ? saved.sessions : []
        this.currentSessionId = saved.currentSessionId ?? null
        this.messages = Array.isArray(saved.messages) ? saved.messages : []
      } catch {
        localStorage.removeItem(STORAGE_KEY)
      }
    },

    persist() {
      const payload: PersistedState = {
        sessions: this.sessions.slice(0, 50),
        currentSessionId: this.currentSessionId,
        messages: this.messages.slice(-100),
      }
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload))
      } catch {
        // 超出存储配额时静默降级，不影响对话
      }
    },

    createLocalSession() {
      if (this.isStreaming) this.abort()
      this.currentSessionId = `temp_${Date.now()}`
      this.messages = []
      this.firstTokenMs = null
      this.error = ''
      this.persist()
    },

    async loadSessions() {
      const res = await getSessionlist({ pageNum: 1, pageSize: 10 })
      this.sessions = res?.records || []
      this.persist()
    },

    async selectSession(session: ChatSession) {
      if (this.isStreaming) this.abort()
      const id = session.id ?? session.sessionId
      if (id === undefined || id === null) return
      this.currentSessionId = id
      const res = await getSessionTree(id)
      this.messages = Array.isArray(res) ? res : []
      this.firstTokenMs = null
      this.persist()
      await this.loadEmotion(id)
    },

    async removeSession(id: string | number) {
      await deleteSession(id)
      this.sessions = this.sessions.filter(
        (item) => String(item.id ?? item.sessionId) !== String(id),
      )
      if (String(this.currentSessionId) === String(id)) this.createLocalSession()
      this.persist()
    },

    appendUserMessage(content: string) {
      this.messages.push({
        id: makeId('u'),
        senderType: 1,
        content,
        createAt: new Date().toISOString(),
      } as ChatMessage)
      this.persist()
    },

    async sendMessage(content: string) {
      const text = content.trim()
      if (!text || this.isStreaming) return
      const session = this.currentSession
      if (!session || session.status === 'TEMP') {
        await this.startNewSession(text)
        return
      }
      this.appendUserMessage(text)
      await this.stream(session.sessionId ?? session.id, text)
    },

    /** 首条消息：先创建服务端会话，再开始流式回复 */
    async startNewSession(content: string) {
      const params: ApiRecord = {
        initialMessage: content,
        sessionTitle: `宁渡AI助手-${new Date().toLocaleString()}`,
      }
      const res = await sessionStart(params)
      const sessionId = res.sessionId ?? res.id
      const session: ChatSession = {
        id: sessionId,
        sessionId,
        status: res.status,
        sessionTitle: params.sessionTitle,
      }
      this.sessions.unshift(session)
      this.currentSessionId = sessionId
      this.messages = []
      this.appendUserMessage(content)
      await this.stream(sessionId, content)
      await this.loadSessions()
    },

    /**
     * SSE 流式对话：逐段追加、首字计时、去重、中断与有限重连。
     * 重连时 @microsoft/fetch-event-source 自动携带 Last-Event-ID，
     * 后端按该 header 续传即可保证消息不丢不重。
     */
    async stream(sessionId: string | number, userMessage: string) {
      if (this.isStreaming) return
      this.isStreaming = true
      this.firstTokenMs = null
      this.error = ''
      receivedIds = new Set()
      retryCount = 0

      const aiMessage: ChatMessage = {
        id: makeId('ai'),
        senderType: 2,
        content: '',
        createAt: new Date().toISOString(),
      } as ChatMessage
      const messageIndex = this.messages.push(aiMessage) - 1
      activeController = new AbortController()
      const startTime = performance.now()

      const markFirstToken = () => {
        if (this.firstTokenMs !== null) return
        this.firstTokenMs = Math.round(performance.now() - startTime)
        performance.mark('chat-first-token')
        performance.measure('chat-first-token', { start: startTime })
      }

      try {
        await fetchEventSource(STREAM_URL, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Token: localStorage.getItem('token') || '',
            Accept: 'text/event-stream',
          },
          body: JSON.stringify({ sessionId, userMessage }),
          signal: activeController.signal,
          openWhenHidden: true,
          onopen: async (response) => {
            if (!response.ok) throw new Error(`流式请求失败：${response.status}`)
          },
          onmessage: (event) => {
            if (activeController?.signal.aborted) return
            const raw = (event.data || '').trim()
            if (!raw) return

            if (event.event === 'done') {
              void this.finishStream(sessionId)
              return
            }

            let payload: any
            try {
              payload = JSON.parse(raw)
            } catch {
              return
            }
            if (String(payload.code) !== '200') {
              this.failStream(payload.message || 'AI 回复失败')
              return
            }

            const chunk = payload.data?.content
            if (!chunk) return
            const chunkId = payload.data?.chunkId ?? payload.data?.id
            if (chunkId !== undefined && chunkId !== null) {
              const key = String(chunkId)
              if (receivedIds.has(key)) return
              receivedIds.add(key)
            }

            markFirstToken()
            this.messages[messageIndex].content += String(chunk)
          },
          onerror: (err) => {
            if (activeController?.signal.aborted) return
            retryCount += 1
            if (retryCount > 2) {
              this.failStream('AI 回复失败，请重试')
              throw err
            }
            // 返回 undefined 让 fetchEventSource 自动重连
          },
          onclose: () => {
            if (this.isStreaming) void this.finishStream(sessionId)
          },
        })
      } catch {
        if (this.isStreaming) this.failStream('AI 回复失败，请重试')
      }
    },

    /** 用户主动中断：保留已接收内容 */
    abort() {
      activeController?.abort()
      activeController = null
      this.isStreaming = false
      this.persist()
    },

    async finishStream(sessionId: string | number) {
      if (!this.isStreaming) return
      this.isStreaming = false
      activeController = null
      this.persist()
      await this.loadEmotion(sessionId)
    },

    failStream(message: string) {
      if (this.messages.length) {
        const last = this.messages[this.messages.length - 1]
        if (last.senderType === 2) last.content = message
      }
      this.isStreaming = false
      this.error = message
      activeController = null
      this.persist()
    },

    async loadEmotion(sessionId: string | number) {
      try {
        const id = String(sessionId).startsWith('session_') ? sessionId : `session_${sessionId}`
        const res = await getEmotion(id)
        if (res) this.emotion = res
      } catch {
        // 情绪分析失败不阻断对话
      }
    },
  },
})
