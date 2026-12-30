import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { URL } from "node:url";
import { openEditor, respondToTalk, silentWav } from "./editor-fixture.mjs";

async function openWorkbench(t) {
  const talkWav = silentWav(1);
  const songWav = silentWav(2);
  const enginePaths = [];
  const texts = [];
  const songRequests = [];
  const frameQuery = {
    f0: [0], volume: [0], phonemes: [{ phoneme: "pau", frame_length: 1 }],
    volumeScale: 1, outputSamplingRate: 8000, outputStereo: false,
  };
  const page = await openEditor(t, (route, { pathname, searchParams }) => {
    enginePaths.push(pathname);
    if (pathname === "/singers") return route.fulfill({ json: [
      { name: "甲", styles: [
        { id: 6, type: "singing_teacher", name: "歌い方" },
        { id: 3, type: "frame_decode", name: "歌声" },
      ] },
      { name: "乙", styles: [
        { id: 8, type: "singing_teacher", name: "歌い方" },
        { id: 9, type: "frame_decode", name: "歌声" },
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
  return { page, button, enginePaths, texts, songRequests, frameQuery, songWav };
}

test("Chrome で画面ごとに編集をやり直し、取り消した歌詞の選択範囲だけを削除する", async t => {
  const { page, button, enginePaths } = await openWorkbench(t);
  const rows = page.getByRole("textbox", { name: /^\d+\s*行目$/ });
  const texts = () => rows.evaluateAll(inputs => inputs.map(input => input.value));
  await rows.first().fill("朝");
  await rows.first().press("Enter");
  await rows.nth(1).fill("昼");
  await rows.nth(1).press("Shift+Delete");
  assert.deepEqual(await texts(), ["朝"]);
  await page.keyboard.press("Control+z");
  assert.deepEqual(await texts(), ["朝", "昼"]);

  await button("ソング").click();
  await button("C4・1マス目・空き").click();
  const lyric = page.getByRole("textbox", { name: "歌詞" });
  await lyric.fill("あ");
  await lyric.press("Control+z");
  assert.equal(await lyric.inputValue(), "");

  await button("トーク").click();
  assert.deepEqual(await texts(), ["朝", "昼"]);
  await page.keyboard.press("Control+y");
  assert.deepEqual(await texts(), ["朝"]);
  await button("ソング").click();
  assert.equal(await lyric.inputValue(), "");
  await page.keyboard.press("Control+y");
  assert.equal(await lyric.inputValue(), "あ");

  await lyric.press("Control+a");
  await page.keyboard.insertText("い");
  assert.equal(await lyric.inputValue(), "い");
  await page.keyboard.press("Control+z");
  assert.equal(await lyric.inputValue(), "あ");
  assert.deepEqual(await lyric.evaluate(input => [
    input === input.ownerDocument.activeElement, input.selectionStart, input.selectionEnd,
  ]), [true, 0, 1]);
  await page.keyboard.press("Delete");
  assert.equal(await lyric.inputValue(), "");
  assert.equal(await page.getByRole("button", { name: "音符を削除" }).count(), 1);
  assert.deepEqual(enginePaths, []);
});

test("Chrome でトークとソングを行き来し、編集した台本を連続再生して歌声を保存する", async t => {
  const { page, button, texts, songRequests, frameQuery, songWav } = await openWorkbench(t);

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

test("Chrome で保存と開くにキーを割り当て、再読み込み後も両画面で使ってから既定に戻す", async t => {
  const { page, button, enginePaths } = await openWorkbench(t);
  const settings = button("ショートカット設定");
  const dialog = page.getByRole("dialog");
  const save = dialog.getByRole("combobox", { name: "編集データを保存" });
  const open = dialog.getByRole("combobox", { name: "編集データを開く" });
  const first = page.getByRole("textbox", { name: /^1\s*行目$/ });
  const saved = [];
  page.on("download", file => saved.push(file.suggestedFilename()));
  // 単独キーを押す前に選択ダイアログの監視を始め、設定中の誤作動も数える。
  let opened = 0;
  page.on("filechooser", () => opened++);

  await first.fill("朝");
  await settings.click();
  await save.press("F2");
  await open.press("F2");
  await button("適用").click();
  assert.match(await dialog.getByRole("alert").innerText(), /登録済み/);
  await button("キャンセル").press("Control+z");
  await button("キャンセル").click();
  assert.equal(await first.inputValue(), "朝");
  await settings.click();
  assert.equal(await save.inputValue(), "Ctrl+S");
  assert.equal(await open.inputValue(), "Ctrl+O");
  await save.press("F2");
  await open.press("F9");
  assert.equal(await save.inputValue(), "F2");
  assert.equal(await open.inputValue(), "F9");
  await button("適用").click();
  await dialog.waitFor({ state: "hidden" });
  const [file] = await Promise.all([page.waitForEvent("download"), first.press("F2")]);
  await page.reload();
  await settings.click();
  assert.equal(await save.inputValue(), "F2");
  assert.equal(await open.inputValue(), "F9");
  await button("キャンセル").click();
  await button("ソング").click();
  await button("C4・1マス目・空き").focus();
  await openProject(page, button, await file.path(), "F9");
  await button("トーク").click();
  assert.equal(await first.inputValue(), "朝");

  await button("ソング").click();
  await button("C4・1マス目・空き").click();
  const lyric = page.getByRole("textbox", { name: "歌詞" });
  await lyric.fill("あ");
  const [songFile] = await Promise.all([page.waitForEvent("download"), lyric.press("F2")]);
  await settings.click();
  await save.press("F2");
  await open.press("F9");
  await button("既定に戻す").click();
  await button("適用").click();
  await dialog.waitFor({ state: "hidden" });
  await lyric.press("F2");
  await lyric.fill("い");
  await Promise.all([page.waitForEvent("download"), lyric.press("Control+s")]);
  await button("トーク").click();
  await first.focus();
  await openProject(page, button, await songFile.path(), "Control+o");
  await button("ソング").click();
  await button("C4・1マス目・1マス目から1マス・あ").click();
  assert.equal(await lyric.inputValue(), "あ");
  assert.equal(opened, 2);
  assert.deepEqual(saved, Array(3).fill("編集データ.json"));
  assert.deepEqual(enginePaths, []);
});

test("Chrome でキーボードから割り当てを解除し、再読み込み後にトークとソングで新規作成する", async t => {
  const { page, button } = await openWorkbench(t);
  const dialog = page.getByRole("dialog");
  const save = dialog.getByRole("combobox", { name: "編集データを保存" });
  const open = dialog.getByRole("combobox", { name: "編集データを開く" });
  const create = dialog.getByRole("combobox", { name: "新規作成" });
  const first = page.getByRole("textbox", { name: /^1\s*行目$/ });
  await button("ショートカット設定").press("Enter");
  await save.press("Home");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Home");
  await page.keyboard.press("Tab");
  await page.keyboard.press("F2");
  assert.equal(await save.inputValue(), "");
  assert.equal(await open.inputValue(), "");
  assert.equal(await create.inputValue(), "F2");
  await button("適用").press("Enter");
  await dialog.waitFor({ state: "hidden" });
  await page.reload();

  await first.fill("朝");
  await Promise.all([page.waitForEvent("dialog").then(d => d.dismiss()), first.press("F2")]);
  assert.equal(await first.inputValue(), "朝");
  await button("ソング").click();
  await button("C4・1マス目・空き").click();
  const lyric = page.getByRole("textbox", { name: "歌詞" });
  await lyric.fill("あ");
  await Promise.all([
    page.waitForEvent("dialog").then(async confirmation => {
      await confirmation.accept();
      assert.match(confirmation.message(), /トークとソングの両方.*未保存.*履歴/);
    }),
    lyric.press("F2"),
  ]);
  await button("C4・1マス目・空き").waitFor();
  assert.ok(await button("元に戻す").isDisabled());
  await button("トーク").click();
  assert.equal(await first.inputValue(), "");
  assert.ok(await button("元に戻す").isDisabled());

  await button("ショートカット設定").click();
  assert.equal(await save.inputValue(), "");
  assert.equal(await open.inputValue(), "");
  await create.press("Home");
  assert.equal(await create.inputValue(), "");
  await button("適用").click();
  await dialog.waitFor({ state: "hidden" });
  await first.fill("次の台本");
  page.once("dialog", confirmation => confirmation.accept());
  await first.press("F2");
  assert.equal(await first.inputValue(), "次の台本");
});

async function openProject(page, button, file, key) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    key ? page.keyboard.press(key) : button("編集データを開く").click(),
  ]);
  const [confirmation] = await Promise.all([
    page.waitForEvent("dialog").then(async dialog => {
      await dialog.accept();
      return dialog;
    }),
    chooser.setFiles(file),
  ]);
  assert.equal(confirmation.type(), "confirm");
  assert.match(confirmation.message(), /トークとソングの両方.*置き換え/);
}

test("Chrome で編集データを開き直し、再接続後に保存した設定でトークとソングを合成する", async t => {
  const { page, button, enginePaths, texts, songRequests, frameQuery } = await openWorkbench(t);
  const rows = page.getByRole("textbox", { name: /^\d+\s*行目$/ });
  const style = page.getByRole("combobox", { name: "話者とスタイル" });
  const speed = page.getByRole("slider", { name: "話速" });
  await rows.first().fill("朝");
  await button("エンジンに接続").click();
  await style.selectOption("7");
  await speed.press("End");
  await rows.first().press("Enter");
  await rows.nth(1).press("Enter");
  await rows.nth(2).fill("夜");

  await button("ソング").click();
  await button("D4・3マス目・空き").click();
  const lyric = page.getByRole("textbox", { name: "歌詞" });
  const length = page.getByRole("combobox", { name: "長さ" });
  await lyric.fill("ら");
  await length.selectOption("3");
  await button("エンジンに接続").click();
  const teacher = page.getByRole("combobox", { name: "歌い方" });
  const voice = page.getByRole("combobox", { name: "歌声" });
  const tempo = page.getByRole("spinbutton", { name: /テンポ/ });
  await teacher.selectOption("8");
  await voice.selectOption("9");
  await tempo.fill("75");

  enginePaths.length = 0;
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button("編集データを保存").click(),
  ]);
  assert.equal(download.suggestedFilename(), "編集データ.json");
  const file = await download.path();
  await page.reload();
  assert.equal(await rows.first().inputValue(), "");
  await rows.first().fill("編集中");
  await openProject(page, button, file);
  await rows.nth(2).waitFor();
  assert.deepEqual(await rows.evaluateAll(inputs => inputs.map(input => input.value)), ["朝", "", "夜"]);
  await button("ソング").click();
  await button("D4・3マス目・3マス目から3マス・ら").click();
  assert.equal(await lyric.inputValue(), "ら");
  assert.equal(await length.inputValue(), "3");
  assert.deepEqual(enginePaths, [], "両画面を復元してもエンジンに接続しない");

  await button("エンジンに接続").click();
  assert.equal(await teacher.inputValue(), "8");
  assert.equal(await voice.inputValue(), "9");
  assert.equal(await tempo.inputValue(), "75");
  await Promise.all([page.waitForEvent("download"), button("WAV 書き出し").click()]);
  // 75 BPM では 1 マスが 20 フレーム。冒頭の 2 マスに余白 16 フレームが加わる。
  assert.deepEqual(songRequests, [
    ["/sing_frame_audio_query", "8", { notes: [
      { key: null, frame_length: 56, lyric: "" },
      { key: 62, frame_length: 60, lyric: "ら" },
      { key: null, frame_length: 16, lyric: "" },
    ] }],
    ["/frame_synthesis", "9", frameQuery],
  ]);

  await button("トーク").click();
  await button("エンジンに接続").click();
  assert.equal(await style.inputValue(), "7");
  assert.equal(await speed.inputValue(), "2");
  const [synthesis] = await Promise.all([
    page.waitForRequest(request => new URL(request.url()).pathname === "/synthesis"),
    page.waitForEvent("download"),
    button("WAV 書き出し").click(),
  ]);
  assert.deepEqual(texts, ["朝"]);
  assert.equal(new URL(synthesis.url()).searchParams.get("speaker"), "7");
  assert.equal(synthesis.postDataJSON().speedScale, 2);
});

test("Chrome で小節をまたぐ音符の途中から歌詞を編集し、復元後も一音として合成する", async t => {
  const { page, button, enginePaths, songRequests, frameQuery } = await openWorkbench(t);
  await button("ソング").click();
  await button("小節を追加").click();
  await button("前の小節").click();
  await button("C4・16マス目・空き").click();
  const length = page.getByRole("combobox", { name: "長さ" });
  const lyric = page.getByRole("textbox", { name: "歌詞" });
  await length.selectOption("3");
  const start = button("C4・16マス目・16マス目から3マス・歌詞なし");
  const middle = button("C4・17マス目・16マス目から3マス・歌詞なし");
  const focused = element => element.ownerDocument.activeElement === element;
  await start.press("ArrowRight");
  assert.ok(await middle.evaluate(focused));
  await page.keyboard.press("ArrowLeft");
  assert.ok(await start.evaluate(focused));
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await lyric.fill("あ");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button("編集データを保存").click(),
  ]);
  const file = await download.path();
  await page.reload();
  await openProject(page, button, file);
  await button("ソング").click();
  await button("次の小節").click();
  await button("C4・17マス目・16マス目から3マス・あ").click();
  assert.equal(await lyric.inputValue(), "あ");
  assert.equal(await length.inputValue(), "3");
  assert.deepEqual(enginePaths, []);
  await button("エンジンに接続").click();
  await Promise.all([page.waitForEvent("download"), button("WAV 書き出し").click()]);
  // 120 BPM、毎秒 100 フレームで 15 マス後は 187.5 → 188、18 マス後は 225。
  assert.deepEqual(songRequests, [
    ["/sing_frame_audio_query", "6", { notes: [
      { key: null, frame_length: 204, lyric: "" },
      { key: 60, frame_length: 37, lyric: "あ" },
      { key: null, frame_length: 16, lyric: "" },
    ] }],
    ["/frame_synthesis", "3", frameQuery],
  ]);
});

test("Chrome で .vvproj のトラックを選び、取り消しと再読込の後も台本と音符を保つ", async t => {
  const { page, button, enginePaths } = await openWorkbench(t);
  const text = page.getByRole("textbox", { name: /^1\s*行目$/ });
  await text.fill("残す台本");
  await button("ソング").click();
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    button(".vvproj からソングを取り込み").click(),
  ]);
  await chooser.setFiles({
    name: "トラック.vvproj", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ song: {
      tpqn: 480, tempos: [{ position: 0, bpm: 90 }],
      timeSignatures: [{ measureNumber: 1, beats: 4, beatType: 4 }],
      tracks: {
        high: {
          name: "高音", singer: { styleId: 9, engineId: "元のエンジン" },
          notes: [{ id: "n", noteNumber: 96, position: 2400, duration: 240, lyric: "あ" }],
        },
        empty: { name: "空", notes: [] },
      },
      trackOrder: ["empty", "high"],
    } })),
  });
  const track = page.getByRole("combobox", { name: "トラック" });
  await track.waitFor();
  assert.deepEqual(await track.locator("option").evaluateAll(items => items.map(item => item.label)), ["1. 空（0 音）", "2. 高音（1 音）"]);
  await track.selectOption({ label: "2. 高音（1 音）" });
  async function confirmImport(accept) {
    await Promise.all([
      page.waitForEvent("dialog").then(async dialog => {
        if (accept) await dialog.accept();
        else await dialog.dismiss();
        assert.match(dialog.message(), /ソング.*2 番目.*90 BPM.*トーク/);
      }),
      button("選んだトラックを取り込む").click(),
    ]);
  }
  // エンジンに接続せず、画面で選んだ内容が保存データに反映されるところまで検査する。
  async function saveSong() {
    const [download] = await Promise.all([page.waitForEvent("download"), button("編集データを保存").click()]);
    const file = await download.path();
    const { song } = JSON.parse(await readFile(file, "utf8"));
    return { file, song };
  }
  const note = button("C7・21マス目・21マス目から2マス・あ");
  await confirmImport(false);
  assert.equal((await saveSong()).song, undefined, "確認を取り消したので楽譜は初期状態");
  await confirmImport(true);
  await note.waitFor();
  const expected = {
    tempo: 90, measures: 2, pitchRange: { low: 4, high: 7 },
    notes: [{ pitch: "C7", start: 21, length: 2, lyric: "あ" }],
  };
  assert.deepEqual((await saveSong()).song, expected);
  await button("元に戻す").click();
  assert.equal((await saveSong()).song, undefined, "取り込みを元に戻すとテンポも初期状態");
  assert.ok(await button("次の小節").isDisabled());
  await button("やり直す").click();
  await note.waitFor();

  const { file, song } = await saveSong();
  assert.deepEqual(song, expected);
  await page.reload();
  await openProject(page, button, file);
  assert.equal(await text.inputValue(), "残す台本");
  await button("ソング").click();
  await button("次の小節").click();
  await button("高い音域へ").click();
  await button("高い音域へ").click();
  await note.click();
  assert.equal(await page.getByRole("textbox", { name: "歌詞" }).inputValue(), "あ");
  assert.deepEqual((await saveSong()).song, expected);
  assert.deepEqual(enginePaths, []);
});

