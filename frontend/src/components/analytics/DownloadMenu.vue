<script setup>
defineProps({
  label: { type: String, required: true },
  items: { type: Array, required: true },
  loading: Boolean,
})
</script>

<template>
  <v-menu>
    <template #activator="{ props }">
      <v-btn
        v-bind="props"
        variant="outlined"
        append-icon="mdi-chevron-down"
        :aria-label="label"
        :loading="loading"
        :disabled="loading"
      >
        Download
      </v-btn>
    </template>
    <v-list>
      <v-list-item
        v-for="{ title, action } in items"
        :key="title"
        :title="title"
        @click="action()"
      />
    </v-list>
  </v-menu>
</template>
