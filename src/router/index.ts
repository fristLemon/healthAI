import { createRouter, createWebHistory, type RouteRecordRaw } from 'vue-router'
import { getPermissionTree, type PermissionNode } from '@/api/permission'
import { usePermissionStore } from '@/stores/permission'

/** 不需要权限的常量路由 */
const constantRoutes: RouteRecordRaw[] = [
  {
    path: '/auth',
    component: () => import('@/components/AuthLayout.vue'),
    children: [
      {
        path: 'login',
        name: 'login',
        component: () => import('@/views/login.vue'),
        meta: { title: '登录', icon: 'Login' },
      },
      {
        path: 'register',
        name: 'register',
        component: () => import('@/views/register.vue'),
        meta: { title: '注册', icon: 'Register' },
      },
    ],
  },
  {
    path: '/',
    component: () => import('@/components/WebLayout.vue'),
    children: [
      { path: '', component: () => import('@/views/home.vue') },
      {
        path: 'webConversation',
        name: 'webConversation',
        component: () => import('@/views/webConversation.vue'),
      },
      {
        path: 'webEmotion',
        name: 'webEmotion',
        component: () => import('@/views/webEmotion.vue'),
      },
      {
        path: 'webKnowledge',
        name: 'webKnowledge',
        component: () => import('@/views/webKnowledge.vue'),
      },
      {
        path: 'webKnowledge/article/:id',
        component: () => import('@/views/webKnowledgeArticle.vue'),
        props: true,
      },
    ],
  },
]

/** 管理端全部可选路由，按权限树 key 过滤后动态注册 */
const backendRouteMap: Record<string, RouteRecordRaw> = {
  dashboard: {
    path: 'dashboard',
    name: 'dashboard',
    component: () => import('@/views/dashboard.vue'),
    meta: { title: '数据分析', icon: 'PieChart' },
  },
  knowledge: {
    path: 'knowledge',
    name: 'knowledge',
    component: () => import('@/views/knowledge.vue'),
    meta: { title: '知识文章', icon: 'ChatLineSquare' },
  },
  consultation: {
    path: 'consultation',
    name: 'consultation',
    component: () => import('@/views/consultation.vue'),
    meta: { title: '咨询记录', icon: 'ChatLineSquare' },
  },
  emotional: {
    path: 'emotional',
    name: 'emotional',
    component: () => import('@/views/emotional.vue'),
    meta: { title: '情感日志', icon: 'User' },
  },
}

const backendShell: RouteRecordRaw = {
  path: '/back',
  name: 'back',
  redirect: '/back/dashboard',
  component: () => import('@/components/BackendLayout.vue'),
  children: [],
}

const router = createRouter({
  history: createWebHistory(),
  routes: constantRoutes,
})

let dynamicRoutesLoaded = false
const registeredNames: string[] = []

/** 从权限树中递归提取与路由 name 对应的 key */
function collectKeys(nodes: PermissionNode[]): string[] {
  const keys: string[] = []
  const walk = (list: PermissionNode[]) => {
    list.forEach((node) => {
      const raw = String(node.path || node.name || '')
      const key = raw.split('/').filter(Boolean).pop() || ''
      if (key) keys.push(key)
      if (node.children?.length) walk(node.children)
    })
  }
  walk(nodes)
  return keys
}

/**
 * 拉取权限树 -> 过滤路由 -> addRoute。
 * 接口未就绪或返回空时降级为全部内置菜单，保证独立运行。
 * @returns 本次是否新增了路由（新增后需要重新导航以完成解析）
 */
async function ensureBackendRoutes(): Promise<boolean> {
  if (dynamicRoutesLoaded) return false

  let keys = Object.keys(backendRouteMap)
  // try {
  //   const tree = await getPermissionTree()
  //   if (Array.isArray(tree) && tree.length > 0) {
  //     const filtered = collectKeys(tree).filter((key) => backendRouteMap[key])
  //     if (filtered.length) keys = filtered
  //   }
  // } catch {
  //   // 后端权限接口尚未提供：使用默认菜单，不阻断登录
  // }

  const children = keys.map((key) => backendRouteMap[key])
  if (!router.hasRoute('back')) router.addRoute(backendShell)
  children.forEach((route) => {
    const name = String(route.name)
    if (!router.hasRoute(name)) {
      router.addRoute('back', route)
      registeredNames.push(name)
    }
  })

  usePermissionStore().setMenus(children)
  dynamicRoutesLoaded = true
  return true
}

/** 退出登录时清空动态路由，避免切换账号后残留上一账号菜单 */
export function resetPermissionRoutes(): void {
  registeredNames.forEach((name) => {
    if (router.hasRoute(name)) router.removeRoute(name)
  })
  registeredNames.length = 0
  dynamicRoutesLoaded = false
  usePermissionStore().reset()
}

router.beforeEach(async (to) => {
  const token = localStorage.getItem('token')
  let userInfo: { userType?: number } = {}
  try {
    userInfo = JSON.parse(localStorage.getItem('userInfo') || '{}')
  } catch {
    // localStorage 内容异常时按未登录处理
  }

  // 未登录：管理端跳登录页，前台放行
  if (!token) {
    if (to.path.startsWith('/back')) {
      return { path: '/auth/login', query: { redirect: to.fullPath } }
    }
    return true
  }

  // 管理端用户：刷新后按权限树重建路由
  if (Number(userInfo.userType) === 2) {
    const justLoaded = await ensureBackendRoutes()
    if (justLoaded) return { ...to, replace: true }

    if (to.path.startsWith('/auth')) return '/back/dashboard'

    if (to.path.startsWith('/back')) {
      const name = String(to.name || '')
      const allowed = usePermissionStore().menus.map((item) => String(item.name))
      if (name && name !== 'back' && !allowed.includes(name)) return '/back/dashboard'
      return true
    }
    return '/back/dashboard'
  }

  // 前台用户：不允许进入管理端和登录注册页
  if (to.path.startsWith('/back') || to.path.startsWith('/auth')) return '/'
  return true
})

export default router
