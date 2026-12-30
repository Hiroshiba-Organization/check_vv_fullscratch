<script setup lang="ts">
import { computed, nextTick, shallowRef, useId, watch } from "vue";
import { boundaryEditingEnabled } from "../service/talkBoundary";
import type { TalkAccentPhrase } from "../service/talkEngine";
import { hasMoraEdits } from "../service/talkMora";
import { editBoundary, type BoundaryChange } from "./accentBoundary";
import type { EditedAccent, TalkLine } from "./editingData";
import TalkMoraPanel from "./TalkMoraPanel.vue";

const props = defineProps<{ line: TalkLine; lineNumber: number; canLoad: boolean }>();
const emit = defineEmits<{
  load: [receive: (phrases: TalkAccentPhrase[]) => void];
  change: [accents?: EditedAccent[], group?: string];
}>();

// 確認だけの読みはこの行を表示している間だけ保持し、保存や取り消しの対象から外す。
const preview = shallowRef<EditedAccent[]>([]);
watch([() => props.line.text, () => props.line.styleId], () => { preview.value = []; });
const phrases = computed(() => props.line.accents ?? preview.value);
const hasTuning = computed(() => props.line.accents?.some(hasMoraEdits));
const enableBoundaries = boundaryEditingEnabled();
const canEditBoundaries = computed(() => enableBoundaries && phrases.value.every(phrase => phrase.moraData));
const hasBoundaries = computed(() => phrases.value.some(phrase => phrase.sourceEnds));
const panel = shallowRef<HTMLElement>();
const group = useId();

function load() {
  emit("load", result => {
    preview.value = result.map<EditedAccent>(phrase => ({
      ...phrase, initialAccent: phrase.accent, autoAccent: phrase.moraData ? true : undefined,
    }));
    if (props.line.accents) emit("change", undefined);
  });
}

function selectedAccent(phrase: EditedAccent) {
  // 取得直後は矢印キーで取得位置から移動できる。保存済みの自動位置は今のエンジンに任せる。
  return props.line.accents && phrase.autoAccent ? "auto" : phrase.accent;
}

function choose(index: number, accent: number | "auto") {
  const phrase = phrases.value[index];
  tune(index, accent === "auto"
    ? { ...phrase, accent: phrase.initialAccent, autoAccent: true }
    : { ...phrase, accent, autoAccent: undefined });
}

function resetAccents() {
  if (!hasBoundaries.value && !hasTuning.value) return emit("change", undefined);
  const original = hasBoundaries.value ? editBoundary(phrases.value, { action: "reset" }) : phrases.value;
  commit(original.map<EditedAccent>(phrase => ({ ...phrase, accent: phrase.initialAccent, autoAccent: true })));
}

async function changeBoundary(change: BoundaryChange) {
  const next = editBoundary(phrases.value, change);
  if (next === phrases.value) return;
  commit(next);
  // 押したボタンがなくなっても、編集した句で矢印キーによる操作を続けられるようにする。
  await nextTick();
  const index = change.action === "reset" ? 0 : change.index;
  panel.value?.querySelectorAll("fieldset")[index]?.querySelector<HTMLInputElement>('input[type="radio"]:checked')?.focus();
}

function tune(index: number, edited: EditedAccent, group?: string) {
  const next = phrases.value.map((phrase, i) => i === index ? edited : phrase);
  commit(next, group && `${index}:${group}`);
}

function commit(next: EditedAccent[], group?: string) {
  if (next.every(phrase => phrase.autoAccent && !hasMoraEdits(phrase))) {
    preview.value = next;
    emit("change", undefined);
  } else {
    emit("change", next, group);
  }
}
</script>

<template>
  <section :aria-label="`${lineNumber}行目のアクセント`">
    <button :disabled="!canLoad" @click="load">
      {{ line.accents ? "再取得して初期化" : "アクセント句を取得" }}
    </button>
    <template v-if="phrases.length">
      <button :disabled="!line.accents?.some(phrase => !phrase.autoAccent)" @click="resetAccents">
        アクセントを初期化
      </button>
      <button v-if="canEditBoundaries && hasBoundaries" @click="changeBoundary({ action: 'reset' })">
        区切りを初期化
      </button>
      <span v-if="enableBoundaries && !canEditBoundaries">区切りの編集にはアクセント句の再取得が必要です。</span>
      <span v-if="hasTuning">再取得すると高さ・長さの指定も解除されます。</span>
      <span v-if="line.accents?.some(phrase => !phrase.moraData)">高さ・長さを調整するにはアクセント句を再取得してください。</span>
      <div ref="panel" class="phrases">
        <fieldset v-for="(phrase, index) in phrases" :key="index">
          <legend>{{ index + 1 }}句目</legend>
          <div class="moras">
            <template v-for="(mora, i) in phrase.moras" :key="i">
              <label>
                <input
                  type="radio"
                  :name="`${group}-${index}`"
                  :value="i + 1"
                  :checked="selectedAccent(phrase) === i + 1"
                  @change="choose(index, i + 1)"
                >
                {{ mora }}
              </label>
              <button
                v-if="canEditBoundaries && i + 1 < phrase.moras.length"
                :aria-label="`${index + 1}句目の${i + 1}モーラ目の後で分割`"
                @click="changeBoundary({ action: 'split', index, after: i + 1 })"
              >
                分割
              </button>
            </template>
            <span v-if="phrase.isInterrogative">？</span>
            <span v-if="phrase.pause">{{ phrase.pause }}</span>
            <button
              v-if="canEditBoundaries && index + 1 < phrases.length"
              :aria-label="`${index + 1}句目を次の句と結合`"
              :disabled="!!phrase.pause || phrase.isInterrogative"
              @click="changeBoundary({ action: 'join', index })"
            >
              次の句と結合
            </button>
            <label v-if="line.accents && !phrase.sourceEnds && (hasTuning || hasBoundaries || phrase.autoAccent)">
              <input
                type="radio"
                :name="`${group}-${index}`"
                value="auto"
                :checked="selectedAccent(phrase) === 'auto'"
                @change="choose(index, 'auto')"
              >
              自動（取得時は{{ phrase.initialAccent }}モーラ目）
            </label>
            <button :disabled="selectedAccent(phrase) === phrase.initialAccent" @click="choose(index, phrase.initialAccent)">
              {{ index + 1 }}句目を初期化
            </button>
          </div>
          <TalkMoraPanel
            v-if="phrase.moraData"
            :phrase="phrase"
            :number="index + 1"
            @change="(edited, group) => tune(index, edited, group)"
          />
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
