<script setup lang="ts">
import { ref } from "vue";
import TalkEditor from "../editor/TalkEditor.vue";
import SongEditor from "../editor/SongEditor.vue";

const songEnabled = import.meta.env.VITE_ENABLE_SONG === "true";
const showSong = ref(false);
</script>

<template>
  <nav v-if="songEnabled" aria-label="エディタ切り替え">
    <button :aria-pressed="!showSong" @click="showSong = false">トーク</button>
    <button :aria-pressed="showSong" @click="showSong = true">ソング</button>
  </nav>
  <KeepAlive>
    <SongEditor v-if="songEnabled && showSong" />
    <TalkEditor v-else />
  </KeepAlive>
</template>

<style scoped>
nav {
  display: flex;
  gap: 4px;
  padding: 8px 16px;
  background: white;
  border-bottom: 1px solid #ced9d1;
}

button { width: 6em; font-size: 15px; }
button[aria-pressed=true] { color: white; background: #247338; }
</style>
