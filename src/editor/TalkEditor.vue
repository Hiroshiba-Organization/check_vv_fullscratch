<script setup lang="ts">
import { nextTick, onUnmounted, ref } from "vue";
import { Label } from "reka-ui";
import { installAddLineShortcut, TalkShortcuts } from "./talkShortcuts";

let nextId = 1;
const lines = ref([{ id: 0, text: "" }]);

async function focusLine(index: number) {
  await nextTick();
  document.getElementById(`line-${lines.value[index].id}`)?.focus();
}

function addAfter(index: number) {
  lines.value.splice(index + 1, 0, { id: nextId++, text: "" });
  return focusLine(index + 1);
}

function remove(index: number) {
  if (lines.value.length === 1) {
    lines.value[0].text = "";
  } else {
    lines.value.splice(index, 1);
  }
  return focusLine(Math.min(index, lines.value.length - 1));
}

const shortcuts = new TalkShortcuts();
onUnmounted(installAddLineShortcut(shortcuts, addAfter));

function onKeydown(event: KeyboardEvent, index: number) {
  // 変換確定時に isComposing が先に false になる環境もある。
  if (event.isComposing || event.keyCode === 229) return;
  const action = shortcuts.get(event.key);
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
    </header>
    <p>Enter で次の行を追加できます。入力内容は保存されません。</p>
    <ol>
      <li v-for="(line, index) in lines" :key="line.id">
        <Label :for="`line-${line.id}`">{{ index + 1 }}<span>行目</span></Label>
        <input
          :id="`line-${line.id}`"
          v-model="line.text"
          placeholder="文章を入力"
          @keydown="onKeydown($event, index)"
        >
        <button :aria-label="`${index + 1}行目の後に追加`" title="この行の後に追加" @click="addAfter(index)">＋</button>
        <button :aria-label="`${index + 1}行目を削除`" title="この行を削除" @click="remove(index)">−</button>
      </li>
    </ol>
  </main>
</template>
