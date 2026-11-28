import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createRouter, createWebHistory } from 'vue-router'
import App from './App.vue'
import Catalog from './pages/Catalog.vue'
import Missing from './pages/Missing.vue'
import './app.css'

const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', component: Catalog },
    { path: '/item/:id', component: () => import('./pages/Item.vue') },
    { path: '/order', component: () => import('./pages/Order.vue') },
    { path: '/:rest(.*)*', component: Missing },
  ],
})
createApp(App).use(createPinia()).use(router).mount('#app')
