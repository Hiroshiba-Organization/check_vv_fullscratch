<script setup lang="ts">
import { ref } from "vue";
import type { EditedAccent } from "./editingData";
import TalkMoraSlider from "./TalkMoraSlider.vue";

const props = defineProps<{ phrase: EditedAccent; number: number }>();
const emit = defineEmits<{ change: [phrase: EditedAccent, group?: string] }>();
const open = ref(false);

function target(index: number) {
  return `${props.number}句目 ${index + 1}モーラ目 ${props.phrase.moras[index]}`;
}

function adjust(index: number, key: "pitch" | "vowelLength" | "consonantLength", value?: number) {
  const moraData = props.phrase.moraData?.map((mora, i) => i === index ? { ...mora, [key]: value } : mora);
  emit("change", { ...props.phrase, moraData }, value === undefined ? undefined : `${index}:${key}`);
}

function adjustPause(value?: number) {
  emit("change", { ...props.phrase, pauseLength: value }, value === undefined ? undefined : "pause");
}
</script>

<template>
  <button :aria-expanded="open" @click="open = !open">{{ number }}句目の高さ・長さ</button>
  <div v-if="open" class="controls">
    <div v-for="(mora, index) in phrase.moraData" :key="index">
      <strong>{{ index + 1 }}モーラ目 {{ phrase.moras[index] }}</strong>
      <TalkMoraSlider
        v-if="mora.initialPitch > 0"
        parameter="pitch"
        :target="target(index)"
        :initial="mora.initialPitch"
        :value="mora.pitch"
        @adjust="adjust(index, 'pitch', $event)"
      />
      <TalkMoraSlider
        v-if="mora.initialConsonantLength !== undefined"
        parameter="consonantLength"
        :target="target(index)"
        :initial="mora.initialConsonantLength"
        :value="mora.consonantLength"
        @adjust="adjust(index, 'consonantLength', $event)"
      />
      <TalkMoraSlider
        parameter="vowelLength"
        :target="target(index)"
        :initial="mora.initialVowelLength"
        :value="mora.vowelLength"
        @adjust="adjust(index, 'vowelLength', $event)"
      />
    </div>
    <div v-if="phrase.initialPauseLength !== undefined">
      <strong>{{ phrase.pause }}</strong>
      <TalkMoraSlider
        parameter="pauseLength"
        :target="`${number}句目`"
        :initial="phrase.initialPauseLength"
        :value="phrase.pauseLength"
        @adjust="adjustPause"
      />
    </div>
  </div>
</template>

<style scoped>
button {
  width: auto;
  margin-top: 4px;
  padding: 0 10px;
  font-size: inherit;
}

.controls {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  margin-top: 8px;
}

.controls > div {
  width: 14rem;
  max-width: 100%;
  display: grid;
  align-content: start;
  gap: 6px;
}
</style>
