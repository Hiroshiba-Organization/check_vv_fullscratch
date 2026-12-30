<script setup lang="ts">
// IME の変換確定は Vue の v-model に任せ、親が変更前の行を記録してから差し替える。
const text = defineModel<string>({ required: true });
</script>

<template>
  <input v-model="text" placeholder="文章を入力">
</template>
