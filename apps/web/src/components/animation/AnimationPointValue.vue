<script setup>
import SharedIcon from '../SharedIcon.vue';
import VectorInput from '../VectorInput.vue';
import NumericInput from '../NumericInput.vue';

defineProps({label:String,title:String,value:[String,Number],type:String,axis:String,active:Boolean});
const emit=defineEmits(['move','update:value']);
</script>

<template>
  <div class="point-field">
    <span>{{ label }}</span>
    <div class="point-value">
      <NumericInput v-if="axis" :aria-label="label" :model-value="value" @update:model-value="emit('update:value',$event)"/>
      <VectorInput v-else inline :type="type" :model-value="value" @update:model-value="emit('update:value',$event)"/>
      <button type="button" :title="title" :aria-label="title" :aria-pressed="active" @click="emit('move')"><SharedIcon name="move"/></button>
    </div>
  </div>
</template>

<style scoped>
.point-value {
  min-width: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  align-items: center;
  gap: var(--space-2, 8px);
}
@container animation-fields (max-width: 390px) {
  .point-field:has(.vector-input) .point-value { display: contents; }
  .point-field:has(.vector-input) > span { grid-area: 1 / 1; padding-inline-end: 42px; }
  .point-value:has(.vector-input) > button { grid-area: 1 / 1; justify-self: end; }
}
</style>
