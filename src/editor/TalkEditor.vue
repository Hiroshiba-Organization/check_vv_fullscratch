<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onUnmounted, reactive, ref } from "vue";
import { Label } from "reka-ui";
import { installAddLineShortcut, TalkShortcuts } from "./talkShortcuts";
import { createTalkText, exceedsImportLimit, readTalkText, type TalkFileFormat } from "./talkText";
import { createTalkEngine, type TalkAdjustments, type TalkEngine } from "../service/talkEngine";
import { downloadBlob } from "./downloadBlob";
import TalkParameterPanel from "./TalkParameterPanel.vue";
import { useTalkVoice } from "./useTalkVoice";
import { newLines, type TalkLine } from "./editingData";

const props = defineProps<{ engine?: TalkEngine }>();
const emit = defineEmits<{ edited: [] }>();
const { styles, active, message, connect, speak, playFrom, exportAll, stop } =
  useTalkVoice(props.engine ?? createTalkEngine());

const lines = defineModel<TalkLine[]>({ default: () => reactive(newLines()) });
let nextId = lines.value.length;
const selected = ref(0);
const selectedLine = computed(() => lines.value[selected.value]);
const styleId = computed({
  get: () => selectedLine.value.styleId ?? styles.value[0]?.id,
  set(id: number) {
    markEdited();
    selectedLine.value.styleId = id;
  },
});

function selectLine(index: number) {
  if (selected.value !== index) {
    stop();
    selected.value = index;
  }
}

const targetNumber = computed({
  get: () => selected.value + 1,
  set: (lineNumber: number) => selectLine(lineNumber - 1),
});

const availableIds = computed(() => new Set(styles.value.map(style => style.id)));
function unavailable(line: TalkLine) {
  return line.styleId !== undefined && !availableIds.value.has(line.styleId);
}
const missing = computed(() => lines.value.findIndex(unavailable));
const canSpeak = computed(() => !active.value && !unavailable(selectedLine.value) && !!selectedLine.value.text.trim());

function canReadFrom(start: number) {
  if (active.value) return false;
  let hasText = false;
  for (let index = start; index < lines.value.length; index++) {
    const line = lines.value[index];
    if (!line.text.trim()) continue;
    if (unavailable(line)) return false;
    hasText = true;
  }
  return hasText;
}
const canPlayFrom = computed(() => canReadFrom(selected.value));
const canExportAll = computed(() => canReadFrom(0));

function synthesize(download: boolean) {
  const filename = download ? `${selected.value + 1}行目.wav` : undefined;
  return speak(selectedLine.value, filename);
}

function adjust(values?: TalkAdjustments) {
  markEdited();
  selectedLine.value.adjustments = values;
}

const reading = ref<TalkFileFormat>();
const fileMessage = ref("");
let editRevision = 0;

function markEdited() {
  editRevision++;
  emit("edited");
  stop();
}

// 編集データ全体を開いた後に、古い台本の読み込み結果を反映しない。
onBeforeUnmount(() => { editRevision++; });

function saveText() {
  const file = createTalkText(lines.value.map(line => line.text));
  fileMessage.value = exceedsImportLimit(file, lines.value.length)
    ? "書き出した台本は読み込み上限（1 MiB・1000 行）を超えています。"
    : "";
  downloadBlob(file, "台本.txt");
}

function chooseText(format: TalkFileFormat) {
  const input = document.createElement("input");
  input.type = "file";
  input.accept = format === "vvproj" ? ".vvproj" : ".txt,text/plain";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) loadText(file, format);
  };
  input.click();
}

async function loadText(file: File, format: TalkFileFormat) {
  const revision = editRevision;
  reading.value = format;
  fileMessage.value = "";
  try {
    const texts = await readTalkText(file, format);
    if (revision !== editRevision) {
      fileMessage.value = "読み込み中に編集されたため、台本の置き換えを中止しました。";
      return;
    }
    const first = lines.value[0];
    const hasContent = lines.value.length > 1 || first.text !== "" ||
      first.styleId !== undefined || first.adjustments !== undefined;
    if (hasContent && !window.confirm("現在の台本を選択したファイルの内容で置き換えますか？")) return;
    markEdited();
    lines.value.splice(0, lines.value.length, ...texts.map(text => ({ id: nextId++, text })));
    await focusLine(0);
  } catch (error) {
    fileMessage.value = error instanceof Error ? error.message : "台本を読み込めませんでした。";
  } finally {
    reading.value = undefined;
  }
}

async function focusLine(index: number) {
  selectLine(index);
  await nextTick();
  document.getElementById(`line-${lines.value[index].id}`)?.focus();
}

function addAfter(index: number, content: Omit<TalkLine, "id"> = { text: "" }) {
  markEdited();
  lines.value.splice(index + 1, 0, { ...content, id: nextId++ });
  return focusLine(index + 1);
}

