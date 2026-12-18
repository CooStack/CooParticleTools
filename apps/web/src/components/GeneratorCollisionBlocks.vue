<template>
  <div class="collision-blocks">
    <div class="collision-blocks-header editor-island">
      <strong>预览碰撞块</strong>
      <button type="button" class="btn small" @click="addBlock">
        <SharedIcon name="plus" />添加碰撞块
      </button>
    </div>
    <CollapsibleCard v-for="(block, index) in modelValue" :key="block.id" :title="`碰撞块 ${index + 1}`">
      <template #actions>
        <button type="button" class="btn small icon-tool" :aria-label="`删除碰撞块 ${index + 1}`"
          title="删除碰撞块" @click="emit('update:modelValue', modelValue.filter((_, i) => i !== index))">
          <SharedIcon name="trash" />
        </button>
      </template>
      <div class="block-fields">
        <div role="group" aria-label="中心位置">
          <div class="block-label">中心位置</div>
          <VectorInput inline :model-value="formatGeneratorVectorValue('Vec3', block.center)" :step="0.1"
            @update:model-value="updateBlock(index, 'center', $event)" />
        </div>
        <div role="group" aria-label="尺寸">
          <div class="block-label">尺寸</div>
          <VectorInput inline :model-value="formatGeneratorVectorValue('Vec3', block.size)" :min="0.01" :step="0.1"
            @update:model-value="updateBlock(index, 'size', $event)" />
        </div>
        <div role="group" aria-label="旋转角度">
          <div class="block-label">旋转（度）</div>
          <VectorInput inline :model-value="formatGeneratorVectorValue('Vec3', block.rotation)" :step="1"
            @update:model-value="updateBlock(index, 'rotation', $event)" />
        </div>
      </div>
    </CollapsibleCard>
  </div>
</template>

<script setup>
import CollapsibleCard from './CollapsibleCard.vue';
import SharedIcon from './SharedIcon.vue';
import VectorInput from './VectorInput.vue';
import { formatGeneratorVectorValue } from '../modules/generator/bindings.js';
import { normalizePreviewCollisionBlock } from '../modules/generator/preview-collision.js';

const props = defineProps({ modelValue: { type: Array, required: true } });
const emit = defineEmits(['update:modelValue']);

function addBlock() {
  emit('update:modelValue', [...props.modelValue, normalizePreviewCollisionBlock({ id: globalThis.crypto.randomUUID() })]);
}

function updateBlock(index, key, value) {
  emit('update:modelValue', props.modelValue.map((block, i) => i === index
    ? normalizePreviewCollisionBlock({ ...block, [key]: value })
    : block));
}
</script>

<style scoped>
.collision-blocks, .block-fields { display: grid; gap: var(--control-gap, 8px); min-width: 0; }
.collision-blocks-header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--control-gap, 8px); }
.block-fields { container-type: inline-size; }
.block-fields > div {
  display: grid;
  grid-template-columns: 6.5em minmax(0, 1fr);
  align-items: center;
  gap: var(--control-gap, 8px);
}
.block-label { color: var(--muted); font-size: 12px; }
@container (max-width: 310px) {
  .block-fields > div { grid-template-columns: minmax(0, 1fr); }
}
</style>
