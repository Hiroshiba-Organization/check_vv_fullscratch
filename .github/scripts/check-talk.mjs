import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { openEditor, respondToTalk, silentWav } from "./editor-fixture.mjs";

const isFocused = element => element === element.ownerDocument.activeElement;

async function enterLines(page, lines) {
  const rows = page.getByRole("textbox", { name: /^\d+\s*行目$/ });
  for (const [index, text] of lines.entries()) {
    if (index > 0) await rows.nth(index - 1).press("Enter");
    await rows.nth(index).fill(text);
  }
  return rows;
}

test("Chrome で台本を保存し、再読み込み後に開くと空行を含めて元の順に戻る", async t => {
  const page = await openEditor(t);
  const lines = ["おはようございます。", "", "また明日！", ""];
  const rows = await enterLines(page, lines);
  assert.equal(await page.getByRole("button", { name: "ソング" }).count(), 0);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "テキスト書き出し" }).click(),
  ]);
  const file = await download.path();
  assert.equal(download.suggestedFilename(), "台本.txt");
  assert.equal(await readFile(file, "utf8"), "\uFEFF" + lines.join("\n"));

  await page.reload();
  assert.equal(await rows.first().inputValue(), "");
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.getByRole("button", { name: "テキスト読み込み" }).click(),
  ]);
  await chooser.setFiles(file);
  await rows.nth(lines.length - 1).waitFor();
  assert.deepEqual(await rows.evaluateAll(inputs => inputs.map(input => input.value)), lines);
});

async function openSaved(page, file, accept) {
  const [chooser] = await Promise.all([
    page.waitForEvent("filechooser"),
    page.keyboard.press("Control+o"),
  ]);
  const [dialog] = await Promise.all([
    page.waitForEvent("dialog").then(async dialog => {
      if (accept) await dialog.accept();
      else await dialog.dismiss();
      return dialog;
    }),
    chooser.setFiles(file),
  ]);
  assert.equal(dialog.type(), "confirm");
  await page.getByRole("button", { name: "編集データを開く" }).waitFor();
}

test("Chrome で行の複製を取り消してやり直し、キー操作で保存した台本を開く", async t => {
  const page = await openEditor(t);
  // 最初の Ctrl+O を押す前から監視し、取り消しと再選択で 1 回ずつ開くことも確かめる。
  let opened = 0;
  page.on("filechooser", () => opened++);
  const rows = await enterLines(page, ["晴れ。"]);
  assert.equal(await page.getByRole("button", { name: "ショートカット設定" }).count(), 0);
  const texts = () => rows.evaluateAll(inputs => inputs.map(input => input.value));
  await rows.first().press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Control+d");
  await rows.nth(1).waitFor();
  assert.ok(await rows.nth(1).evaluate(isFocused));

  await page.keyboard.press("Control+z");
  await rows.nth(1).waitFor({ state: "detached" });
  assert.deepEqual(await texts(), ["晴れ。"]);
  assert.ok(await rows.first().evaluate(isFocused));
  assert.deepEqual(await rows.first().evaluate(input => [input.selectionStart, input.selectionEnd]), [1, 1]);

  await page.keyboard.press("Control+Shift+z");
  await rows.nth(1).waitFor();
  assert.deepEqual(await texts(), ["晴れ。", "晴れ。"]);
  assert.ok(await rows.nth(1).evaluate(isFocused));
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.keyboard.press("Control+s"),
  ]);
  assert.equal(download.suggestedFilename(), "編集データ.json");
  const file = await download.path();
  await rows.nth(1).fill("保存後の変更");

  await openSaved(page, file, false);
  assert.equal(opened, 1);
  assert.deepEqual(await texts(), ["晴れ。", "保存後の変更"]);
  await rows.nth(1).focus();
  await openSaved(page, file, true);
  assert.equal(opened, 2);
  assert.deepEqual(await texts(), ["晴れ。", "晴れ。"]);
  assert.ok(await page.getByRole("button", { name: "元に戻す" }).isDisabled());
  await rows.first().press("Control+z");
  assert.deepEqual(await texts(), ["晴れ。", "晴れ。"]);
});

