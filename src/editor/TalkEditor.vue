<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onDeactivated, onUnmounted, reactive, ref } from "vue";
import { Label } from "reka-ui";
import { installAddLineShortcut, TalkShortcuts } from "./talkShortcuts";
import { useHistoryShortcuts } from "./useHistoryShortcuts";
import { createTalkText, exceedsImportLimit, prepareTalkPaste, readTalkText, type TalkFileFormat } from "./talkText";
import { createTalkEngine, type TalkAdjustments, type TalkEngine } from "../service/talkEngine";
import { downloadBlob } from "./downloadBlob";
import TalkAccentPanel from "./TalkAccentPanel.vue";
import TalkParameterPanel from "./TalkParameterPanel.vue";
import TalkTextInput from "./TalkTextInput.vue";
import { useEditHistory } from "./useEditHistory";
import { useTalkLineDrag } from "./useTalkLineDrag";
import { useTalkVoice } from "./useTalkVoice";
import { newLines, type TalkLine } from "./editingData";

const props = defineProps<{ engine?: TalkEngine }>();
const emit = defineEmits<{ edited: [] }>();
const engine = props.engine ?? createTalkEngine();
const { styles, active, playing, message, connect, getAccents, speak, playFrom, exportAll, stop } = useTalkVoice(engine);

const lines = defineModel<TalkLine[]>({ default: () => reactive(newLines()) });
let nextId = lines.value.length;
const selected = ref(0);
const selectedLine = computed(() => lines.value[selected.value]);
const styleId = computed({
  get: () => selectedLine.value.styleId ?? styles.value[0]?.id,
  set(id: number) {
    if (selectedLine.value.styleId !== id) replaceLine(selected.value, { ...selectedLine.value, styleId: id });
  },
});

function selectLine(index: number) {
  if (selected.value !== index) {
    endGroup();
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

function togglePlayback(continuous: boolean) {
  if (playing.value) return stop();
  if (!styles.value.length) return;
  if (continuous) {
    if (canPlayFrom.value) playFrom(lines.value, selected.value);
  } else if (canSpeak.value) synthesize(false);
}

function adjust(values?: TalkAdjustments, key?: keyof TalkAdjustments) {
  const line = selectedLine.value;
  if (key && line.adjustments?.[key] === values?.[key]) return;
  replaceLine(selected.value, { ...line, adjustments: values }, key && `${line.id}:${key}`);
}

function adjustAccents(accents?: TalkLine["accents"], group?: string) {
  const line = selectedLine.value;
  replaceLine(selected.value, { ...line, accents }, group && `${line.id}:mora:${group}`);
}

const reading = ref<TalkFileFormat>();
const fileMessage = ref("");
const getVoiceCatalog = import.meta.env.VITE_ENABLE_VVPROJ_VOICE === "true" ? engine.getVoiceCatalog?.bind(engine) : undefined;
const canImportVoice = computed(() => !!getVoiceCatalog && styles.value.length > 0);
let editRevision = 0;
let voiceRequest: AbortController | undefined;

function invalidateRead() {
  editRevision++;
  voiceRequest?.abort();
}

function markEdited() {
  cancelDrag();
  invalidateRead();
  beforeInput = undefined;
  emit("edited");
  stop();
}

// 編集データ全体を開いた後に、古い台本の読み込み結果を反映しない。
onBeforeUnmount(invalidateRead);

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
  input.accept = format === "text" ? ".txt,text/plain" : ".vvproj";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file) loadText(file, format);
  };
  input.click();
}

async function loadText(file: File, format: TalkFileFormat) {
  const revision = editRevision;
  const request = format === "vvproj-voice" ? new AbortController() : undefined;
  voiceRequest = request;
  reading.value = format;
  fileMessage.value = "";
  try {
    const imported = await readTalkText(file, format, request && getVoiceCatalog ? {
      connected: styles.value, load: () => getVoiceCatalog(request.signal),
    } : undefined);
    voiceRequest = undefined;
    if (request?.signal.aborted) return;
    if (revision !== editRevision) {
      fileMessage.value = "読み込み中に編集されたため、台本の置き換えを中止しました。";
      return;
    }
    const first = lines.value[0];
    const hasContent = lines.value.length > 1 || first.text !== "" ||
      first.styleId !== undefined || first.adjustments !== undefined;
    if (hasContent && !window.confirm("現在の台本を選択したファイルの内容で置き換えますか？")) return;
    markEdited();
    clear();
    lines.value.splice(0, lines.value.length, ...imported.map(line => ({ ...line, id: nextId++ })));
    await focusLine({ index: 0 });
  } catch (error) {
    fileMessage.value = error instanceof Error ? error.message : "台本を読み込めませんでした。";
  } finally {
    if (request?.signal.aborted) fileMessage.value = "編集または画面の切り替えにより、取り込みを中止しました。";
    voiceRequest?.abort();
    voiceRequest = undefined;
    reading.value = undefined;
  }
}

