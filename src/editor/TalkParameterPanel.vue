<script setup lang="ts">
import { Label } from "reka-ui";
import { talkParameters, type TalkAdjustments } from "../service/talkEngine";

const props = defineProps<{ lineNumber: number; values?: TalkAdjustments }>();
const emit = defineEmits<{ adjust: [values?: TalkAdjustments, key?: keyof TalkAdjustments] }>();

function change(key: keyof TalkAdjustments, event: Event) {
  const slider = event.currentTarget as HTMLInputElement;
  emit("adjust", { ...props.values, [key]: slider.valueAsNumber }, key);
}
</script>

<template>
  <fieldset>
    <legend>{{ lineNumber }}行目の調整</legend>
    <div v-for="{ key, label, min, max, initial } in talkParameters" :key="key">
      <Label :for="key">{{ label }}</Label>
      <output :for="key">{{ values?.[key]?.toFixed(2) ?? "自動" }}</output>
      <input
        :id="key"
        type="range"
        :min="min"
        :max="max"
        step="0.01"
        :value="values?.[key] ?? initial"
        :aria-valuetext="values?.[key]?.toFixed(2) ?? '自動'"
        @input="change(key, $event)"
      >
    </div>
    <button :disabled="!values" @click="emit('adjust')">調整を初期化</button>
  </fieldset>
</template>

<style scoped>
fieldset {
  min-width: 0;
  margin: 18px;
  padding: 12px;
  border: 1px solid #ced9d1;
  border-radius: 5px;
  background: white;
  font-size: 14px;
}

div {
  display: grid;
  grid-template-columns: 1fr auto;
}

label { text-align: left; }
output { font-variant-numeric: tabular-nums; }

input {
  grid-column: 1 / -1;
  padding: 4px 0 10px;
  accent-color: #247338;
}

button {
  width: 100%;
  font-size: inherit;
}

button:disabled {
  cursor: default;
  opacity: 0.55;
}
</style>
