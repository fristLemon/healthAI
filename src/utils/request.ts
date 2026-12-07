import axios, { type AxiosError, type InternalAxiosRequestConfig } from 'axios'
import { ElMessage } from 'element-plus'

const request = axios.create({
  baseURL: '/api',
  timeout: 5000,
})
type QueueItem = {
  resolve: (value: any) => void
  reject: (reason?: any) => void
  config: InternalAxiosRequestConfig
}
type RetryConfig = InternalAxiosRequestConfig & { _retryCount?: number }

/** 刷新 token 使用独立实例，避免再次进入业务请求拦截器造成递归 */
const refreshClient = axios.create({ baseURL: '/api', timeout: 5000 })
let isRefreshing = false
let waitingQueue: QueueItem[] = []

function getToken(): string {
  return localStorage.getItem('token') || ''
}
function clearAuth(): void {
  localStorage.removeItem('token')
  localStorage.removeItem('refreshToken')
  localStorage.removeItem('userInfo')
  if (!window.location.pathname.startsWith('/auth/login')) {
    ElMessage.error('登录已过期，请重新登录')
    window.location.href = '/auth/login'
  }
}
/** 单刷新：并发请求只触发一次 refresh 调用 */
async function doRefresh(): Promise<string> {
  const refreshTokenValue = localStorage.getItem('refreshToken')
  if (!refreshTokenValue) throw new Error('refreshToken 不存在，请重新登录')
  const res = await refreshClient.post('/user/refresh', { refreshToken: refreshTokenValue })
  const body: any = res.data
  if (String(body?.code) === '200' && body?.data?.token) {
    localStorage.setItem('token', body.data.token)
    if (body.data.refreshToken) localStorage.setItem('refreshToken', body.data.refreshToken)
    return body.data.token
  }
  throw new Error(body?.msg || '刷新登录状态失败')
}
/** 刷新完成后重放等待队列；失败则全部拒绝并跳转登录 */
function flushQueue(error: any, token: string | null): void {
  waitingQueue.forEach((item) => {
    if (error || !token) {
      item.reject(error || new Error('刷新登录状态失败'))
      return
    }
    item.config.headers['token'] = token
    item.resolve(request(item.config))
  })
  waitingQueue = []
}
/** 登录态过期：挂起当前请求，等待刷新后自动重试 */
function handleExpired(config: InternalAxiosRequestConfig): Promise<any> {
  const url = config.url || ''
  if (url.includes('/user/login') || url.includes('/user/refresh')) {
    clearAuth()
    return Promise.reject(new Error('登录已过期'))
  }

  if (!isRefreshing) {
    isRefreshing = true
    doRefresh()
      .then((token) => flushQueue(null, token))
      .catch((err) => {
        flushQueue(err, null)
        clearAuth()
      })
      .finally(() => {
        isRefreshing = false
      })
  }

  return new Promise((resolve, reject) => {
    waitingQueue.push({ resolve, reject, config })
  })
}
// 请求拦截器
request.interceptors.request.use(
  config => {
    // 在发送请求之前做些什么
    const token = localStorage.getItem('token')
    if(token){
      config.headers['token'] = token
    }
    return config
  },
  error => {
    return Promise.reject(error)
  }
)

request.interceptors.response.use(
  async (response) => {
    const body: any = response.data
    const config = response.config as RetryConfig

    if (String(body?.code) === '200') return body.data

    if (String(body?.code) === '-1' || response.status === 401) {
      return handleExpired(config)
    }

    if (body && typeof body === 'object' && 'code' in body) {
      const message = body.msg || '请求失败'
      ElMessage.error(message)
      return Promise.reject(new Error(message))
    }
    return body
  },
  async (error: AxiosError) => {
    const config = (error.config || {}) as RetryConfig
    const status = error.response?.status
    const url = config.url || ''

    // 网络异常或 5xx：指数退避有限重试，最多 2 次
    const retryable = !status || status >= 500
    if (
      retryable &&
      !url.includes('/user/login') &&
      !url.includes('/user/refresh') &&
      (config._retryCount ?? 0) < 2
    ) {
      config._retryCount = (config._retryCount ?? 0) + 1
      await new Promise((resolve) => setTimeout(resolve, 300 * (config._retryCount ?? 1)))
      return request(config)
    }

    if (status === 401) return handleExpired(config)

    ElMessage.error(error.message || '网络请求失败')
    return Promise.reject(error)
  },
)
export default request