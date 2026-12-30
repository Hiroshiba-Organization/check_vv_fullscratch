<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onDeactivated, onMounted, reactive, ref, toRefs, type Ref } from "vue";
import { Label } from "reka-ui";
import { createSongEngine, type SongEngine, type SongNote } from "../service/songEngine";
import { initialRange, maxOctave, minOctave, octaveRow, octaveSize, pitches, rowInRange } from "../service/songPitch";
import { useSongVoice } from "./useSongVoice";
import { useSongImport } from "./useSongImport";
import { useEditHistory } from "./useEditHistory";
import { useHistoryShortcuts } from "./useHistoryShortcuts";
import { copyNote, pastedNote } from "./songClipboard";
import { maxMeasures, newSong, stepsPerMeasure, type SongData } from "./editingData";

const song = defineModel<SongData>({ default: () => reactive(newSong()) });
const { notes, tempo: songTempo } = toRefs(song.value);
const selected = ref<SongNote>();
const message = ref("");
const roll = ref<HTMLTableElement>();
const cursor = ref({ row: octaveRow(initialRange.low), step: 1 });
const pitchRange = computed(() => song.value.pitchRange ?? initialRange);
const octave = ref(initialRange.low);
const visibleRange = computed(() => ({ low: octave.value, high: octave.value + 1 }));
const visibleRows = computed(() => Array.from({ length: octaveSize + 1 }, (_, i) => {
  const row = octaveRow(visibleRange.value.high) + i;
  return { row, pitch: pitches[row] };
}));
const measures = computed(() => song.value.measures ?? 1);
const totalSteps = computed(() => measures.value * stepsPerMeasure);
const currentMeasure = computed(() => Math.ceil(cursor.value.step / stepsPerMeasure));
const firstStep = computed(() => measureStart(currentMeasure.value));
const visibleSteps = computed(() => Array.from({ length: stepsPerMeasure }, (_, i) => firstStep.value + i));
const lyricInput = ref<HTMLInputElement>();
const tempoInput = ref<HTMLInputElement>();

function measureStart(measure: number) {
  return (measure - 1) * stepsPerMeasure + 1;
}

function isVisible(note: SongNote) {
  return rowInRange(pitches.indexOf(note.pitch), visibleRange.value) &&
    note.start < firstStep.value + stepsPerMeasure && note.start + note.length > firstStep.value;
}

type LyricSelection = Parameters<HTMLInputElement["setSelectionRange"]>;
let beforeInput: LyricSelection | undefined;

function lyricSelection(): LyricSelection | undefined {
  const input = lyricInput.value;
  if (!input || input.selectionStart === null || input.selectionEnd === null) return;
  return [input.selectionStart, input.selectionEnd, input.selectionDirection ?? undefined];
}

function rememberLyricSelection(event: Event) {
  if (!composing.value && !event.defaultPrevented) beforeInput = lyricSelection();
}

const props = defineProps<{ engine?: SongEngine; checkImport?: (data: SongData) => void }>();
const {
  styles, teacherId: teacher, voiceId: voice, missingTeacher, missingVoice, active, status, guidance, connect, sing, stop,
} = useSongVoice(props.engine ?? createSongEngine(), song);

function copySong({ notes, tempo, teacherId, voiceId, measures, pitchRange }: SongData) {
  return {
    notes: notes.map(note => ({ ...note })), tempo, teacherId, voiceId, measures,
    pitchRange: pitchRange && { ...pitchRange },
  };
}

function snapshot(range?: LyricSelection) {
  return {
    data: copySong(song.value),
    selectedIndex: selected.value ? notes.value.indexOf(selected.value) : -1,
    cursor: { ...cursor.value },
    octave: octave.value,
    range,
  };
}

const { record, endGroup, canUndo, canRedo, undo, redo } = useEditHistory<ReturnType<typeof snapshot>>(async (_, to) => {
  const focused = document.activeElement;
  Object.assign(song.value, copySong(to.data));
  selected.value = notes.value[to.selectedIndex];
  cursor.value = { ...to.cursor };
  octave.value = to.octave;
  message.value = "";
  beforeInput = undefined;
  if (focused === tempoInput.value) return;
  if (focused === lyricInput.value && selected.value) {
    await nextTick();
    if (to.range) lyricInput.value?.setSelectionRange(...to.range);
    return;
  }
  focusCursor();
});
const { editor, composing, onHistoryKeydown, onHistoryInput } = useHistoryShortcuts(undo, redo);
const { reading, tracks, trackIndex, trackSelect, importError, chooseSong, cancelImport, importTrack } =
  useSongImport(song, composing, replaceSong, props.checkImport);

