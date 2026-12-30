<script setup lang="ts">
import { computed, shallowRef, useId, watch } from "vue";
import type { TalkAccentPhrase } from "../service/talkEngine";
import type { EditedAccent, TalkLine } from "./editingData";

const props = defineProps<{ line: TalkLine; lineNumber: number; canLoad: boolean }>();
const emit = defineEmits<{
  load: [receive: (phrases: TalkAccentPhrase[]) => void];
  change: [accents?: EditedAccent[]];
}>();

// 確認だけの読みはこの行を表示している間だけ保持し、保存や取り消しの対象から外す。
const preview = shallowRef<EditedAccent[]>([]);
watch([() => props.line.text, () => props.line.styleId], () => { preview.value = []; });
const phrases = computed(() => props.line.accents ?? preview.value);
const group = useId();

function update(next: EditedAccent[]) {
  if (next.some(phrase => phrase.accent !== phrase.initialAccent)) {
    emit("change", next);
  } else {
    preview.value = next;
    if (props.line.accents) emit("change", undefined);
  }
}

function load() {
  emit("load", result => update(result.map(phrase => ({ ...phrase, initialAccent: phrase.accent }))));
}

function choose(index: number, accent: number) {
  update(phrases.value.map((phrase, i) => i === index ? { ...phrase, accent } : phrase));
}

function reset() {
  update(phrases.value.map(phrase => ({ ...phrase, accent: phrase.initialAccent })));
}
</script>

<template>
  <section :aria-label="`${lineNumber}行目のアクセント`">
    <button :disabled="!canLoad" @click="load">
      {{ line.accents ? "再取得して初期化" : "アクセント句を取得" }}
    </button>
    <template v-if="phrases.length">
      <button :disabled="!line.accents" @click="reset">アクセントを初期化</button>
      <div class="phrases">
        <fieldset v-for="(phrase, index) in phrases" :key="index">
          <legend>{{ index + 1 }}句目</legend>
          <div class="moras">
            <label v-for="(mora, i) in phrase.moras" :key="i">
              <input
                type="radio"
                :name="`${group}-${index}`"
                :value="i + 1"
                :checked="phrase.accent === i + 1"
                @change="choose(index, i + 1)"
              >
              {{ mora }}
            </label>
            <span v-if="phrase.isInterrogative">？</span>
            <span v-if="phrase.pause">{{ phrase.pause }}</span>
            <button :disabled="phrase.accent === phrase.initialAccent" @click="choose(index, phrase.initialAccent)">
              {{ index + 1 }}句目を初期化
            </button>
          </div>
        </fieldset>
      </div>
    </template>
  </section>
</template>

<style scoped>
section, .phrases, .moras {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

section {
  margin: 12px 18px;
  font-size: 14px;
}

.phrases { width: 100%; }

fieldset {
  min-width: 0;
  margin: 0;
  padding: 8px;
  background: white;
  border: 1px solid #ced9d1;
  border-radius: 5px;
  overflow-wrap: anywhere;
}

label {
  display: grid;
  justify-items: center;
  padding: 4px;
  border-radius: 4px;
  cursor: pointer;
}

label:has(:checked) { background: #d2edcf; }
input { accent-color: #247338; }

button {
  width: auto;
  padding: 0 10px;
  font-size: inherit;
}

button:disabled {
  opacity: 0.55;
  cursor: default;
}
</style>
