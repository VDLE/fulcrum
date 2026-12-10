<template>
  <div>
    <v-container class="mt-5 about-page">
      <header class="header-card">
        <h1>About Fulcrum</h1>
        <p>
          A platform for conducting and analyzing human-computer interaction
          research.
        </p>
      </header>

      <section
        v-for="group in peopleGroups"
        :key="group.id"
        class="people-section"
        :aria-labelledby="group.id"
      >
        <h2 :id="group.id">{{ group.title }}</h2>
        <ul
          class="people-grid"
          :class="{ 'people-grid--senior': group.advisors }"
          role="list"
        >
          <li v-for="person in group.people" :key="person.name" class="person">
            <v-avatar :size="group.advisors ? 48 : 64" class="person-avatar">
              <img
                v-if="person.avatar"
                :src="person.avatar"
                :alt="person.alt || ''"
                class="avatar-img"
                :class="{ 'avatar-img--portrait': person.alt }"
              />
              <span v-else aria-hidden="true">{{ person.initials }}</span>
            </v-avatar>
            <span class="person-name">{{ person.name }}</span>
          </li>
        </ul>
        <div v-if="group.advisors" class="project-credit">
          <p><strong>Advisors</strong> · {{ group.advisors }}</p>
          <p>
            Department of Computer Science and Engineering, University of
            Nevada, Reno
          </p>
        </div>
      </section>

      <!-- Mission Statement -->
      <v-card class="pa-6 mb-8" elevation="2">
        <h2 class="text-h6 font-weight-bold mb-4">Why Fulcrum?</h2>
        <p class="mb-3">
          Conducting HCI research today often means stitching together multiple
          platforms for study creation, data collection, analytics, and session
          management.
        </p>
        <p class="mb-3">
          <strong>Fulcrum</strong> streamlines this experience by offering a
          single, flexible web-based interface that centralizes every step of
          the process.
        </p>
        <v-divider class="my-4" />
        <v-row>
          <v-col cols="12" md="4">
            <v-icon size="36" color="primary">mdi-pencil-ruler</v-icon>
            <h3 class="text-subtitle-1 font-weight-medium mt-2">
              Study Builder
            </h3>
            <p>Create and configure multi-phase studies in minutes.</p>
          </v-col>
          <v-col cols="12" md="4">
            <v-icon size="36" color="primary">mdi-database-search</v-icon>
            <h3 class="text-subtitle-1 font-weight-medium mt-2">
              Data Collection
            </h3>
            <p>Built-in support for capturing behavioral and biometric data.</p>
          </v-col>
          <v-col cols="12" md="4">
            <v-icon size="36" color="primary">mdi-chart-box-outline</v-icon>
            <h3 class="text-subtitle-1 font-weight-medium mt-2">
              Research workspace
            </h3>
            <p>Inspect, analyze, visualize, and export your study data.</p>
            <router-link :to="{ name: 'SpecialistAnalysis' }"
              >Survey scoring and specialist reports</router-link
            >
          </v-col>
        </v-row>
      </v-card>

      <!-- Call to Action -->
      <v-card class="cta-card pa-6" elevation="4">
        <v-row align="center">
          <v-col>
            <h2 class="text-h6 font-weight-bold mb-1">Ready to get started?</h2>
            <p v-if="!auth.isAuthenticated">
              Create an account. All you need is an email.
            </p>
            <p v-else>You’re all set! Start by creating your first study.</p>
          </v-col>
          <v-col cols="auto">
            <v-btn
              color="primary"
              class="rounded-pill px-6"
              elevation="2"
              @click="handleCTA"
            >
              {{ auth.isAuthenticated ? 'Create a Study' : 'Sign Up' }}
              <v-icon end>mdi-arrow-right</v-icon>
            </v-btn>
          </v-col>
        </v-row>
      </v-card>
    </v-container>
  </div>
</template>

