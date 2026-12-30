<script setup lang="ts">
import {
  DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger,
} from "reka-ui";
import { ref, watch } from "vue";
import { shortcutName, type ShortcutRegistry } from "../base/shortcuts";
import { projectKeys } from "./projectShortcuts";

const props = defineProps<{ shortcuts: ShortcutRegistry; isMac: boolean }>();
const emit = defineEmits<{ apply: [shortcuts: ShortcutRegistry] }>();
const storageKey = "vv-fullscratch.projectShortcuts";
const keys = projectKeys(props.isMac);
const defaults = { save: shortcutName(keys.save), open: shortcutName(keys.open) };
const choices = new Map([keys.save, keys.open, "F2", "F8", "F9"].map(key => [shortcutName(key), key]));
const labels = { save: "編集データを保存", open: "編集データを開く" };
const visible = ref(false);
const warning = ref("");
const error = ref("");
let current = defaults;

function prepare(value: unknown) {
  if (!value || typeof value !== "object" || !("save" in value) || !("open" in value)
    || typeof value.save !== "string" || typeof value.open !== "string") {
    throw new Error("設定の形式が正しくありません。");
  }
  const save = choices.get(value.save);
  const open = choices.get(value.open);
  if (!save || !open) throw new Error("候補からキーを選んでください。");
  const shortcuts = props.shortcuts.withReassignedKeys([[keys.save, save], [keys.open, open]]);
  return { shortcuts, settings: { save: value.save, open: value.open } };
}

try {
  const saved = window.localStorage.getItem(storageKey);
  if (saved !== null) {
    const { shortcuts, settings } = prepare(JSON.parse(saved));
    current = settings;
    emit("apply", shortcuts);
  }
} catch {
  warning.value = "ショートカット設定を読み込めないため、既定のキーを使います。";
}

const draft = ref({ ...current });

function apply() {
  let next;
  try {
    next = prepare(draft.value);
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : "キーを変更できません。";
    return;
  }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(next.settings));
  } catch {
    error.value = "この端末に設定を保存できません。割り当ては変更していません。";
    return;
  }
  current = next.settings;
  emit("apply", next.shortcuts);
  warning.value = "";
  visible.value = false;
}

function capture(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  const name = shortcutName(event);
  const history = (event.ctrlKey || event.metaKey) && ["z", "y"].includes(event.key.toLowerCase());
  if (!history && !choices.has(name)) return;
  event.preventDefault();
  if (history || event.repeat || !(event.target instanceof HTMLSelectElement)) return;
  const action = event.target.name;
  if (action === "save" || action === "open") draft.value[action] = name;
}

watch(visible, (open, _, onCleanup) => {
  if (!open) return;
  draft.value = { ...current };
  error.value = "";
  // 共通ボタンで履歴キーが処理される前に、設定操作を受け取る。
  window.addEventListener("keydown", capture, true);
  onCleanup(() => window.removeEventListener("keydown", capture, true));
}, { flush: "sync" });
</script>

<template>
  <DialogRoot v-model:open="visible">
    <DialogTrigger>ショートカット設定</DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="overlay" />
      <DialogContent class="settings">
        <DialogTitle>ショートカット設定</DialogTitle>
        <DialogDescription>
          キーを一覧から選ぶか、候補のキーを押してください。端末やブラウザーの操作が優先される場合があります。
        </DialogDescription>
        <label v-for="(label, action) in labels" :key="action">
          {{ label }}
          <select v-model="draft[action]" :name="action">
            <option v-for="key in choices.keys()" :key="key" :value="key">{{ key.replace("Meta+", "⌘") }}</option>
          </select>
        </label>
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="actions">
          <button @click="draft = { ...defaults }; error = ''">既定に戻す</button>
          <button @click="visible = false">キャンセル</button>
          <button @click="apply">適用</button>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
  <p v-if="warning" role="alert">{{ warning }}</p>
</template>

<style scoped>
.overlay { position: fixed; inset: 0; background: #23352d66; z-index: 10; }
.settings {
  position: fixed;
  z-index: 11;
  inset: 50% auto auto 50%;
  transform: translate(-50%, -50%);
  width: min(25em, 90vw);
  max-height: 90vh;
  box-sizing: border-box;
  overflow: auto;
  padding: 20px;
  border-radius: 6px;
  background: white;
}
h2 { margin: 0; font-size: 18px; }
p { margin: 10px 0; }
label, .actions { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; margin-top: 12px; }
label { justify-content: space-between; }
.actions { justify-content: flex-end; }
button, select { width: auto; padding: 0 10px; height: 36px; font-size: 15px; }
[role=alert] { color: #a22912; }
</style>
