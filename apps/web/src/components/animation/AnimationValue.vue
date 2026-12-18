<script setup>
import NumericInput from '../NumericInput.vue';
import VectorInput from '../VectorInput.vue';
import { vectorTypes } from '../../modules/animation/score.js';
defineProps({ type: String, modelValue: [String,Number,Boolean] });
const emit = defineEmits(['update:modelValue']);
</script>
<template>
  <VectorInput v-if="vectorTypes.includes(type)" inline :type="type" :model-value="modelValue" @update:model-value="emit('update:modelValue',$event)" />
  <input v-else-if="type==='Boolean'" type="checkbox" :checked="String(modelValue)==='true'" @change="emit('update:modelValue',$event.target.checked)">
  <input v-else-if="type==='String'" class="input" :value="modelValue" @input="emit('update:modelValue',$event.target.value)">
  <NumericInput v-else :model-value="modelValue" :integer="type==='Int'" :long="type==='Long'" @update:model-value="emit('update:modelValue',$event)" />
</template>
