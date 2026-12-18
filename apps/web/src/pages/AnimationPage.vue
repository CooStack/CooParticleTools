<script setup>
import { useRoute } from 'vue-router';
import AnimationEditor from '../components/animation/AnimationEditor.vue';
const route = useRoute();
</script>
<template><AnimationEditor :key="route.fullPath" /></template>
