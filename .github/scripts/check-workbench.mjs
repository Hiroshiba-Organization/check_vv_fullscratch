import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { URL } from "node:url";
import { openEditor, respondToTalk, silentWav } from "./editor-fixture.mjs";

test("Chrome でトークとソングを行き来し、編集した台本を連続再生して歌声を保存する", async t => {
  const talkWav = silentWav(1);
  const songWav = silentWav(2);
  const texts = [];
  const songRequests = [];
  const frameQuery = {
    f0: [0], volume: [0], phonemes: [{ phoneme: "pau", frame_length: 1 }],
    volumeScale: 1, outputSamplingRate: 8000, outputStereo: false,
  };
  const page = await openEditor(t, (route, { pathname, searchParams }) => {
    if (pathname === "/singers") return route.fulfill({ json: [
      { name: "甲", styles: [
        { id: 6, type: "singing_teacher", name: "歌い方" },
        { id: 3, type: "frame_decode", name: "歌声" },
      ] },
    ] });
    if (pathname === "/engine_manifest") return route.fulfill({ json: { frame_rate: 100 } });
    if (pathname === "/sing_frame_audio_query" || pathname === "/frame_synthesis") {
      songRequests.push([pathname, searchParams.get("speaker"), route.request().postDataJSON()]);
      return pathname === "/sing_frame_audio_query"
        ? route.fulfill({ json: frameQuery })
        : route.fulfill({ contentType: "audio/wav", body: songWav });
    }
    if (pathname === "/audio_query") texts.push(searchParams.get("text"));
    return respondToTalk(route, pathname, talkWav);
  }, "dist-song");
  const button = name => page.getByRole("button", { name, exact: true });

  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    button(".vvproj から文章のみ取り込み").click(),
  ]);
  const talk = {
    audioKeys: ["first", "gap", "last"],
    audioItems: { last: { text: "夜" }, first: { text: "朝" }, gap: { text: "" } },
  };
  await chooser.setFiles({
    name: "台本.vvproj", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ talk })),
  });
  const rows = page.getByRole("textbox", { name: /^\d+\s*行目$/ });
  await rows.nth(2).waitFor();
  await rows.first().press("Control+d");
  await rows.nth(3).waitFor();
  assert.equal(await rows.nth(1).inputValue(), "朝");
  assert.ok(await rows.nth(1).evaluate(input => input === input.ownerDocument.activeElement));
  await rows.nth(1).fill("昼");

  await button("ソング").click();
  await button("C4・1マス目・空き").press("ArrowRight");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("Enter");
  const lyric = page.getByRole("textbox", { name: "歌詞" });
  const length = page.getByRole("combobox", { name: "長さ" });
  await lyric.fill("あ");
  await length.selectOption("2");
  await button("エンジンに接続").click();
  const tempo = page.getByRole("spinbutton", { name: /テンポ/ });
  await tempo.fill("100");

  await button("トーク").click();
  await rows.nth(3).waitFor();
  assert.deepEqual(await rows.evaluateAll(inputs => inputs.map(input => input.value)), ["朝", "昼", "", "夜"]);
  await button("エンジンに接続").click();
  await Promise.all([
    page.waitForRequest(request => new URL(request.url()).searchParams.get("text") === "夜"),
    button("連続再生").click(),
  ]);
  await button("停止").waitFor({ state: "hidden" });
  const voice = page.getByRole("region", { name: "トークの音声" });
  assert.equal(await voice.getByRole("status").textContent(), "");
  assert.deepEqual(texts, ["昼", "夜"]);

  await button("ソング").click();
  assert.equal(await lyric.inputValue(), "あ");
  assert.equal(await length.inputValue(), "2");
  assert.equal(await tempo.inputValue(), "100");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button("WAV 書き出し").click(),
  ]);
  // 100 BPM・毎秒 100 フレームでは 1 マスが 15 フレーム。前後に 16 フレームずつ余白が付く。
  assert.deepEqual(songRequests, [
    ["/sing_frame_audio_query", "6", { notes: [
      { key: null, frame_length: 31, lyric: "" },
      { key: 61, frame_length: 30, lyric: "あ" },
      { key: null, frame_length: 16, lyric: "" },
    ] }],
    ["/frame_synthesis", "3", frameQuery],
  ]);
  assert.equal(download.suggestedFilename(), "ソング.wav");
  assert.deepEqual(await readFile(await download.path()), songWav);
});
