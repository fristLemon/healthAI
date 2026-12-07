import request from '@/utils/request'

/** 后端权限树节点：path / name 与前端路由 name 对应 */
export interface PermissionNode {
  id?: string | number
  name?: string
  title?: string
  path?: string
  icon?: string
  children?: PermissionNode[]
}

/**
 * 获取登录用户的菜单权限树。
 * 后端契约：GET /api/user/permission/tree -> { code: '200', data: PermissionNode[] }
 * 接口未就绪时由路由模块降级为默认菜单，保证项目可独立运行。
 */
export function getPermissionTree(): Promise<PermissionNode[]> {
  return request.get('/user/permission/tree')
}
