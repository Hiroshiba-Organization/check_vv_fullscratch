<script setup lang="ts">
import { Label } from "reka-ui";
import { talkParameters, type TalkAdjustments } from "../service/talkEngine";
import TalkParameterValue from "./TalkParameterValue.vue";

const props = defineProps<{ lineId: number; lineNumber: number; values?: TalkAdjustments }>();
const emit = defineEmits<{ adjust: [values?: TalkAdjustments, key?: keyof TalkAdjustments] }>();

function change(key: keyof TalkAdjustments, event: Event) {
  const slider = event.currentTarget as HTMLInputElement;
  emit("adjust", { ...props.values, [key]: slider.valueAsNumber }, key);
}

function apply(key: keyof TalkAdjustments, value?: number) {
  const next = { ...props.values };
  if (value === undefined) delete next[key];
  else next[key] = value;
  emit("adjust", Object.keys(next).length ? next : undefined);
}

function display(value?: number) {
  if (value === undefined) return "自動";
  const fixed = value.toFixed(2);
  return Number(fixed) === value ? fixed : String(value);
}
</script>

<template>
  <fieldset>
    <legend>{{ lineNumber }}行目の調整</legend>
    <div v-for="parameter in talkParameters" :key="parameter.key">
      <Label :for="parameter.key">{{ parameter.label }}</Label>
      <TalkParameterValue
        :key="lineId"
        :parameter="parameter"
        :value="values?.[parameter.key]"
        :display="display(values?.[parameter.key])"
        @apply="apply(parameter.key, $event)"
      />
      <input
        :id="parameter.key"
        type="range"
        :min="parameter.min"
        :max="parameter.max"
        step="0.01"
        :value="values?.[parameter.key] ?? parameter.initial"
        :aria-valuetext="display(values?.[parameter.key])"
        @input="change(parameter.key, $event)"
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
  align-items: center;
  grid-template-columns: 1fr auto;
}

label { text-align: left; }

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
