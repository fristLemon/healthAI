import { defineStore } from 'pinia'
import type { RouteRecordRaw } from 'vue-router'

/** 保存由后端权限树生成的管理端菜单，供 Sidebar 渲染（addRoute 不写入 router.options） */
export const usePermissionStore = defineStore('permission', {
  state: () => ({
    menus: [] as RouteRecordRaw[],
    loaded: false,
  }),
  actions: {
    setMenus(routes: RouteRecordRaw[]) {
      this.menus = routes
      this.loaded = true
    },
    reset() {
      this.menus = []
      this.loaded = false
    },
  },
})