function replaceSong(data: SongData) {
  edit(() => {
    Object.assign(song.value, copySong(data));
    const first = notes.value[0];
    selected.value = first;
    setCursor(pitches.indexOf(first.pitch), first.start, initialRange.low);
  });
  message.value = "";
  focusCursor();
}

function endInput() {
  beforeInput = undefined;
  endGroup();
}
onDeactivated(endInput);

function startComposition() {
  composing.value = true;
  endGroup();
  stop();
}

function edit(change: () => void, group?: string) {
  const before = snapshot();
  change();
  record(before, snapshot(), group);
}

function setting(field: Ref<number | undefined, number>, group?: string) {
  return computed({
    get: () => field.value,
    set(value: number) {
      if (field.value !== value) edit(() => { field.value = value; }, group);
    },
  });
}

const tempo = setting(songTempo, "tempo");
const teacherId = setting(teacher);
const voiceId = setting(voice);
const lyric = computed({
  get: () => selected.value?.lyric,
  set(value: string) {
    const note = selected.value;
    const prior = beforeInput;
    beforeInput = undefined;
    if (!note || note.lyric === value) return;
    const before = snapshot(prior);
    note.lyric = value;
    record(before, snapshot(lyricSelection()), `lyric:${note.start}`);
  },
});
const noteLength = computed({
  get: () => selected.value?.length,
  set(value: number) {
    const note = selected.value;
    if (!note || note.length === value) return;
    edit(() => {
      note.length = value;
      if (!isVisible(note)) {
        cursor.value = { row: pitches.indexOf(note.pitch), step: note.start };
      }
    });
  },
});

// 小節をまたぐ音符も分割せず、曲の先頭から 1 始まりで数える。
const timeline = computed(() => {
  const slots = Array<SongNote | undefined>(totalSteps.value + 1);
  for (const note of notes.value) slots.fill(note, note.start, note.start + note.length);
  return slots;
});

function noteAt(pitch: string, step: number) {
  const note = timeline.value[step];
  return note?.pitch === pitch ? note : undefined;
}

const maxLength = computed(() => {
  const note = selected.value;
  if (!note) return 0;
  let end = note.start + note.length;
  while (end <= totalSteps.value && !timeline.value[end]) end++;
  return end - note.start;
});

function activate(row: number, step: number) {
  const pitch = pitches[row];
  const existing = timeline.value[step];
  if (existing && existing.pitch !== pitch) {
    message.value = `${existing.pitch} の音符と重なるため追加できません。`;
    return;
  }
  message.value = "";
  function select() {
    selected.value = timeline.value[step];
    cursor.value = { row, step };
  }
  if (existing) return select();
  edit(() => {
    notes.value.push({ pitch, start: step, length: 1, lyric: "" });
    select();
  });
}

function remove(note: SongNote) {
  edit(() => {
    notes.value.splice(notes.value.indexOf(note), 1);
    if (selected.value === note) selected.value = undefined;
  });
  message.value = "";
  focusCursor();
}

const moves = [
  { label: "1マス左へ", arrow: "←", rows: 0, steps: -1 },
  { label: "半音上げる", arrow: "↑", rows: -1, steps: 0 },
  { label: "半音下げる", arrow: "↓", rows: 1, steps: 0 },
  { label: "1マス右へ", arrow: "→", rows: 0, steps: 1 },
];

function placementError(row: number, start: number, length: number, moving?: SongNote) {
  if (!rowInRange(row, pitchRange.value)) {
    const { low, high } = pitchRange.value;
    return `音高の範囲（C${low}〜C${high}）を超えるため`;
  }
  const end = start + length;
  if (start < 1 || end > totalSteps.value + 1) return "ピアノロールの範囲を超えるため";
  if (timeline.value.slice(start, end).some(other => other && other !== moving)) return "他の音符と重なるため";
}

function moveNote(move: typeof moves[number]) {
  const note = selected.value;
  if (!note) return;
  const row = pitches.indexOf(note.pitch) + move.rows;
  const start = note.start + move.steps;
  const reason = placementError(row, start, note.length, note);
  if (reason) {
    message.value = reason + "移動できません。";
    return;
  }
  edit(() => {
    note.pitch = pitches[row];
    note.start = start;
    setCursor(row, start);
  });
  message.value = "";
}