test("Chrome で入力欄を離れて選択行を再生・停止し、元のカーソル位置で編集を続ける", async t => {
  const wav = silentWav(4);
  const texts = [];
  const page = await openEditor(t, (route, { pathname, searchParams }) => {
    if (pathname === "/audio_query") texts.push(searchParams.get("text"));
    return respondToTalk(route, pathname, wav);
  });
  const rows = await enterLines(page, ["朝", "昼ごはん", "夜"]);
  await page.getByRole("button", { name: "エンジンに接続" }).click();
  await page.getByRole("combobox", { name: "対象行" }).waitFor();
  const input = rows.nth(1);
  await input.press("Home");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Escape");
  const row = page.getByRole("listitem").nth(1);
  assert.ok(await row.evaluate(isFocused));
  await page.keyboard.press("Space");
  const playing = page.getByRole("status").filter({ hasText: "再生中" });
  await playing.waitFor();
  await page.keyboard.press("Space");
  await page.getByRole("button", { name: "停止", exact: true }).waitFor({ state: "hidden" });
  assert.deepEqual(texts, ["昼ごはん"]);
  assert.ok(await row.evaluate(isFocused));
  await page.keyboard.press("Enter");
  assert.ok(await input.evaluate(isFocused));
  await page.keyboard.insertText("の");
  assert.equal(await input.inputValue(), "昼のごはん");
  assert.equal(await rows.count(), 3);
});

test("Chrome で中央の行から Tab で話者と再生に移動し、再生・停止・WAV 保存ができる", async t => {
  const wav = silentWav(3);
  const requests = [];
  const page = await openEditor(t, (route, { pathname, searchParams }) => {
    requests.push([route.request().method(), pathname, Object.fromEntries(searchParams)]);
    return respondToTalk(route, pathname, wav);
  });

  await enterLines(page, ["朝", "昼", "夜"]);
  assert.deepEqual(requests, []);
  const voice = page.getByRole("region", { name: "トークの音声" });
  const button = name => voice.getByRole("button", { name, exact: true });
  const style = voice.getByRole("combobox", { name: "話者とスタイル" });
  await button("エンジンに接続").press("Enter");
  await voice.getByRole("combobox", { name: "対象行" }).press("ArrowUp");
  await page.keyboard.press("Tab");
  assert.ok(await style.evaluate(isFocused), "Tab で話者とスタイルに移動する");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Tab");
  assert.ok(await button("再生").evaluate(isFocused), "Tab で再生に移動する");
  await page.keyboard.press("Enter");
  const playing = voice.getByRole("status").filter({ hasText: "再生中" });
  await playing.waitFor();
  await button("停止").press("Enter");
  assert.equal(await playing.count(), 0);
  assert.equal(await button("再生").isEnabled(), true);

  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button("WAV 書き出し").press("Enter"),
  ]);
  const synthesis = [
    ["POST", "/audio_query", { speaker: "7", text: "昼" }],
    ["POST", "/synthesis", { speaker: "7" }],
  ];
  assert.deepEqual(requests, [["GET", "/speakers", {}], ...synthesis, ...synthesis]);
  assert.equal(download.suggestedFilename(), "2行目.wav");
  assert.deepEqual(await readFile(await download.path()), wav);
});

test("Chrome で調整値を直接入力し、他の指定を残して 1 項目だけ自動に戻す", async t => {
  const wav = silentWav(0.1);
  const queries = [];
  const page = await openEditor(t, (route, { pathname }) => {
    if (pathname === "/synthesis") queries.push(route.request().postDataJSON());
    return respondToTalk(route, pathname, wav);
  });
  const rows = await enterLines(page, ["朝", "昼"]);
  const button = name => page.getByRole("button", { name, exact: true });
  const edit = label => page.getByRole("button", { name: label + "の数値を編集" });
  const dialog = page.getByRole("dialog");
  const input = dialog.getByRole("textbox");
  await button("エンジンに接続").click();
  await edit("話速").press("Enter");
  await input.fill("2.1");
  await input.press("Enter");
  await dialog.getByRole("alert").waitFor();
  await input.fill("１．２５");
  await input.dispatchEvent("keydown", { key: "Enter", isComposing: true });
  assert.ok(await dialog.isVisible());
  await input.press("Enter");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await edit("話速").evaluate(isFocused));

  await edit("音高").click();
  await input.fill("0.0000001");
  await input.press("Enter");
  await edit("音高").click();
  assert.equal(Number(await input.inputValue()), 0.0000001);
  await button("適用").click();
  await dialog.waitFor({ state: "hidden" });

  await edit("音高").click();
  await input.fill("－０．０８");
  await button("適用").click();
  await edit("開始無音（秒）").click();
  await input.fill("0");
  await input.press("Enter");
  await edit("音高").click();
  await button("自動に戻す").click();
  assert.equal(await edit("音高").textContent(), "自動");
  await page.keyboard.press("Control+z");
  assert.equal(await edit("音高").textContent(), "-0.08");
  await page.keyboard.press("Control+y");
  assert.equal(await edit("音高").textContent(), "自動");

  await edit("話速").click();
  await input.fill("1.5");
  await input.press("Escape");
  await rows.first().focus();
  assert.equal(await edit("話速").textContent(), "自動");
  await rows.nth(1).focus();
  assert.equal(await edit("話速").textContent(), "1.25");
  const [saved] = await Promise.all([page.waitForEvent("download"), button("編集データを保存").click()]);
  const data = JSON.parse(await readFile(await saved.path(), "utf8"));
  assert.deepEqual(data.talk[1].adjustments, { speedScale: 1.25, prePhonemeLength: 0 });
  await Promise.all([page.waitForEvent("download"), button("WAV 書き出し").click()]);
  assert.equal(queries[0].speedScale, 1.25);
  assert.equal(queries[0].pitchScale, 0);
  assert.equal(queries[0].prePhonemeLength, 0);
});

