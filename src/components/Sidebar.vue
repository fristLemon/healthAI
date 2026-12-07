<script setup lang="ts">
import { computed } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import { useAdminStore } from '@/stores/admin'
import { usePermissionStore } from '@/stores/permission'

const adminStore = useAdminStore()
const permissionStore = usePermissionStore()
const router = useRouter()
const route = useRoute()

const sidebarlogo = new URL('@/assets/images/机器人.png', import.meta.url).href
const isOpen = computed(() => adminStore.isOpen)
/** 菜单来自权限树生成的动态路由，而非 router.options（addRoute 不会写入 options） */
const menus = computed(() => permissionStore.menus)

const handleMenu = (key: { index: string }) => {
  router.push(`/back/${key.index}`)
}
</script>

<template>
  <el-aside :width="isOpen ? '64px' : '264px'">
    <el-menu
      :default-active="String(route.name || '')"
      class="menu-style"
      :collapse="isOpen"
      :collapse-transition="false"
    >
      <div class="brand">
        <el-image style="width: 50px; height: 50px;" :src="sidebarlogo" alt="logo" />
        <div v-show="!isOpen" class="brand-info">
          <h1>心理健康AI助手</h1>
          <p>管理后台</p>
        </div>
      </div>
      <el-menu-item v-for="item in menus" :key="String(item.name)"
        @click="handleMenu"
        :index="String(item.name)">
        <el-icon><component :is="item.meta?.icon" /></el-icon>
        <span>{{ item.meta?.title }}</span>
      </el-menu-item>
    </el-menu>
  </el-aside>
</template>

<style lang="scss" scoped>
.menu-style {
  height: 100%;
}
.brand{
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 10px;
  border-bottom: 1px solid #e5e5e5;
  .brand-info{
    margin-left: 10px;
    h1{
      font-size: 20px;
      font-weight: bold;
      color: #1f2937;
      margin-bottom: 5px;
    }
    p{
      font-size: 14px;
      color: #6b6b70;
    }
  }
}
</style>
