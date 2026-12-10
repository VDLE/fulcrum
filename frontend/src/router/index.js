import { createRouter, createWebHistory } from 'vue-router'
import MainLayout from '../layouts/MainLayout.vue'
import UserStudies from '../views/UserStudies.vue'
import StudyForm from '../views/StudyForm.vue'
import SessionReporting from '../views/SessionReporting.vue'
import PingServer from '../views/PingServer.vue'
import TestDB from '../views/TestDB.vue'
import SessionRunner from '../views/SessionRunner.vue'
import UserLogin from '../views/UserLogin.vue'
import Confirmed from '../views/Confirmed.vue'
import UserRegister from '../views/UserRegister.vue'
import SessionSetup from '@/views/SessionSetup.vue'
import { pingServer } from '@/utility/ping'
import UserProfile from '../views/UserProfile.vue'
import AboutPage from '../views/AboutPage.vue'

const workspaceProps = route => ({
  studyId:
    typeof route.query.study === 'string' && /^\d+$/.test(route.query.study)
      ? route.query.study
      : null,
})

const router = createRouter({
  history: createWebHistory(import.meta.env.BASE_URL),
  linkExactActiveClass: 'v-item-active',
  routes: [
    {
      path: '/',
      redirect: '/UserStudies',
      component: MainLayout,
      children: [
        {
          path: '/confirmed',
          name: 'Confirmed',
          component: Confirmed,
        },
        {
          path: '/register',
          name: 'UserRegister',
          component: UserRegister,
        },
        {
          path: '/UserLogin',
          name: 'UserLogin',
          component: UserLogin,
        },
        {
          path: '/profile',
          name: 'UserProfile',
          component: UserProfile,
        },
        {
          path: '/about',
          name: 'AboutPage',
          component: AboutPage,
        },
        {
          path: '/UserStudies',
          name: 'UserStudies',
          component: UserStudies,
        },
        {
          path: '/StudyForm',
          name: 'StudyForm',
          component: StudyForm,
        },
        {
          path: '/SessionReporting',
          name: 'SessionReporting',
          component: SessionReporting,
        },
        {
          path: '/DataAnalytics',
          alias: '/data-analytics',
          name: 'DataAnalytics',
          redirect: to => ({
            name: 'StatsEngine',
            query: { ...to.query, source: 'study' },
          }),
        },
        {
          path: '/stats',
          name: 'StatsEngine',
          props: workspaceProps,
          component: () => import('../views/ResearchWorkspace.vue'),
        },
        {
          path: '/specialist-analysis',
          name: 'SpecialistAnalysis',
          props: workspaceProps,
          component: () => import('../views/StatsEngine.vue'),
        },
        {
          path: '/dr-meowra',
          name: 'DrMeowra',
          component: () => import('../views/DrMeowra.vue'),
        },
        // TEMP to show pinging server using router
        {
          path: '/PingServer',
          name: 'Ping',
          component: PingServer,
        },
        // TEMP to show reading database using router
        {
          path: '/Test',
          name: 'TestDB',
          component: TestDB,
        },
        {
          path: '/SessionSetup',
          name: 'SessionSetup',
          component: SessionSetup,
        },
        {
          path: '/SessionRunner',
          name: 'SessionRunner',
          component: SessionRunner,
        },
      ],
    },
  ],
})

const publicPages = [
  'UserLogin',
  'UserRegister',
  'Confirmed',
  'AboutPage',
  'StatsEngine',
  'SpecialistAnalysis',
  'DrMeowra',
]

router.beforeEach(async (to, from, next) => {
  if (!publicPages.includes(to.name)) {
    try {
      await pingServer()
    } catch {
      // Silently fail: no redirect, no block.
    }
  }

  next()
})

// Restore the sidebar without delaying the public research workspace.
router.afterEach((to, from, failure) => {
  if (
    !failure &&
    ['StatsEngine', 'SpecialistAnalysis'].includes(to.name) &&
    !from.name
  )
    void pingServer()
})

export default router
