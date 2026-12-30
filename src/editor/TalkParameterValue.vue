<script setup lang="ts">
import {
  DialogClose, DialogContent, DialogDescription, DialogOverlay, DialogPortal, DialogRoot, DialogTitle, DialogTrigger,
} from "reka-ui";
import { onDeactivated, ref } from "vue";
import type { talkParameters } from "../service/talkEngine";

const props = defineProps<{ parameter: typeof talkParameters[number]; value?: number; display: string }>();
const emit = defineEmits<{ apply: [value?: number] }>();
const open = ref(false);
const draft = ref("");
const error = ref("");
const composing = ref(false);

function toggle(visible: boolean) {
  open.value = visible;
  if (visible) {
    draft.value = String(props.value ?? props.parameter.initial);
    error.value = "";
    composing.value = false;
  }
}

onDeactivated(() => toggle(false));

function apply(value?: number) {
  open.value = false;
  if (value !== props.value) emit("apply", value);
}

function submit() {
  const { min, max } = props.parameter;
  const text = draft.value.trim().replace(/[０-９＋－．]/g, char =>
    String.fromCharCode(char.charCodeAt(0) - 0xfee0)).replace("−", "-");
  const value = Number(text);
  // 0.0000001 などの値は、再度開くと 1e-7 のように表示される。
  const decimal = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
  if (!decimal.test(text) || value < min || value > max) {
    error.value = `${min} から ${max} までの数値を入力してください。`;
    return;
  }
  apply(value);
}

function converting(event: KeyboardEvent) {
  return composing.value || event.isComposing || event.keyCode === 229;
}

function enter(event: KeyboardEvent) {
  if (converting(event) || event.repeat) return;
  event.preventDefault();
  submit();
}
</script>

<template>
  <DialogRoot :open="open" @update:open="toggle">
    <DialogTrigger class="value" :aria-label="`${parameter.label}の数値を編集（${display}）`">
      <output :for="parameter.key">{{ display }}</output>
    </DialogTrigger>
    <DialogPortal>
      <DialogOverlay class="backdrop" />
      <DialogContent class="dialog" @escape-key-down="converting($event) && $event.preventDefault()">
        <DialogTitle>{{ parameter.label }}の数値を編集</DialogTitle>
        <DialogDescription>{{ parameter.min }} から {{ parameter.max }} までの数値を入力してください。</DialogDescription>
        <input
          v-model="draft"
          type="text"
          :aria-label="parameter.label"
          :aria-invalid="!!error"
          @focus="($event.target as HTMLInputElement).select()"
          @input="error = ''"
          @compositionstart="composing = true"
          @compositionend="composing = false"
          @keydown.enter="enter"
        >
        <p v-if="error" role="alert">{{ error }}</p>
        <div class="actions">
          <button :disabled="value === undefined" @click="apply()">自動に戻す</button>
          <DialogClose>キャンセル</DialogClose>
          <button @click="submit">適用</button>
        </div>
      </DialogContent>
    </DialogPortal>
  </DialogRoot>
</template>

<style scoped>
.value, .actions button { font-size: 14px; padding: 0 8px; width: auto; }
.value { height: 26px; font-variant-numeric: tabular-nums; }
.backdrop { position: fixed; inset: 0; background: rgb(0 0 0 / 30%); }
.dialog {
  position: fixed;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: min(22rem, 90vw);
  max-height: 90vh;
  overflow: auto;
  box-sizing: border-box;
  padding: 18px;
  border-radius: 8px;
  background: white;
}
.dialog h2 { font-size: 18px; margin: 0; }
.dialog p { margin: 12px 0; }
.dialog input { box-sizing: border-box; width: 100%; border: 1px solid #65746c; }
[role=alert] { color: #9a231c; }
.actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 16px; }
.actions button:disabled { opacity: 0.55; cursor: default; }
</style>