test("Chrome の通常のキー操作で歌詞の文字と小節をまたぐ音符を別々に切り取り、貼り付けて保存する", async t => {
  const { page, button, enginePaths } = await openWorkbench(t);
  await button("ソング").click();
  await button("小節を追加").click();
  await button("前の小節").click();
  await button("C4・16マス目・空き").click();
  const lyric = page.getByRole("textbox", { name: "歌詞" });
  await lyric.fill("あ");
  await lyric.press("Control+a");
  await lyric.press("Control+x");
  assert.equal(await lyric.inputValue(), "");
  await lyric.press("Control+v");
  assert.equal(await lyric.inputValue(), "あ");
  await page.getByRole("combobox", { name: "長さ" }).selectOption("3");
  await button("次の小節").click();

  const continuation = button("C4・17マス目・16マス目から3マス・あ");
  await continuation.click();
  await page.keyboard.press("Control+c");
  assert.equal(await continuation.count(), 1);
  await page.keyboard.press("Delete");
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+v");
  const pasted = button("C4・18マス目・18マス目から3マス・あ");
  assert.equal(await pasted.count(), 1);
  assert.ok(await pasted.evaluate(element => element === element.ownerDocument.activeElement));
  await page.keyboard.press("Control+x");
  assert.equal(await pasted.count(), 0);
  await page.keyboard.press("Control+z");
  assert.equal(await pasted.count(), 1);
  await page.keyboard.press("Control+y");
  assert.equal(await pasted.count(), 0);
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("ArrowLeft");
  await page.keyboard.press("Control+v");

  const [download] = await Promise.all([page.waitForEvent("download"), button("編集データを保存").click()]);
  const file = await download.path();
  assert.deepEqual(JSON.parse(await readFile(file, "utf8")).song, {
    tempo: 120, measures: 2, notes: [{ pitch: "C4", start: 16, length: 3, lyric: "あ" }],
  });
  await page.reload();
  await openProject(page, button, file);
  await button("ソング").click();
  await button("次の小節").click();
  await continuation.click();
  assert.equal(await lyric.inputValue(), "あ");
  assert.deepEqual(enginePaths, []);
});
