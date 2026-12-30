<script setup lang="ts">
import { computed, nextTick, ref } from "vue";

const pitches = ["C5", "B4", "A♯4", "A4", "G♯4", "G4", "F♯4", "F4", "E4", "D♯4", "D4", "C♯4", "C4"];
const steps = 16;
type Note = { pitch: string; start: number; length: number; lyric: string };
const notes = ref<Note[]>([]);
const selected = ref<Note>();
const message = ref("");

// マス番号は表示と同じ 1 始まり。1 列につき発音できるのは 1 音だけ。
const timeline = computed(() => {
  const slots = Array<Note | undefined>(steps + 1);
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
  while (end <= steps && !timeline.value[end]) end++;
  return end - note.start;
});

function activate(pitch: string, step: number) {
  const existing = timeline.value[step];
  if (existing && existing.pitch !== pitch) {
    message.value = "他の音符と重なるため追加できません。";
    return;
  }
  message.value = "";
  if (!existing) notes.value.push({ pitch, start: step, length: 1, lyric: "" });
  selected.value = timeline.value[step];
}

function remove(note: Note) {
  notes.value.splice(notes.value.indexOf(note), 1);
  if (selected.value === note) selected.value = undefined;
  message.value = "";
  focusCursor();
}

const roll = ref<HTMLTableElement>();
const cursor = ref({ row: pitches.length - 1, step: 1 });

async function focusCursor() {
  await nextTick();
  roll.value?.querySelector<HTMLButtonElement>('button[tabindex="0"]')?.focus();
}

function onKeydown(event: KeyboardEvent, row: number, step: number) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.isComposing) return;
  switch (event.key) {
    case "ArrowLeft": step--; break;
    case "ArrowRight": step++; break;
    case "ArrowUp": row--; break;
    case "ArrowDown": row++; break;
    case "Delete": {
      const note = noteAt(pitches[row], step);
      if (note) remove(note);
      return;
    }
    default: return;
  }
  event.preventDefault();
  if (row < 0 || row >= pitches.length || step < 1 || step > steps) return;
  cursor.value = { row, step };
  focusCursor();
}

function cellLabel(pitch: string, step: number) {
  const note = noteAt(pitch, step);
  const content = note
    ? `${note.start}マス目から${note.length}マス・${note.lyric || "歌詞なし"}`
    : timeline.value[step] ? "他の音符あり" : "空き";
  return `${pitch}・${step}マス目・${content}`;
}
</script>

<template>
  <main>
    <header>
      <h1>ソング</h1>
      <span aria-live="polite">{{ notes.length }} 音</span>
    </header>
    <p>クリックまたは矢印キーと Enter で音符を追加・選択します。Delete で削除できます。入力内容は保存されません。</p>
    <div class="roll">
      <table ref="roll" aria-label="ピアノロール">
        <thead>
          <tr>
            <th scope="col">音高</th>
            <th v-for="step in steps" :key="step" scope="col">{{ step }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(pitch, row) in pitches" :key="pitch" :class="{ black: pitch.includes('♯') }">
            <th scope="row">{{ pitch }}</th>
            <td v-for="step in steps" :key="step">
              <button
                :aria-label="cellLabel(pitch, step)"
                :tabindex="cursor.row === row && cursor.step === step ? 0 : -1"
                :class="{ note: noteAt(pitch, step), selected: selected && selected === noteAt(pitch, step) }"
                @focus="cursor = { row, step }"
                @keydown="onKeydown($event, row, step)"
                @click="activate(pitch, step)"
              >
                <template v-if="noteAt(pitch, step)?.start === step">{{ timeline[step]?.lyric || '♪' }}</template>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </div>
    <div class="properties">
      <template v-if="selected">
        <strong>{{ selected.pitch }}・{{ selected.start }}マス目</strong>
        <label>歌詞 <input v-model="selected.lyric" type="text"></label>
        <label>長さ
          <select v-model="selected.length">
            <option v-for="length in maxLength" :key="length" :value="length">{{ length }} マス</option>
          </select>
        </label>
        <button class="remove" @click="selected && remove(selected)">音符を削除</button>
      </template>
      <span role="status">{{ message }}</span>
    </div>
  </main>
</template>

<style scoped>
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

.properties {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  margin: 18px;
}

input, select {
  border: 1px solid #aabbb0;
  background: white;
  color: inherit;
  font: inherit;
  padding: 6px;
}

input { width: 9em; }
.remove { width: auto; padding: 0 12px; font-size: 15px; }
</style>