<script>
import meowraPortrait from '@/assets/images/catgirls/meowra-gallery/lab-portrait.webp'
import { auth } from '@/stores/auth'
import { useStudyStore } from '@/stores/study'
export default {
  name: 'AboutPage',
  setup() {
    const studyStore = useStudyStore()
    return { studyStore, auth }
  },
  data() {
    return {
      peopleGroups: [
        {
          id: 'contributors',
          title: 'Contributors',
          people: [
            { name: 'Vinh Le', initials: 'VL' },
            { name: 'Zachary Estreito', initials: 'ZE' },
            {
              name: 'Quinn Contaldi',
              avatar: meowraPortrait,
              alt: 'Dr. Meowra illustration',
            },
            { name: 'Lloyd Cargo', initials: 'LC' },
          ],
        },
        {
          id: 'senior-projects',
          title: 'Senior Projects',
          advisors: 'Vinh Le and Levi Scully',
          people: [
            {
              name: 'Nicholas Jarvis',
              avatar: '/images/view at your own leisure.jpg',
            },
            {
              name: 'Brandon Rowell',
              avatar: '/images/Nevada-Wolf-Pack-football-logo.jpg',
            },
            {
              name: 'Heather Z.',
              avatar: '/images/Nevada-Wolf-Pack-football-logo.jpg',
            },
          ],
        },
      ],
    }
  },
  methods: {
    handleCTA() {
      if (this.auth.isAuthenticated) {
        this.studyStore.clearStudyID()
        sessionStorage.removeItem('currentStudyID')
        this.studyStore.incrementFormResetKey()
        this.$router.push({ name: 'StudyForm' })
      } else {
        this.$router.push({ name: 'UserRegister' })
      }
    },
  },
}
</script>

<style scoped>
.about-page {
  max-width: 1000px;
  margin: auto;
}

.header-card {
  background: linear-gradient(115deg, #102944, #205177);
  color: #fff;
  padding: clamp(24px, 5vw, 48px);
  border-radius: 16px;
  margin-bottom: 30px;
}

.header-card h1 {
  font-size: clamp(1.9rem, 5vw, 2.65rem);
  line-height: 1.15;
  letter-spacing: -0.035em;
  margin-bottom: 8px;
}

.header-card p {
  color: #e0edf7;
  max-width: 42ch;
}

.people-section {
  margin-bottom: 32px;
}

.people-section h2 {
  font-size: 1.35rem;
  letter-spacing: -0.02em;
  margin-bottom: 12px;
}

.people-grid {
  display: grid;
  grid-template-columns: repeat(4, minmax(0, 1fr));
  gap: 12px;
  list-style: none;
  padding: 0;
}

.people-grid--senior {
  grid-template-columns: repeat(3, minmax(0, 1fr));
}

.person {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  justify-content: center;
  gap: 12px;
  min-width: 0;
  min-height: 130px;
  padding: clamp(12px, 2.2vw, 20px);
  border: 1px solid rgba(var(--v-theme-on-surface), 0.16);
  border-radius: 12px;
  background: rgb(var(--v-theme-surface));
}

.people-grid--senior .person {
  flex-direction: row;
  align-items: center;
  justify-content: flex-start;
  min-height: 76px;
}

.person-avatar {
  flex-shrink: 0;
  background: rgba(var(--v-theme-on-surface), 0.09);
  color: rgb(var(--v-theme-on-surface));
  font-weight: 650;
}

.person-name {
  font-weight: 650;
  overflow-wrap: anywhere;
}

.project-credit {
  border-inline-start: 2px solid rgba(var(--v-theme-on-surface), 0.24);
  margin-top: 16px;
  padding-inline-start: 12px;
  font-size: 0.9rem;
}

.cta-card {
  border: 1px solid rgba(var(--v-theme-on-surface), 0.16);
  border-radius: 16px;
}

@media (max-width: 680px) {
  .people-grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .people-grid--senior {
    grid-template-columns: 1fr;
  }
}

.avatar-img {
  object-fit: cover;
  width: 100%;
  height: 100%;
}
.avatar-img--portrait {
  object-position: center top;
  transform: scale(1.28);
  transform-origin: center 25%;
}
</style>
