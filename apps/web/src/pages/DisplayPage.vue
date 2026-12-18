<script setup lang="ts">
import { useRoute } from 'vue-router';
import DisplayEditor from '../components/display/DisplayEditor.vue';
const route = useRoute();
</script>

<template>
  <DisplayEditor :key="route.fullPath" />
</template>