function pasteNote(data: DataTransfer | null) {
  const note = pastedNote(data, cursor.value.step);
  if (!note) {
    message.value = "このエディタでコピーした 16 KiB 以下の音符を 1 つ貼り付けてください。";
    return;
  }
  const row = pitches.indexOf(note.pitch);
  const reason = placementError(row, note.start, note.length);
  if (reason) {
    message.value = reason + "貼り付けられません。";
    return;
  }
  try {
    props.checkImport?.({ ...song.value, notes: [...notes.value, note] });
  } catch (error) {
    message.value = error instanceof Error ? error.message : "音符を貼り付けられません。";
    return;
  }
  edit(() => {
    notes.value.push(note);
    selected.value = timeline.value[note.start];
    setCursor(row, note.start);
  });
  message.value = "";
  focusCursor();
}

function onClipboard(event: ClipboardEvent) {
  const focused = document.activeElement;
  if (!(focused instanceof HTMLButtonElement) || !roll.value?.contains(focused) ||
      composing.value || event.defaultPrevented || !event.cancelable || document.getSelection()?.isCollapsed === false) return;
  if (event.type === "paste") {
    event.preventDefault();
    pasteNote(event.clipboardData);
    return;
  }
  const note = selected.value;
  // スクリプトが生成した切り取りイベントでは OS のクリップボードが更新されない。
  if (!note || (event.type === "cut" && !event.isTrusted)) return;
  if (!copyNote(event.clipboardData, note)) {
    message.value = "音符を書き出せません。歌詞の長さ（音符全体で 16 KiB まで）とクリップボードを確認してください。";
    return;
  }
  event.preventDefault();
  if (event.type === "cut") remove(note);
  else message.value = "音符をコピーしました。";
}

// 文字入力欄以外ではフォーカス中のボタンや body に届く場合がある。
const clipboardEvents = ["copy", "cut", "paste"] as const;
onMounted(() => {
  for (const type of clipboardEvents) document.addEventListener(type, onClipboard);
});
onBeforeUnmount(() => {
  for (const type of clipboardEvents) document.removeEventListener(type, onClipboard);
});

async function focusCursor() {
  await nextTick();
  roll.value?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
}

function setCursor(row: number, step: number, target = octave.value) {
  while (row < octaveRow(target + 1)) target++;
  while (row > octaveRow(target)) target--;
  octave.value = target;
  cursor.value = { row, step };
}

function moveCursor(row: number, step: number, target = octave.value) {
  if (!rowInRange(row, pitchRange.value) || step < 1 || step > totalSteps.value) return;
  const previousMeasure = currentMeasure.value;
  const previousOctave = octave.value;
  setCursor(row, step, target);
  if (currentMeasure.value !== previousMeasure || octave.value !== previousOctave) {
    if (selected.value && !isVisible(selected.value)) selected.value = undefined;
    message.value = "";
  }
  focusCursor();
}

function showOctave(target: number) {
  if (target < pitchRange.value.low || target >= pitchRange.value.high) return;
  const row = cursor.value.row + (octave.value - target) * octaveSize;
  moveCursor(row, cursor.value.step, target);
}

function addOctave(direction: -1 | 1) {
  const { low, high } = pitchRange.value;
  const next = direction === 1 ? { low, high: high + 1 } : { low: low - 1, high };
  if (next.low < minOctave || next.high > maxOctave) return;
  edit(() => {
    song.value.pitchRange = next;
    showOctave(direction === 1 ? high : next.low);
  });
}

function showMeasure(measure: number) {
  moveCursor(cursor.value.row, measureStart(measure));
}

function addMeasure() {
  if (measures.value >= maxMeasures) return;
  edit(() => {
    song.value.measures = measures.value + 1;
    showMeasure(measures.value);
  });
}

function onKeydown(event: KeyboardEvent, row: number, step: number) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  switch (event.key) {
    case "ArrowLeft": step--; break;
    case "ArrowRight": step++; break;
    case "ArrowUp": row--; break;
    case "ArrowDown": row++; break;
    case "PageUp":
    case "PageDown":
      event.preventDefault();
      showOctave(octave.value + (event.key === "PageUp" ? 1 : -1));
      return;
    case "Delete": {
      const note = noteAt(pitches[row], step);
      if (note) remove(note);
      return;
    }
    default: return;
  }
  event.preventDefault();
  moveCursor(row, step);
}

