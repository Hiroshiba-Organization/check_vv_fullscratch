<script setup lang="ts">
import { onMounted, onUnmounted, ref, shallowRef, watch } from "vue";
import { ShortcutRegistry } from "../base/shortcuts";
import { installWorkbenchPlugins, type WorkbenchPlugin } from "./plugins";
import { projectShortcuts } from "./projectShortcuts";
import ShortcutSettings from "./ShortcutSettings.vue";
import TalkEditor from "../editor/TalkEditor.vue";
import SongEditor from "../editor/SongEditor.vue";
import { downloadBlob } from "../editor/downloadBlob";
import { newLines, newSong, type SongData } from "../editor/editingData";
import { createEngineServices, type EngineFactories } from "../service/engineServices";
import { createProject, readProject } from "./project";

const props = defineProps<{
  engineFactories?: EngineFactories;
  plugins?: readonly WorkbenchPlugin[];
}>();
const engines = createEngineServices(props.engineFactories);
const songEnabled = import.meta.env.VITE_ENABLE_SONG === "true";
const shortcutSettingsEnabled = import.meta.env.VITE_ENABLE_SHORTCUT_SETTINGS === "true";
const showSong = ref(false);
const target = songEnabled ? "トークとソングの両方" : "トーク";
const emptyProject = () => ({ lines: newLines(), song: newSong() });
const project = ref(emptyProject());
const projectKey = ref(0);
const reading = ref(false);
const message = ref("");
let editRevision = 0;

function markEdited() {
  editRevision++;
}

watch(() => project.value.song, markEdited, { deep: true, flush: "sync" });

function checkSongImport(song: SongData) {
  // 置き換える前に、現在の台本と一緒に保存できるか検査する。
  createProject(project.value.lines, song);
}

function replaceProject(data: ReturnType<typeof emptyProject>) {
  // 非表示の画面も含めて、履歴・再生・接続や選択位置を持ち越さない。
  project.value = data;
  projectKey.value++;
  message.value = "";
}

function startNew() {
  if (reading.value) return;
  if (window.confirm(`新しい編集データを作成しますか？\n${target}の未保存の内容と編集履歴が失われます。`)) {
    replaceProject(emptyProject());
  }
}

function save() {
  message.value = "";
  try {
    downloadBlob(createProject(project.value.lines, project.value.song), "編集データ.json");
  } catch (error) {
    message.value = error instanceof Error ? error.message : "編集データを保存できませんでした。";
  }
}

function choose() {
  const key = projectKey.value;
  const input = document.createElement("input");
  input.type = "file";
  input.accept = ".json,application/json";
  input.onchange = () => {
    const file = input.files?.[0];
    if (file && key === projectKey.value) open(file);
  };
  input.click();
}

async function open(file: File) {
  const revision = editRevision;
  reading.value = true;
  message.value = "";
  try {
    const data = await readProject(file, songEnabled);
    if (revision !== editRevision) {
      message.value = "読み込み中に編集されたため、編集データの置き換えを中止しました。";
      return;
    }
    if (!window.confirm(`現在の${target}を選択した編集データで置き換えますか？`)) return;
    replaceProject(data);
  } catch (error) {
    message.value = error instanceof Error ? error.message : "編集データを読み込めませんでした。";
  } finally {
    reading.value = false;
  }
}

function openFromShortcut() {
  if (!reading.value) choose();
}

const toolbar = ref<HTMLElement>();
const isMac = navigator.platform.startsWith("Mac");
const shortcuts = new ShortcutRegistry();
const uninstall = installWorkbenchPlugins(
  shortcuts,
  { engines, isMac },
  [projectShortcuts(save, openFromShortcut), ...(props.plugins ?? [])],
);
const activeShortcuts = shallowRef(shortcuts);

function onKeydown(event: KeyboardEvent) {
  if (event.defaultPrevented || event.isComposing || event.keyCode === 229) return;
  const action = activeShortcuts.value.get(event);
  if (!action) return;
  const target = event.target instanceof Element ? event.target : document.activeElement;
  if (target && target !== document.body && !toolbar.value?.parentElement?.contains(target)) return;
  event.preventDefault();
  if (!event.repeat) action();
}

onMounted(() => window.addEventListener("keydown", onKeydown));
onUnmounted(() => {
  window.removeEventListener("keydown", onKeydown);
  uninstall();
});
</script>

<template>
  <div ref="toolbar" class="toolbar">
    <nav v-if="songEnabled" aria-label="エディタ切り替え">
      <button :aria-pressed="!showSong" @click="showSong = false">トーク</button>
      <button :aria-pressed="showSong" @click="showSong = true">ソング</button>
    </nav>
    <div role="group" aria-label="編集データ（JSON）">
      <button :disabled="reading" @click="startNew">新規作成</button>
      <button :disabled="reading" @click="choose">{{ reading ? "読み込み中…" : "編集データを開く" }}</button>
      <button @click="save">編集データを保存</button>
      <ShortcutSettings
        v-if="shortcutSettingsEnabled"
        :shortcuts="shortcuts"
        :is-mac="isMac"
        @apply="activeShortcuts = $event"
        @create="startNew"
      />
    </div>
  </div>
  <p v-if="message" role="alert">{{ message }}</p>
  <KeepAlive :key="projectKey">
    <SongEditor
      v-if="songEnabled && showSong"
      v-model="project.song"
      :engine="engines.song"
      :check-import="checkSongImport"
      @compositionstart="markEdited"
    />
    <TalkEditor v-else v-model="project.lines" :engine="engines.talk" @edited="markEdited" />
  </KeepAlive>
</template>

<style scoped>
.toolbar, nav, [role=group] {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.toolbar {
  padding: 8px 16px;
  background: white;
  border-bottom: 1px solid #ced9d1;
}

[role=group] { margin-left: auto; }
button { width: auto; padding: 0 10px; font-size: 15px; }
nav button { width: 6em; }
button[aria-pressed=true] { color: white; background: #247338; }
</style>