type Position = { index: number; row?: boolean; start?: number; end?: number; direction?: "forward" | "backward" | "none" };
type LineState = { index: number; lines: TalkLine[]; position: Position };
const list = ref<HTMLOListElement>();
let beforeInput: Position | undefined;

function field(index: number) {
  const line = lines.value[index];
  if (line) return list.value?.querySelector<HTMLInputElement>(`#line-${line.id}`);
}

function position(index = selected.value): Position {
  const input = field(index);
  return {
    index, start: input?.selectionStart ?? undefined, end: input?.selectionEnd ?? undefined,
    direction: input?.selectionDirection ?? undefined,
  };
}

async function focusLine({ index, row, start, end, direction }: Position) {
  selectLine(index);
  await nextTick();
  const input = field(index);
  if (row) input?.closest("li")?.focus();
  else input?.focus();
  if (start !== undefined && end !== undefined) input?.setSelectionRange(start, end, direction);
}

function apply(from: LineState, to: LineState) {
  markEdited();
  lines.value.splice(to.index, from.lines.length, ...to.lines);
}

const { record, clear, endGroup, canUndo, canRedo, undo, redo } = useEditHistory<LineState>((from, to) => {
  apply(from, to);
  focusLine(to.position);
});

function edit(from: LineState, to: LineState, group?: string) {
  record(from, to, group);
  apply(from, to);
  if (from.lines.length !== to.lines.length || from.lines[0]?.id !== to.lines[0]?.id) return focusLine(to.position);
}

function replaceLine(index: number, line: TalkLine, group?: string, prior = position(), next = prior) {
  edit({ index, lines: [lines.value[index]], position: prior }, { index, lines: [line], position: next }, group);
}

function startComposition(index: number) {
  composing.value = true;
  endGroup();
  markEdited();
  beforeInput = position(index);
}

function changeText(index: number, text: string) {
  const prior = beforeInput ?? { index };
  beforeInput = undefined;
  const line = lines.value[index];
  if (line.text === text) return;
  replaceLine(index, { ...line, text, accents: undefined }, `${line.id}:text`, prior, position(index));
}

function onPaste(event: ClipboardEvent, index: number) {
  if (composing.value || event.defaultPrevented || !event.clipboardData) return;
  const result = prepareTalkPaste(event.clipboardData.getData("text/plain"), lines.value, index);
  if (!result) return;
  event.preventDefault();
  if (result.error !== undefined) {
    fileMessage.value = result.error;
    return;
  }
  fileMessage.value = "";
  const { pasted, replaceEmpty, start } = result;
  const line = lines.value[index];
  const added = pasted.map((text, offset) => replaceEmpty && offset === 0
    ? { id: line.id, text, styleId: line.styleId, adjustments: line.adjustments }
    : { id: nextId++, text, styleId: line.styleId });
  const end = pasted[pasted.length - 1].length;
  edit(
    { index: start, lines: replaceEmpty ? [line] : [], position: position(index) },
    { index: start, lines: added, position: { index: start + added.length - 1, start: end, end } },
  );
}

function movePosition() {
  return {
    ...position(),
    lineId: selectedLine.value.id,
    row: document.activeElement === field(selected.value)?.closest("li"),
  };
}

function moveLine(from: number, to: number, prior = movePosition()) {
  if (from === to || to < 0 || to >= lines.value.length) return;
  const index = Math.min(from, to);
  const before = lines.value.slice(index, Math.max(from, to) + 1);
  const after = before.slice();
  const [moved] = after.splice(from - index, 1);
  after.splice(to - index, 0, moved);

  const selectedOffset = after.findIndex(line => line.id === prior.lineId);
  const next = selectedOffset < 0 ? prior : { ...prior, index: index + selectedOffset };
  edit({ index, lines: before, position: prior }, { index, lines: after, position: next });
}