function cellText(pitch: string, step: number) {
  const note = noteAt(pitch, step);
  if (!note) return "";
  if (note.start === step) return note.lyric || "♪";
  return step === firstStep.value ? `↪ ${note.lyric || "♪"}` : "";
}

function cellLabel(pitch: string, step: number) {
  const note = timeline.value[step];
  const content = note?.pitch === pitch
    ? `${note.start}マス目から${note.length}マス・${note.lyric || "歌詞なし"}`
    : note ? `他の音符あり（${note.pitch}）` : "空き";
  return `${pitch}・${step}マス目・${content}`;
}
</script>

<template>
  <main
    ref="editor"
    @keydown.capture="onHistoryKeydown"
    @beforeinput.capture="onHistoryInput"
    @focusout="endInput"
    @compositionstart="startComposition"
    @compositionend="composing = false"
    @change="composing = false"
  >
    <header>
      <h1>ソング</h1>
      <span aria-live="polite">{{ notes.length }} 音</span>
      <div class="history">
        <button :disabled="composing || !canUndo" @click="undo">元に戻す</button>
        <button :disabled="composing || !canRedo" @click="redo">やり直す</button>
      </div>
      <button :disabled="composing || reading" @click="chooseSong">.vvproj からソングを取り込み</button>
    </header>
    <div v-if="reading || tracks" class="song-import" role="group" aria-label="ソングの取り込み">
      <template v-if="tracks">
        <Label for="song-track">トラック</Label>
        <select id="song-track" ref="trackSelect" v-model="trackIndex" @change="importError = ''">
          <option v-for="(track, index) in tracks" :key="index" :value="index">
            {{ index + 1 }}. {{ track.name || "名前なし" }}（{{ track.count }} 音）
          </option>
        </select>
        <button @click="importTrack">選んだトラックを取り込む</button>
      </template>
      <span v-else>読み込み中…</span>
      <button @click="cancelImport">キャンセル</button>
      <span>音符・歌詞・テンポだけを取り込みます。歌い方・歌声・ミキサー設定や細かい調整は取り込みません。</span>
    </div>
    <p v-if="importError" role="alert">{{ importError }}</p>
    <section class="voice" aria-label="ソングの歌声">
      <button v-if="!styles" :disabled="!!active" @click="connect">エンジンに接続</button>
      <template v-else>
        <Label for="song-teacher">歌い方</Label>
        <select id="song-teacher" v-model="teacherId">
          <option v-if="missingTeacher" disabled :value="teacherId">使用不可（ID {{ teacherId }}）</option>
          <option v-for="style in styles.teachers" :key="style.id" :value="style.id">
            {{ style.speakerName }}（{{ style.styleName }}）
          </option>
        </select>
        <Label for="song-voice">歌声</Label>
        <select id="song-voice" v-model="voiceId">
          <option v-if="missingVoice" disabled :value="voiceId">使用不可（ID {{ voiceId }}）</option>
          <option v-for="style in styles.voices" :key="style.id" :value="style.id">
            {{ style.speakerName }}（{{ style.styleName }}）
          </option>
        </select>
      </template>
      <Label for="song-tempo">テンポ（BPM）</Label>
      <input
        id="song-tempo" ref="tempoInput" v-model.number="tempo"
        type="number" min="1" step="any" :disabled="!styles && !!active"
      >
      <template v-if="styles">
        <button :disabled="!!active || !!guidance" @click="sing(false)">再生</button>
        <button :disabled="!!active || !!guidance" @click="sing(true)">WAV 書き出し</button>
      </template>
      <button v-if="active" @click="stop">停止</button>
      <span aria-live="polite">{{ status || guidance }}</span>
    </section>
    <p>クリックまたは矢印キーと Enter で音符を追加・選択します。Delete で削除できます。入力内容は自動保存されません。</p>
    <div class="measures" role="group" aria-label="小節">
      <button :disabled="currentMeasure === 1" @click="showMeasure(currentMeasure - 1)">前の小節</button>
      <span aria-live="polite">{{ currentMeasure }} / {{ measures }} 小節（{{ cursor.step }} マス目）</span>
      <button :disabled="currentMeasure === measures" @click="showMeasure(currentMeasure + 1)">次の小節</button>
      <button :disabled="measures >= maxMeasures" @click="addMeasure">小節を追加</button>
      <span v-if="measures === maxMeasures">上限は {{ maxMeasures }} 小節です。</span>
    </div>
    <div class="range" role="group" aria-label="音域">
      <button :disabled="octave === pitchRange.low" @click="showOctave(octave - 1)">低い音域へ</button>
      <span aria-live="polite">
        表示 C{{ octave }}〜C{{ octave + 1 }}（全体 C{{ pitchRange.low }}〜C{{ pitchRange.high }}）
      </span>
      <button :disabled="octave + 1 === pitchRange.high" @click="showOctave(octave + 1)">高い音域へ</button>
      <button :disabled="pitchRange.low === minOctave" @click="addOctave(-1)">低音を広げる</button>
      <button :disabled="pitchRange.high === maxOctave" @click="addOctave(1)">高音を広げる</button>
    </div>
    <div class="roll">
      <table ref="roll" aria-label="ピアノロール">
        <thead>
          <tr>
            <th scope="col">音高</th>
            <th v-for="step in visibleSteps" :key="step" scope="col">{{ step }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="{ pitch, row } in visibleRows" :key="pitch" :class="{ black: pitch.includes('♯') }">
            <th scope="row">{{ pitch }}</th>
            <td v-for="step in visibleSteps" :key="step">
              <button
                :aria-label="cellLabel(pitch, step)"
                :tabindex="cursor.row === row && cursor.step === step ? 0 : -1"
                :class="{ note: noteAt(pitch, step), selected: selected && selected === noteAt(pitch, step) }"
                @focus="cursor = { row, step }"
                @keydown="onKeydown($event, row, step)"
                @click="activate(row, step)"
              >{{ cellText(pitch, step) }}</button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="properties">
      <template v-if="selected">
        <strong aria-live="polite" aria-atomic="true">{{ selected.pitch }}・{{ selected.start }}マス目</strong>
        <label>歌詞
          <input
            ref="lyricInput"
            v-model="lyric"
            type="text"
            @beforeinput="rememberLyricSelection"
            @compositionstart="rememberLyricSelection"
          >
        </label>
        <label>長さ
          <select v-model="noteLength">
            <option v-for="length in maxLength" :key="length" :value="length">{{ length }} マス</option>
          </select>
        </label>
        <div class="moves" role="group" aria-label="音符の移動">
          移動
          <button
            v-for="move in moves"
            :key="move.label"
            :aria-label="move.label"
            :title="move.label"
            @click="moveNote(move)"
          >{{ move.arrow }}</button>
        </div>
        <button class="remove" @click="selected && remove(selected)">音符を削除</button>
      </template>
      <span role="status">{{ message }}</span>
    </div>
  </main>
</template>

<style scoped>
header { flex-wrap: wrap; row-gap: 0; }
.history { display: flex; flex-wrap: wrap; gap: 8px; }

.roll {
  margin: 0 18px;
  overflow-x: auto;
  scroll-padding-left: 54px;
  border: 1px solid #ced9d1;
}

table {
  background: white;
  width: 100%;
  min-width: 680px;
  table-layout: fixed;
  border-spacing: 0;
  font-size: 14px;
}

tr.black { background: #f0f4f2; }

th, td {
  padding: 0;
  border-right: 1px solid #e1e9e4;
  border-bottom: 1px solid #e1e9e4;
}

th { height: 26px; }
tr > :first-child { position: sticky; left: 0; width: 54px; background: white; }
.black th { background: #394d43; color: white; }
tr > :nth-child(4n + 1) { border-right-color: #aabbb0; }

td button {
  display: block;
  width: 100%;
  height: 26px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  font-size: 14px;
  border-radius: 0;
  background: transparent;
}

td button:hover { background: #d2edcf; }
td button.note { background: #ace595; }
td button.selected { color: white; background: #247338; }
td button:focus-visible { outline: 3px solid #005cb9; outline-offset: -3px; }

.voice, .properties, .measures, .range, .song-import {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin: 18px;
}

.voice, .measures, .range, .song-import { gap: 8px; font-size: 14px; }
.voice select, .song-import select { max-width: 100%; }
.voice input { flex: none; width: 5em; }
button:disabled { opacity: 0.55; cursor: default; }

.moves { display: flex; align-items: center; gap: 4px; }

input, select {
  border: 1px solid #aabbb0;
  background: white;
  color: inherit;
  font: inherit;
  padding: 6px;
}

input { width: 9em; }
header button, .voice button, .measures button, .range button, .song-import button, .remove {
  width: auto;
  padding: 0 12px;
  font-size: 15px;
}
</style>
