<template>
  <v-app>
    <GlobalTopBar />
    <GlobalNavBar v-if="showNavBar" />
    <v-main>
      <router-view
        :key="$route.name === 'StatsEngine' ? 'StatsEngine' : $route.fullPath"
      />
    </v-main>
  </v-app>
</template>

<script>
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import GlobalNavBar from '../components/GlobalNavBar.vue'
import GlobalTopBar from '../components/GlobalTopBar.vue'

export default {
  components: {
    GlobalNavBar,
    GlobalTopBar,
  },
  setup() {
    const route = useRoute()

    // Do not show side bar on certain routes
    const hiddenRoutes = ['UserLogin', 'UserRegister', 'Confirmed']

    const showNavBar = computed(() => !hiddenRoutes.includes(route.name))

    return {
      showNavBar,
    }
  },
}
</script>