const { pressHandle, startDrag, startTextDrag, dragOver, dragLeave, dragClass, cancelDrag, endDrag, dropLine } =
  useTalkLineDrag(movePosition, focusLine, moveLine);

function addAfter(index: number, content: Omit<TalkLine, "id"> = { text: "" }) {
  const next = index + 1;
  return edit(
    { index: next, lines: [], position: position() },
    { index: next, lines: [{ ...content, id: nextId++ }], position: { index: next } },
  );
}

function duplicateAfter(index: number) {
  const { text, styleId, adjustments, accents } = lines.value[index];
  return addAfter(index, {
    text, styleId, adjustments: adjustments && { ...adjustments },
    accents: accents?.map(phrase => ({
      ...phrase, moras: [...phrase.moras], moraData: phrase.moraData?.map(mora => ({ ...mora })),
    })),
  });
}

function remove(index: number) {
  const line = lines.value.length === 1 ? { id: nextId++, text: "" } : undefined;
  // 残る入力欄は同じ DOM 要素を使うので、やり直すときの選択範囲も記録する。
  let next: Position = { index: 0 };
  if (!line) {
    next = index === lines.value.length - 1 ? position(index - 1) : { ...position(index + 1), index };
  }
  return edit(
    { index, lines: [lines.value[index]], position: position() },
    { index, lines: line ? [line] : [], position: next },
  );
}

const isMac = navigator.platform.startsWith("Mac");
const shortcuts = new TalkShortcuts();
onUnmounted(installAddLineShortcut(shortcuts, addAfter, duplicateAfter, isMac));
onUnmounted(shortcuts.register({ key: "Delete", shiftKey: true }, remove));
const { editor, composing, onHistoryKeydown, onHistoryInput } = useHistoryShortcuts(undo, redo);

const rowShortcuts = new TalkShortcuts();
for (const bindings of [shortcuts, rowShortcuts]) {
  onUnmounted(bindings.registerAll([
    [{ key: "ArrowUp", altKey: true }, index => moveLine(index, index - 1)],
    [{ key: "ArrowDown", altKey: true }, index => moveLine(index, index + 1)],
  ]));
}
onUnmounted(shortcuts.register("Escape", index => field(index)?.closest("li")?.focus()));
onUnmounted(rowShortcuts.registerAll([
  ["Enter", index => focusLine(position(index))],
  ["e", index => {
    if (index === selected.value && styles.value.length && canSpeak.value) synthesize(true);
  }],
  [" ", () => togglePlayback(false)],
  [{ key: " ", shiftKey: true }, () => togglePlayback(true)],
]));

onDeactivated(() => {
  voiceRequest?.abort();
  beforeInput = undefined;
  endGroup();
});

function onKeydown(event: KeyboardEvent, index: number, bindings = shortcuts) {
  // 変換確定時に isComposing が先に false になる環境もある。
  if (composing.value || event.isComposing || event.keyCode === 229 || event.defaultPrevented) return;
  const action = bindings.get(event);
  if (!action) return;
  // 選択範囲があれば Shift+Delete は入力欄の切り取りに任せる。
  const input = event.currentTarget;
  if (action === remove && !event.repeat && input instanceof HTMLInputElement &&
      input.selectionStart !== input.selectionEnd) return;
  event.preventDefault();
  if (!event.repeat) action(index);
}

function onBeforeInput(event: InputEvent, index: number) {
  if (composing.value || event.isComposing || event.defaultPrevented) return;
  beforeInput = position(index);
}
</script>