test("Chrome で全行を書き出すと、空白行を飛ばし、行ごとの設定で合成した音声を順に結合して保存する", async t => {
  const morning = silentWav(0.01);
  const evening = silentWav(0.02);
  const joined = silentWav(0.03);
  const requests = [];
  const adjustments = [];
  let waves;
  const page = await openEditor(t, (route, { pathname, searchParams }) => {
    const request = route.request();
    requests.push([request.method(), pathname, Object.fromEntries(searchParams)]);
    if (pathname === "/synthesis") {
      const { speedScale, pitchScale, pauseLengthScale, prePhonemeLength, postPhonemeLength } = request.postDataJSON();
      adjustments.push({ speedScale, pitchScale, pauseLengthScale, prePhonemeLength, postPhonemeLength });
    }
    if (pathname === "/connect_waves") {
      waves = request.postDataJSON();
      return route.fulfill({ contentType: "audio/wav", body: joined });
    }
    return respondToTalk(route, pathname, searchParams.get("speaker") === "7" ? morning : evening);
  });

  await enterLines(page, ["朝", "", "　 ", "夜"]);
  await page.getByRole("button", { name: "エンジンに接続" }).click();
  const target = page.getByRole("combobox", { name: "対象行" });
  await target.selectOption("1");
  await page.getByRole("combobox", { name: "話者とスタイル" }).selectOption("7");
  await page.getByRole("slider", { name: "話速" }).press("End");
  await page.getByRole("slider", { name: "文内無音（倍）" }).press("End");
  await page.getByRole("slider", { name: "開始無音（秒）" }).press("Home");
  await target.selectOption("4");
  await page.getByRole("slider", { name: "音高" }).press("Home");
  await page.getByRole("slider", { name: "終了無音（秒）" }).press("End");
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    page.getByRole("button", { name: "全行を WAV に書き出す" }).click(),
  ]);

  assert.deepEqual(requests, [
    ["GET", "/speakers", {}],
    ["POST", "/audio_query", { speaker: "7", text: "朝" }],
    ["POST", "/synthesis", { speaker: "7" }],
    ["POST", "/audio_query", { speaker: "0", text: "夜" }],
    ["POST", "/synthesis", { speaker: "0" }],
    ["POST", "/connect_waves", {}],
  ]);
  assert.deepEqual(adjustments, [
    { speedScale: 2, pitchScale: 0, pauseLengthScale: 2, prePhonemeLength: 0, postPhonemeLength: 0.1 },
    { speedScale: 1, pitchScale: -0.15, pauseLengthScale: undefined, prePhonemeLength: 0.1, postPhonemeLength: 1.5 },
  ]);
  assert.deepEqual(waves, [morning.toString("base64"), evening.toString("base64")]);
  assert.equal(download.suggestedFilename(), "台本.wav");
  assert.deepEqual(await readFile(await download.path()), joined);
});