function duplicateAfter(index: number) {
  const { text, styleId, adjustments } = lines.value[index];
  return addAfter(index, { text, styleId, adjustments: adjustments && { ...adjustments } });
}

function remove(index: number) {
  markEdited();
  if (lines.value.length === 1) {
    lines.value[0] = { id: nextId++, text: "" };
  } else {
    lines.value.splice(index, 1);
  }
  return focusLine(Math.min(index, lines.value.length - 1));
}

const shortcuts = new TalkShortcuts();
onUnmounted(installAddLineShortcut(shortcuts, addAfter, duplicateAfter, navigator.platform.startsWith("Mac")));

function onKeydown(event: KeyboardEvent, index: number) {
  // 変換確定時に isComposing が先に false になる環境もある。
  if (event.isComposing || event.keyCode === 229) return;
  const action = shortcuts.get(event);
  if (!action) return;
  event.preventDefault();
  if (!event.repeat) action(index);
}
</script>

<template>
  <main>
    <header>
      <h1>トーク</h1>
      <span aria-live="polite">{{ lines.length }} 行</span>
      <div class="text-files">
        <button :disabled="!!reading" @click="chooseText('text')">
          {{ reading === "text" ? "読み込み中…" : "テキスト読み込み" }}
        </button>
        <button @click="saveText">テキスト書き出し</button>
        <button :disabled="!!reading" aria-describedby="project-scope" @click="chooseText('vvproj')">
          {{ reading === "vvproj" ? "取り込み中…" : ".vvproj から文章のみ取り込み" }}
        </button>
      </div>
    </header>
    <section class="voice" aria-label="トークの音声">
      <button v-if="!styles.length" :disabled="!!active" @click="connect">エンジンに接続</button>
      <template v-else>
        <Label for="talk-target">対象行</Label>
        <select id="talk-target" v-model="targetNumber">
          <option v-for="(line, index) in lines" :key="line.id" :value="index + 1">
            {{ index + 1 }}行目
          </option>
        </select>
        <select v-model="styleId" aria-label="話者とスタイル">
          <option v-if="unavailable(selectedLine)" disabled :value="styleId">使用不可（ID {{ styleId }}）</option>
          <option v-for="style in styles" :key="style.id" :value="style.id">
            {{ style.speakerName }}（{{ style.styleName }}）
          </option>
        </select>
        <span v-if="missing >= 0" role="alert">
          {{ missing + 1 }}行目のスタイルは使用できません。選び直してください。
        </span>
        <button :disabled="!canSpeak" @click="synthesize(false)">再生</button>
        <button :disabled="!canPlayFrom" @click="playFrom(lines, selected)">連続再生</button>
        <button :disabled="!canSpeak" @click="synthesize(true)">WAV 書き出し</button>
        <button :disabled="!canExportAll" @click="exportAll(lines)">全行を WAV に書き出す</button>
      </template>
      <button v-if="active" @click="stop">停止</button>
      <span role="status">{{ message }}</span>
    </section>
    <p>
      Enter で次の行を追加できます。入力内容は自動保存されません。
      <span id="project-scope">.vvproj から話者・調声・ソングは取り込みません。</span>
    </p>
    <p v-if="fileMessage" role="alert">{{ fileMessage }}</p>
    <div :class="{ connected: styles.length }">
      <TalkParameterPanel
        v-if="styles.length"
        :line-number="targetNumber"
        :values="selectedLine.adjustments"
        @adjust="adjust"
      />
      <ol @input="markEdited" @compositionstart="markEdited">
        <li v-for="(line, index) in lines" :key="line.id" :aria-current="styles.length && index === selected ? true : undefined">
          <Label :for="`line-${line.id}`">{{ index + 1 }}<span>行目</span></Label>
          <input
            :id="`line-${line.id}`"
            v-model="line.text"
            placeholder="文章を入力"
            @focus="selectLine(index)"
            @keydown="onKeydown($event, index)"
          >
          <button :aria-label="`${index + 1}行目の後に追加`" title="この行の後に追加" @click="addAfter(index)">＋</button>
          <button :aria-label="`${index + 1}行目を削除`" title="この行を削除" @click="remove(index)">−</button>
        </li>
      </ol>
    </div>
  </main>
</template>

<style scoped>
header {
  flex-wrap: wrap;
  row-gap: 0;
}

.text-files {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin: 6px 0 6px auto;
}

.voice {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  margin: 12px 18px;
  gap: 8px;
  font-size: 14px;
}

.voice select {
  max-width: 100%;
  font: inherit;
  color: inherit;
  padding: 6px;
}

.voice button:disabled {
  opacity: 0.55;
  cursor: default;
}

li[aria-current] { border-left-color: #58b740; }

.text-files button, .voice button {
  width: auto;
  padding: 0 10px;
  font-size: 14px;
}

@media (min-width: 46rem) {
  .connected {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 16rem;
    align-items: start;
  }

  .connected ol {
    grid-area: 1 / 1;
  }
}
</style>
