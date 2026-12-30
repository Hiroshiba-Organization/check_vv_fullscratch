<script setup lang="ts">
import { computed } from "vue";
import { moraParameters } from "../service/talkMora";

const props = defineProps<{
  target: string;
  parameter: keyof typeof moraParameters;
  initial: number;
  value?: number;
}>();
const emit = defineEmits<{ adjust: [value?: number] }>();
const control = computed(() => moraParameters[props.parameter]);
const name = computed(() => `${props.target} ${control.value.label}`);
const display = computed(() => props.value === undefined ? "自動" : String(props.value));

function change(event: Event) {
  emit("adjust", (event.currentTarget as HTMLInputElement).valueAsNumber);
}
</script>

<template>
  <div>
    <label>
      {{ control.label }} {{ display }}
      <input
        type="range"
        :aria-label="name"
        :aria-valuetext="display"
        :min="control.min"
        :max="control.max"
        :step="control.step"
        :value="value ?? initial"
        @input="change"
      >
    </label>
    <button :aria-label="name + 'を解除'" :disabled="value === undefined" @click="emit('adjust')">解除</button>
  </div>
</template>

<style scoped>
div {
  display: flex;
  align-items: center;
  gap: 8px;
}

label {
  display: grid;
  flex: 1;
  text-align: left;
  font-variant-numeric: tabular-nums;
}

input {
  margin: 0;
  padding: 4px 0;
  width: 100%;
  accent-color: #247338;
}

button {
  width: auto;
  padding: 0 8px;
  font-size: inherit;
}

button:disabled {
  opacity: 0.55;
  cursor: default;
}
</style>