async function openAccentEditor(t) {
  const wav = silentWav(0.1);
  const phrase = (accent, pitch) => ({ accent, moras: [
    { text: "ア", vowel: "a", vowel_length: 0.1, pitch },
    { text: "メ", consonant: "m", consonant_length: 0.06, vowel: "e", vowel_length: 0.1, pitch: 5 },
  ] });
  const engine = { automatic: 1 };
  const recalculated = [];
  const queries = [];
  const page = await openEditor(t, (route, { pathname, searchParams }) => {
    const speaker = searchParams.get("speaker");
    const original = phrase(engine.automatic, 4);
    if (pathname === "/accent_phrases") return route.fulfill({ json: [original] });
    if (pathname === "/audio_query") return route.fulfill({ json: {
      accent_phrases: [original], speedScale: 1, pitchScale: 0, intonationScale: 1, volumeScale: 1,
      prePhonemeLength: 0.1, postPhonemeLength: 0.1, outputSamplingRate: 8000, outputStereo: false,
    } });
    if (pathname === "/mora_data") {
      const phrases = route.request().postDataJSON();
      recalculated.push([speaker, phrases]);
      return route.fulfill({ json: [phrase(phrases[0].accent, 6)] });
    }
    if (pathname === "/synthesis") queries.push([speaker, route.request().postDataJSON()]);
    return respondToTalk(route, pathname, wav);
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const first = page.getByRole("radio", { name: "ア", exact: true });
  const second = page.getByRole("radio", { name: "メ", exact: true });
  async function writeWav() {
    const [download] = await Promise.all([page.waitForEvent("download"), button("WAV 書き出し").click()]);
    assert.deepEqual(await readFile(await download.path()), wav);
  }
  return { page, engine, button, first, second, writeWav, phrase, recalculated, queries };
}

test("Chrome で開き直したアクセント位置を再計算し、初期化後だけ自動の位置で合成する", async t => {
  const { page, engine, button, first, second, writeWav, phrase, recalculated, queries } = await openAccentEditor(t);
  const rows = await enterLines(page, ["雨"]);
  await button("エンジンに接続").click();
  await page.getByRole("combobox", { name: "話者とスタイル" }).selectOption("7");
  await button("アクセント句を取得").click();
  assert.ok(await first.isChecked());
  await first.press("ArrowRight");
  assert.ok(await second.isChecked());
  const [file] = await Promise.all([page.waitForEvent("download"), button("編集データを保存").click()]);
  await page.reload();
  await rows.first().waitFor();
  await openSaved(page, await file.path(), true);
  await button("エンジンに接続").click();
  assert.ok(await second.isChecked());
  await writeWav();

  // 保存時の初期位置を選び直しても、現在のエンジンの自動設定とは区別する。
  engine.automatic = 2;
  await second.press("ArrowLeft");
  assert.ok(await first.isChecked());
  await writeWav();
  await button("アクセントを初期化").click();
  await writeWav();
  assert.deepEqual(recalculated, [["7", [phrase(2, 4)]], ["7", [phrase(1, 4)]]]);
  const synthesized = queries.map(([speaker, query]) => [speaker, query.accent_phrases]);
  assert.deepEqual(synthesized, [["7", [phrase(2, 6)]], ["7", [phrase(1, 6)]], ["7", [phrase(2, 4)]]]);
});

test("Chrome で .vvproj の調整値とモーラの指定を復元し、アクセントの自動と固定を切り替える", async t => {
  const { page, engine, button, first, writeWav, phrase, recalculated, queries } = await openAccentEditor(t);
  const importButton = button(".vvproj から文章と調整値を取り込み");
  const [chooser] = await Promise.all([page.waitForEvent("filechooser"), importButton.click()]);
  const talk = {
    audioKeys: ["line"],
    audioItems: { line: { text: "雨", query: { speedScale: 1.35, prePhonemeLength: 0 } } },
  };
  await chooser.setFiles({
    name: "雨.vvproj", mimeType: "application/json", buffer: Buffer.from(JSON.stringify({ talk })),
  });
  await importButton.waitFor();
  assert.equal(await page.getByRole("textbox", { name: /^1\s*行目$/ }).inputValue(), "雨");
  await button("エンジンに接続").click();
  await button("アクセント句を取得").click();
  await button("1句目の高さ・長さ").click();
  await page.getByRole("slider", { name: "1句目 2モーラ目 メ 高さ（ピッチ）" }).press("End");
  await page.getByRole("slider", { name: "1句目 1モーラ目 ア 母音（秒）" }).press("Home");
  const [file] = await Promise.all([page.waitForEvent("download"), button("編集データを保存").click()]);
  engine.automatic = 2;
  await page.reload();
  await button("編集データを開く").waitFor();
  await openSaved(page, await file.path(), true);
  await button("エンジンに接続").click();
  assert.ok(await page.getByRole("radio", { name: /自動.*1モーラ目/ }).isChecked());
  await writeWav();
  await first.check();
  await writeWav();
  assert.deepEqual(recalculated, [["0", [phrase(1, 4)]]]);
  // 最初の高さだけは自動。位置を固定した後はエンジンの再計算値を使う。
  assert.equal(queries.length, 2);
  for (const [index, expected] of [phrase(2, 4), phrase(1, 6)].entries()) {
    expected.moras[0].vowel_length = 0;
    expected.moras[1].pitch = 6.5;
    const [speaker, query] = queries[index];
    assert.equal(speaker, "0");
    assert.equal(query.speedScale, 1.35);
    assert.equal(query.prePhonemeLength, 0);
    assert.deepEqual(query.accent_phrases, [expected]);
  }
});

test("Chrome で別の行番号をドラッグしても、確定・取り消し・中止後に対象行と文字選択を保つ", async t => {
  const page = await openEditor(t, (route, { pathname }) => respondToTalk(route, pathname));
  const lines = ["朝", "昼", "夕暮れ"];
  const rows = await enterLines(page, lines);
  await page.getByRole("button", { name: "エンジンに接続" }).click();
  const target = page.getByRole("combobox", { name: "対象行" });
  await target.waitFor();
  const firstHandle = page.locator("ol label").first();
  const last = rows.nth(2);
  await last.focus();
  await last.evaluate(input => input.setSelectionRange(1, 3, "backward"));

  async function checkSelection(order, index) {
    assert.deepEqual(await rows.evaluateAll(inputs => inputs.map(input => input.value)), order);
    assert.equal(await target.inputValue(), String(index + 1));
    assert.ok(await rows.nth(index).evaluate(isFocused));
    assert.deepEqual(await rows.nth(index).evaluate(input =>
      [input.selectionStart, input.selectionEnd, input.selectionDirection]), [1, 3, "backward"]);
  }

  await firstHandle.dragTo(last);
  await checkSelection(["昼", "夕暮れ", "朝"], 1);
  await page.keyboard.press("Control+z");
  await checkSelection(lines, 2);

  await firstHandle.hover();
  await page.mouse.down();
  await last.hover();
  await last.hover();
  await page.locator("li.drop-after").waitFor();
  await page.keyboard.press("Escape");
  await page.mouse.up();
  await checkSelection(lines, 2);
  await firstHandle.click();
  assert.equal(await target.inputValue(), "1");
  assert.ok(await rows.first().evaluate(isFocused));
});

test("Chrome で入力欄内の選択文字をドラッグすると、行順を保って文字だけ移動する", async t => {
  const page = await openEditor(t);
  const rows = await enterLines(page, ["ABCD", "次の行"]);
  const input = rows.first();
  await input.focus();
  await input.evaluate(element => element.setSelectionRange(0, 2));
  // 左の余白のすぐ右にある選択文字をつかみ、文末より右の空きに落とす。
  await input.dragTo(input, { sourcePosition: { x: 14, y: 16 } });
  assert.deepEqual(await rows.evaluateAll(inputs => inputs.map(input => input.value)), ["CDAB", "次の行"]);
});

test("Chrome で複数行を貼り付け、Alt＋上で移動した行を E で WAV に書き出す", async t => {
  const wav = silentWav(0.01);
  const requests = [];
  const page = await openEditor(t, (route, { pathname, searchParams }) => {
    if (pathname === "/audio_query") requests.push([searchParams.get("text"), searchParams.get("speaker")]);
    return respondToTalk(route, pathname, wav);
  });
  // Chrome の通常のコピーと貼り付けを使い、クリップボードへの追加の権限は与えない。
  await page.locator("body").evaluate(body => {
    const area = body.ownerDocument.createElement("textarea");
    area.value = "朝\n昼";
    body.append(area);
    area.select();
  });
  await page.keyboard.press("Control+c");
  await page.locator("body > textarea").evaluate(area => area.remove());
  await page.getByRole("button", { name: "エンジンに接続" }).click();
  await page.getByRole("combobox", { name: "話者とスタイル" }).selectOption("7");
  const rows = page.getByRole("textbox", { name: /^\d+\s*行目$/ });
  await rows.first().press("Control+v");
  await rows.nth(1).waitFor();
  assert.ok(await rows.nth(1).evaluate(isFocused));
  await page.keyboard.press("Alt+ArrowUp");
  assert.deepEqual(await rows.evaluateAll(inputs => inputs.map(input => input.value)), ["昼", "朝"]);
  await page.keyboard.press("Escape");
  const [download] = await Promise.all([page.waitForEvent("download"), page.keyboard.press("e")]);
  assert.deepEqual(requests, [["昼", "7"]]);
  assert.equal(download.suggestedFilename(), "1行目.wav");
  assert.deepEqual(await readFile(await download.path()), wav);
  await page.keyboard.press("Enter");
  assert.ok(await rows.first().evaluate(isFocused));
});