<template>
  <main ref="editor" @keydown.capture="onHistoryKeydown" @beforeinput.capture="onHistoryInput" @focusout="endGroup">
    <header>
      <h1>トーク</h1>
      <span aria-live="polite">{{ lines.length }} 行</span>
      <div class="history">
        <button :disabled="composing || !canUndo" @click="undo">元に戻す</button>
        <button :disabled="composing || !canRedo" @click="redo">やり直す</button>
      </div>
      <div class="text-files">
        <button :disabled="!!reading" @click="chooseText('text')">
          {{ reading === "text" ? "読み込み中…" : "テキスト読み込み" }}
        </button>
        <button @click="saveText">テキスト書き出し</button>
        <button :disabled="!!reading" aria-describedby="project-scope" @click="chooseText('vvproj')">
          {{ reading === "vvproj" ? "取り込み中…" : ".vvproj から文章のみ取り込み" }}
        </button>
        <button :disabled="!!reading" aria-describedby="project-scope" @click="chooseText('vvproj-values')">
          {{ reading === "vvproj-values" ? "取り込み中…" : ".vvproj から文章と調整値を取り込み" }}
        </button>
        <button
          v-if="canImportVoice"
          :disabled="!!reading" aria-describedby="project-scope" @click="chooseText('vvproj-voice')"
        >
          {{ reading === "vvproj-voice" ? "取り込み中…" : ".vvproj から文章・調整値・話者を取り込み" }}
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
    <TalkAccentPanel
      v-if="styles.length && getAccents"
      :key="selectedLine.id"
      :line="selectedLine"
      :line-number="targetNumber"
      :can-load="canSpeak"
      @load="getAccents?.(selectedLine, $event)"
      @change="adjustAccents"
    />
    <p>
      Enter で次の行を追加できます。行番号のドラッグか Alt＋↑／↓ で並べ替えられます。入力内容は自動保存されません。
      <span v-if="canImportVoice" id="project-scope">
        話者を含める場合は全行の配役を接続先と照合します。アクセント・モーラの調整・ソングは取り込みません。
      </span>
      <span v-else id="project-scope">.vvproj から話者・アクセント・モーラの調整・ソングは取り込みません。</span>
    </p>
    <p v-if="fileMessage" role="alert">{{ fileMessage }}</p>
    <div :class="{ connected: styles.length }">
      <TalkParameterPanel
        v-if="styles.length"
        :line-id="selectedLine.id"
        :line-number="targetNumber"
        :values="selectedLine.adjustments"
        @adjust="adjust"
      />
      <ol ref="list" @dragover.self.prevent @drop.self.prevent="endDrag" @dragend="endDrag">
        <li
          v-for="(line, index) in lines"
          :key="line.id"
          :class="dragClass(index)"
          :aria-current="styles.length && index === selected ? true : undefined"
          tabindex="-1"
          aria-keyshortcuts="Enter E Space Shift+Space Alt+ArrowUp Alt+ArrowDown"
          @focus.self="selectLine(index)"
          @keydown.self="onKeydown($event, index, rowShortcuts)"
          @dragover="dragOver($event, index)"
          @dragleave="dragLeave(index)"
          @drop="dropLine($event, index)"
        >
          <!-- 押下時のフォーカスを行番号で受け、ドラッグ開始前に親の行が選択されるのを防ぐ。 -->
          <Label
            :for="`line-${line.id}`"
            tabindex="-1"
            draggable="true"
            title="ドラッグで行を移動"
            @pointerdown="pressHandle($event, composing)"
            @click="cancelDrag"
            @dragstart.self="startDrag($event, index, composing)"
          >{{ index + 1 }}<span>行目</span></Label>
          <TalkTextInput
            :id="`line-${line.id}`"
            aria-keyshortcuts="Escape Alt+ArrowUp Alt+ArrowDown"
            :model-value="line.text"
            @update:model-value="changeText(index, $event)"
            @beforeinput="onBeforeInput($event, index)"
            @paste="onPaste($event, index)"
            @dragstart="startTextDrag"
            @compositionstart="startComposition(index)"
            @compositionend="composing = false"
            @change="composing = false"
            @focus="selectLine(index)"
            @keydown="onKeydown($event, index)"
          />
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

.history, .text-files {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.text-files {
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

.history button:disabled, .voice button:disabled {
  opacity: 0.55;
  cursor: default;
}

li[aria-current] { border-left-color: #58b740; }
li:focus-visible { outline: 2px solid #247338; }
li.drop-before { box-shadow: 0 -3px #247338; }
li.drop-after { box-shadow: 0 3px #247338; }

li label {
  cursor: grab;
  user-select: none;
  padding: 6px 0;
  border-radius: 4px;
}

li label:hover { background: #edf3ee; }
li label:active { cursor: grabbing; }

.history button, .text-files button, .voice button {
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
