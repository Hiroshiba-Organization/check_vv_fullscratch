import { expect, test, vi } from "vitest";
import { createTalkEngine, WavSizeLimitError } from "./talkEngine";
import type { MoraSetting } from "./talkMora";

const origin = "http://127.0.0.1:50021";
const query = {
  accent_phrases: [], speedScale: 1, pitchScale: 0, intonationScale: 1, volumeScale: 1,
  prePhonemeLength: 0.1, postPhonemeLength: 0.1, outputSamplingRate: 24000,
  outputStereo: false, kana: "テスト", pauseLength: null, extension: { value: 2 },
};

const wav = new Blob([Uint8Array.from(atob(
  "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA=="
), c => c.charCodeAt(0))], { type: "audio/wav" });

function wavStream(parts: Uint8Array[], headers: Record<string, string> = {}) {
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      const part = parts.shift();
      if (part) controller.enqueue(part);
      else controller.close();
    },
    cancel,
  }, { highWaterMark: 0 });
  return { response: new Response(body, { headers: { "Content-Type": "audio/wav", ...headers } }), cancel };
}

test("複数回に分かれて届く WAV が残り容量ちょうどなら最後まで受け取る", async () => {
  const bytes = new Uint8Array(await wav.arrayBuffer());
  const { response, cancel } = wavStream([bytes.slice(0, 4), bytes.slice(4, -1), bytes.slice(-1)]);
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json(query)).mockResolvedValueOnce(response);
  const result = await createTalkEngine(request).synthesize("朝", 1, undefined, undefined, undefined, wav.size);
  expect(result.type).toBe("audio/wav");
  expect(await result.arrayBuffer()).toEqual(bytes.buffer);
  expect(cancel).not.toHaveBeenCalled();
});

test.each(["合成", "結合"])("%s 中に実際の受信量が上限を超えたら次のチャンクを読まずに中止する", async stage => {
  const bytes = new Uint8Array(await wav.arrayBuffer());
  const parts = [bytes, Uint8Array.of(1), Uint8Array.of(2)];
  const { response, cancel } = wavStream(parts, stage === "結合" ? { "Content-Length": String(wav.size) } : {});
  const request = vi.fn<typeof fetch>();
  if (stage === "合成") request.mockResolvedValueOnce(Response.json(query));
  request.mockResolvedValueOnce(response);
  const engine = createTalkEngine(request);
  const pending = stage === "合成"
    ? engine.synthesize("朝", 1, undefined, undefined, undefined, wav.size)
    : engine.connectWaves([wav, wav], undefined, wav.size);
  await expect(pending).rejects.toBeInstanceOf(WavSizeLimitError);
  expect(cancel).toHaveBeenCalledOnce();
  expect(parts).toEqual([Uint8Array.of(2)]);
});

test("受信待ちの途中で停止すると読み取りを中止し、中断として扱う", async () => {
  const controller = new AbortController();
  let started!: () => void;
  const reading = new Promise<void>(resolve => { started = resolve; });
  const cancel = vi.fn();
  const body = new ReadableStream<Uint8Array>({ pull: started, cancel }, { highWaterMark: 0 });
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(new Response(body));
  const pending = createTalkEngine(request).connectWaves([wav, wav], controller.signal, wav.size);
  await reading;
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(cancel).toHaveBeenCalledOnce();
});

test("複数の WAV を順に Base64 で送信し、結合した WAV を受け取る", async () => {
  const long = new Blob([wav, new Uint8Array(256 * 1024).fill(255)]);
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response(wav));
  const signal = new AbortController().signal;
  const result = await createTalkEngine(request).connectWaves([long, wav], signal);
  expect(request).toHaveBeenCalledOnce();
  expect(request).toHaveBeenCalledWith(origin + "/connect_waves", expect.objectContaining({
    method: "POST", headers: { "Content-Type": "application/json" }, signal,
    redirect: "error", credentials: "omit",
  }));
  const parts = JSON.parse(String(request.mock.calls[0][1]?.body)) as string[];
  expect(parts).toHaveLength(2);
  for (const [index, source] of [long, wav].entries()) {
    const bytes = Uint8Array.from(atob(parts[index]), char => char.charCodeAt(0));
    expect(bytes.buffer).toEqual(await source.arrayBuffer());
  }
  expect(await result.arrayBuffer()).toEqual(await wav.arrayBuffer());
});

test("変換中に停止したら結合を依頼せず、WAV 以外の応答も受け付けない", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("エラー"));
  const engine = createTalkEngine(request);
  const controller = new AbortController();
  const pending = engine.connectWaves([wav, wav], controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(request).not.toHaveBeenCalled();
  await expect(engine.connectWaves([wav, wav])).rejects.toThrow(/応答/);
});

test("話者順に、通常合成可能なスタイルだけを返す", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json([
    { name: "甲", styles: [
      { id: 0, name: "通常", type: "talk" },
      { id: 2, name: "歌唱", type: "sing" },
      { id: 3, name: "軽快", type: "streaming_talk" },
    ] },
    { name: "乙", styles: [{ id: 4, name: "通常" }] },
  ]));
  const signal = new AbortController().signal;
  expect(await createTalkEngine(request).listStyles(signal)).toEqual([
    { speakerName: "甲", styleName: "通常", id: 0 },
    { speakerName: "甲", styleName: "軽快", id: 3 },
    { speakerName: "乙", styleName: "通常", id: 4 },
  ]);
  expect(request).toHaveBeenCalledWith(origin + "/speakers",
    expect.objectContaining({ redirect: "error", signal, method: "GET" }));
});

test("声の照合には接続先を固定した GET だけでエンジンとトーク用の話者の識別子を取得する", async () => {
  const engineId = "074fc39e-678b-4c13-8916-ffca8d505d1d";
  const speakerUuid = "b1fccca6-87e6-424a-a658-2a2d4f15303e";
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ uuid: engineId }))
    .mockResolvedValueOnce(Response.json([{
      name: "甲", speaker_uuid: speakerUuid,
      styles: [{ id: 0, name: "通常", type: "talk" }, { id: 1, name: "歌唱", type: "sing" }],
    }]));
  const signal = new AbortController().signal;
  expect(await createTalkEngine(request).getVoiceCatalog(signal)).toEqual({
    engineId, styles: [{ speakerName: "甲", speakerUuid, styleName: "通常", id: 0 }],
  });
  const get = { method: "GET", signal, redirect: "error", credentials: "omit" };
  expect(request.mock.calls).toEqual([[origin + "/engine_manifest", get], [origin + "/speakers", get]]);
});

test("文章をクエリに正しく符号化し、合成用データをそのまま送って WAV を受け取る", async () => {
  const body = JSON.stringify(query, null, 2);
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(body))
    .mockResolvedValueOnce(new Response(wav));
  const signal = new AbortController().signal;
  const result = await createTalkEngine(request).synthesize(" あ&+?# ", 0, signal);
  const post = { method: "POST", signal, redirect: "error" };
  expect(request).toHaveBeenCalledTimes(2);
  expect(request).toHaveBeenNthCalledWith(1,
    origin + "/audio_query?speaker=0&text=+%E3%81%82%26%2B%3F%23+", expect.objectContaining(post));
  expect(request).toHaveBeenNthCalledWith(2, origin + "/synthesis?speaker=0",
    expect.objectContaining({ ...post, headers: { "Content-Type": "application/json" }, body }));
  expect(result.type).toBe("audio/wav");
  expect(await result.arrayBuffer()).toEqual(await wav.arrayBuffer());
});

test("空白だけの文章や不正なスタイル ID では通信しない", async () => {
  const request = vi.fn<typeof fetch>();
  const engine = createTalkEngine(request);
  await expect(engine.synthesize("　 ", 1)).rejects.toThrow(/文章/);
  await expect(engine.synthesize("朝", -1)).rejects.toThrow(/スタイル/);
  expect(request).not.toHaveBeenCalled();
});

test("クエリの取得中に中断すると合成しない", async () => {
  const controller = new AbortController();
  const request = vi.fn<typeof fetch>().mockImplementation(async () => {
    controller.abort();
    return Response.json(query);
  });
  await expect(createTalkEngine(request).synthesize("中断", 2, controller.signal))
    .rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledTimes(1);
});

test("通信エラーや HTTP エラーの詳細に含まれる文章を表示しない", async () => {
  const request = vi.fn<typeof fetch>()
    .mockRejectedValueOnce(new TypeError("非公開の台本"))
    .mockResolvedValueOnce(Response.json(query))
    .mockResolvedValueOnce(new Response("非公開の台本", { status: 500, statusText: "Failure" }));
  const engine = createTalkEngine(request);
  await expect(engine.synthesize("非公開の台本", 1)).rejects.toThrow(/^音声エンジンに接続できません。エンジンの起動と接続設定を確認してください。$/);
  await expect(engine.synthesize("非公開の台本", 1)).rejects.toThrow(/^音声エンジンでエラーが発生しました（HTTP 500）。$/);
});

test("壊れた話者一覧とクエリは拒否し、不正な WAV は返さない", async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json([{ name: "話者", styles: [{ name: "通常", id: "1" }] }]))
    .mockResolvedValueOnce(new Response("不正な JSON"))
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json(query))
    .mockResolvedValueOnce(new Response(new Blob(["壊れた音声".repeat(10)], { type: "audio/wav" })));
  const engine = createTalkEngine(request);
  await expect(engine.listStyles()).rejects.toThrow(/応答/);
  await expect(engine.synthesize("朝", 1)).rejects.toThrow(/応答/);
  await expect(engine.synthesize("昼", 1)).rejects.toThrow(/応答/);
  await expect(engine.synthesize("夜", 1)).rejects.toThrow(/応答/);
  expect(request).toHaveBeenCalledTimes(5);
});

test("調整した項目だけを合成に反映し、他の値や拡張データを維持する", async () => {
  const original = { ...query, pitchScale: 0.03, intonationScale: 1.2 };
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(original))
    .mockResolvedValueOnce(new Response(wav));
  const engine = createTalkEngine(request);
  await engine.synthesize("こんにちは", 1, undefined, { speedScale: 0.5, volumeScale: 0 });
  const body = request.mock.calls[1][1]?.body;
  expect(JSON.parse(String(body))).toEqual({ ...original, speedScale: 0.5, volumeScale: 0 });
});

test("調整範囲外の値や非数値を含む場合は送信しない", async () => {
  const request = vi.fn<typeof fetch>();
  const engine = createTalkEngine(request);
  for (const settings of [
    { speedScale: 0.49 }, { speedScale: 2.01 }, { pitchScale: -0.16 }, { pitchScale: 0.16 },
    { intonationScale: 2.01 }, { volumeScale: -0.01 }, { volumeScale: NaN },
    { pauseLengthScale: -0.01 }, { pauseLengthScale: 2.01 },
    { prePhonemeLength: -0.01 }, { prePhonemeLength: 1.51 },
    { postPhonemeLength: -0.01 }, { postPhonemeLength: 1.51 },
  ]) {
    await expect(engine.synthesize("確認", 2, undefined, settings)).rejects.toThrow(/範囲/);
  }
  expect(request).not.toHaveBeenCalled();
});

const a = { text: "ア", vowel: "a", vowel_length: 0.1, pitch: 4 };
const me = { text: "メ", consonant: "m", consonant_length: 0.05, vowel: "e", vowel_length: 0.2, pitch: 5 };
const pause = { text: "、", vowel: "pau", vowel_length: 0.3, pitch: 0 };
const rain = { moras: [a, me], accent: 1 };
const reading = { moras: ["ア", "メ"], accent: 1 };
const moraData = [
  { vowel: "a", initialPitch: 4, initialVowelLength: 0.1 },
  { vowel: "e", consonant: "m", initialPitch: 5, initialVowelLength: 0.2, initialConsonantLength: 0.05 },
];

test("同じ読みが続く行の後半だけを変更し、句全体の再計算結果を調整値と一緒に合成する", async () => {
  const first = { ...rain, pause_mora: { ...pause, extra: 1 } };
  const second = { ...rain, is_interrogative: true, extra: 2, moras: [a, { ...me, extra: 3 }] };
  const original = { ...query, accent_phrases: [first, second] };
  const newPause = { ...pause, vowel_length: 0.4 };
  const newMe = { ...me, consonant_length: 0.08, vowel_length: 0.12, pitch: 4.5 };
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(original.accent_phrases))
    .mockResolvedValueOnce(Response.json(original))
    .mockResolvedValueOnce(Response.json([
      { ...rain, pause_mora: newPause },
      { moras: [a, newMe], accent: 2, is_interrogative: true },
    ]))
    .mockResolvedValueOnce(new Response(wav));
  const signal = new AbortController().signal;
  const engine = createTalkEngine(request);
  const phrases = await engine.getAccentPhrases("雨、飴？", 2, signal);
  expect(phrases).toEqual([
    { ...reading, moraData, pause: "、", initialPauseLength: 0.3 },
    { ...reading, moraData, isInterrogative: true },
  ]);
  phrases[1].accent = 2;
  const result = await engine.synthesize("雨、飴？", 2, signal, { speedScale: 1.2 }, phrases);
  expect(await result.arrayBuffer()).toEqual(await wav.arrayBuffer());
  const params = "?speaker=2&text=" + encodeURIComponent("雨、飴？");
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    origin + "/accent_phrases" + params, origin + "/audio_query" + params,
    origin + "/mora_data?speaker=2", origin + "/synthesis?speaker=2",
  ]);
  for (const [, init] of request.mock.calls) {
    expect(init).toMatchObject({ method: "POST", signal, redirect: "error", credentials: "omit" });
  }
  expect(request.mock.calls[2][1]?.headers).toEqual({ "Content-Type": "application/json" });
  expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toEqual([first, { ...second, accent: 2 }]);
  expect(JSON.parse(String(request.mock.calls[3][1]?.body))).toEqual({
    ...original, speedScale: 1.2, accent_phrases: [
      { ...first, pause_mora: { ...newPause, extra: 1 } },
      { ...second, accent: 2, moras: [a, { ...newMe, extra: 3 }] },
    ],
  });
});

test("アクセント位置は各句のモーラ数までの正の整数に限り、不正な指定では通信しない", async () => {
  const request = vi.fn<typeof fetch>();
  const engine = createTalkEngine(request);
  await expect(engine.getAccentPhrases(" ", 1)).rejects.toThrow(/文章/);
  await expect(engine.getAccentPhrases("雨", -1)).rejects.toThrow(/スタイル/);
  for (const accent of [0, 1.5, 3, NaN]) {
    await expect(engine.synthesize("雨", 1, undefined, undefined, [{ ...reading, accent }]))
      .rejects.toThrow(/アクセント/);
  }
  expect(request).not.toHaveBeenCalled();
});

test("変更箇所の前で読みや句の区切りが変わったら別の句に適用しない", async () => {
  const edited = [reading, { ...reading, accent: 2 }];
  for (const phrases of [[rain], [{ ...rain, moras: [me, a] }, rain], [{ ...rain, pause_mora: pause }, rain]]) {
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ ...query, accent_phrases: phrases }));
    await expect(createTalkEngine(request).synthesize("雨飴", 0, undefined, undefined, edited)).rejects.toThrow(/読み/);
    expect(request).toHaveBeenCalledOnce();
  }
});

test("表示した位置に変更がなければ再計算せず、元のクエリをそのまま使う", async () => {
  const body = JSON.stringify({ ...query, accent_phrases: [rain] }, null, 2);
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(body))
    .mockResolvedValueOnce(new Response(wav));
  await createTalkEngine(request).synthesize("雨", 1, undefined, undefined, [reading]);
  expect(request).toHaveBeenCalledTimes(2);
  expect(request.mock.calls[1][1]?.body).toBe(body);
});

test("取得した句に保存できないモーラが一つでもあれば、読み全体を受け付けない", async () => {
  const request = vi.fn<typeof fetch>();
  const engine = createTalkEngine(request);
  for (const invalid of [{ pitch: -1 }, { vowel: "" }, { consonant: " " }, { text: "メ\n" }]) {
    request.mockResolvedValueOnce(Response.json([rain, { ...rain, moras: [a, { ...me, ...invalid }] }]));
    await expect(engine.getAccentPhrases("雨飴", 1)).rejects.toThrow(/応答/);
  }
});

test("取得した句や再計算結果に不整合があれば合成しない", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([{ ...rain, accent: 3 }]));
  const engine = createTalkEngine(request);
  await expect(engine.getAccentPhrases("雨", 1)).rejects.toThrow(/応答/);
  for (const result of [[], [rain], [{ accent: 2, moras: [me, a] }], [{ accent: 2, moras: [a, { ...me, pitch: null }] }]]) {
    request.mockResolvedValueOnce(Response.json({ ...query, accent_phrases: [rain] }))
      .mockResolvedValueOnce(Response.json(result));
    await expect(engine.synthesize("飴", 1, undefined, undefined, [{ ...reading, accent: 2 }])).rejects.toThrow(/応答/);
  }
  expect(request.mock.calls.some(([url]) => String(url).includes("/synthesis"))).toBe(false);
});

test("モーラの再計算中に中断した場合は合成しない", async () => {
  const controller = new AbortController();
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ...query, accent_phrases: [rain] }))
    .mockImplementationOnce(async () => {
      controller.abort();
      return Response.json([{ ...rain, accent: 2 }]);
    });
  await expect(createTalkEngine(request).synthesize("飴", 1, controller.signal, undefined, [{ ...reading, accent: 2 }]))
    .rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledTimes(2);
});

test("再計算後に指定値だけを適用し、未指定の値とエンジン独自の情報を保持する", async () => {
  const first = { ...rain, pause_mora: pause };
  const original = { ...query, accent_phrases: [first, rain] };
  const recalculated = {
    ...first, accent: 2,
    moras: [{ ...a, pitch: 5.5, vowel_length: 0.09 }, { ...me, consonant_length: 0.08, pitch: 4.8, extra: true }],
  };
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(original))
    .mockResolvedValueOnce(Response.json([recalculated, rain]))
    .mockResolvedValueOnce(new Response(wav));
  const data: MoraSetting[] = [{ ...moraData[0], pitch: 6.5 }, { ...moraData[1], vowelLength: 0.3, consonantLength: 0 }];
  const accents = [
    { ...reading, accent: 2, pause: "、", initialPauseLength: 0.3, pauseLength: 0, moraData: data },
    reading,
  ];
  const result = createTalkEngine(request).synthesize("雨、飴", 1, undefined, { volumeScale: 0.9 }, accents);
  data[0].pitch = 3;
  await result;
  expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual([{ ...first, accent: 2 }, rain]);
  expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toEqual({
    ...original, volumeScale: 0.9, accent_phrases: [{
      ...recalculated,
      moras: [{ ...recalculated.moras[0], pitch: 6.5 },
        { ...recalculated.moras[1], vowel_length: 0.3, consonant_length: 0 }],
      pause_mora: { ...pause, vowel_length: 0 },
    }, rain],
  });
});

test("モーラだけの調整では取得時と異なる自動位置を維持し、再計算せずに合成する", async () => {
  const current = { ...rain, accent: 2, pause_mora: pause };
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ...query, accent_phrases: [current] }))
    .mockResolvedValueOnce(new Response(wav));
  await createTalkEngine(request).synthesize("雨、", 1, undefined, undefined, [{
    ...reading, autoAccent: true, pause: "、", initialPauseLength: 0.3, pauseLength: 1,
    moraData: [{ ...moraData[0], pitch: 3, vowelLength: 0 }, { ...moraData[1], consonantLength: 0.3 }],
  }]);
  expect(request.mock.calls[1][0]).toContain("/synthesis?");
  expect(JSON.parse(String(request.mock.calls[1][1]?.body)).accent_phrases).toEqual([{
    ...current, pause_mora: { ...pause, vowel_length: 1 },
    moras: [{ ...a, pitch: 3, vowel_length: 0 }, { ...me, consonant_length: 0.3 }],
  }]);
});

test("無声の高さ、存在しない子音や無音、範囲外の指定では通信しない", async () => {
  const request = vi.fn<typeof fetch>();
  const engine = createTalkEngine(request);
  for (const settings of [
    { pitch: 2.99 }, { pitch: 6.51 }, { pitch: NaN }, { initialPitch: 0, pitch: 5 },
    { vowelLength: -0.01 }, { vowelLength: 0.301 }, { consonantLength: 0.1 },
  ]) {
    await expect(engine.synthesize("雨", 1, undefined, undefined, [{
      ...reading, moraData: [{ ...moraData[0], ...settings }, moraData[1]],
    }])).rejects.toThrow("モーラ");
  }
  await expect(engine.synthesize("雨", 1, undefined, undefined, [{ ...reading, moraData, pauseLength: 0 }]))
    .rejects.toThrow("モーラ");
  expect(request).not.toHaveBeenCalled();
});

test("同じ表記でも音素や指定対象が変われば合成せず再取得を案内する", async () => {
  const edits = [{ ...reading, moraData: [moraData[0], { ...moraData[1], consonantLength: 0.2, pitch: 5 }] }];
  for (const changed of [
    { pitch: 0 }, { vowel: "E" }, { consonant: "k" }, { consonant_length: null },
  ]) {
    const current = { ...rain, moras: [a, { ...me, ...changed }] };
    const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ ...query, accent_phrases: [current] }));
    await expect(createTalkEngine(request).synthesize("雨", 1, undefined, undefined, edits)).rejects.toThrow("取得し直し");
    expect(request).toHaveBeenCalledOnce();
  }
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json({ ...query, accent_phrases: [rain] }))
    .mockResolvedValueOnce(Response.json([{ accent: 2, moras: [a, { ...me, pitch: 0 }] }]));
  await expect(createTalkEngine(request).synthesize("雨", 1, undefined, undefined, [{ ...edits[0], accent: 2 }]))
    .rejects.toThrow("取得し直し");
  expect(request).toHaveBeenCalledTimes(2);
});

const combined = {
  ...reading, sourceEnds: [{ length: 1, initialAccent: 1 }, { length: 1, initialAccent: 1 }], moraData,
};

test("分割・結合後の区切りと位置だけで再計算し、返却後に対応する音へ手動値を戻す", async () => {
  vi.stubEnv("VITE_ENABLE_ACCENT_BOUNDARY", "true");
  try {
    const first = { moras: [a], accent: 1 };
    const second = { moras: [me], accent: 1, is_interrogative: true };
    const current = { ...rain, accent: 2 };
    const before = [{ ...rain, pause_mora: pause }, first, second, current, current];
    const split = { moras: [me], accent: 1, pause_mora: pause };
    const joined = { ...rain, is_interrogative: true };
    const recalculated = { ...joined, moras: [a, { ...me, pitch: 4.4 }] };
    const request = vi.fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ ...query, accent_phrases: before }))
      .mockResolvedValueOnce(Response.json([first, split, recalculated, current, rain]))
      .mockResolvedValueOnce(new Response(wav));
    await createTalkEngine(request).synthesize("雨、飴？雨飴", 2, undefined, undefined, [
      { accent: 1, moras: ["ア"], sourceEnds: [], moraData: [{ ...moraData[0], pitch: 5.2 }] },
      {
        accent: 1, moras: ["メ"], sourceEnds: [{ length: 2, initialAccent: 1 }],
        pause: "、", initialPauseLength: 0.3, pauseLength: 0, moraData: [{ ...moraData[1], consonantLength: 0 }],
      },
      { ...combined, isInterrogative: true, moraData: [moraData[0], { ...moraData[1], vowelLength: 0.15 }] },
      { ...reading, moraData, autoAccent: true },
      { ...reading, moraData },
    ]);
    expect(request.mock.calls[1][0]).toBe(origin + "/mora_data?speaker=2");
    expect(JSON.parse(String(request.mock.calls[1][1]?.body))).toEqual([first, split, joined, current, rain]);
    expect(JSON.parse(String(request.mock.calls[2][1]?.body))).toEqual({
      ...query, accent_phrases: [
        { ...first, moras: [{ ...a, pitch: 5.2 }] },
        { ...split, moras: [{ ...me, consonant_length: 0 }], pause_mora: { ...pause, vowel_length: 0 } },
        { ...joined, moras: [a, { ...me, pitch: 4.4, vowel_length: 0.15 }] },
        current, rain,
      ],
    });
  } finally {
    vi.unstubAllEnvs();
  }
});

test("取得時の区切り、読み、音素や句末が変わっていれば再計算にも合成にも進まない", async () => {
  vi.stubEnv("VITE_ENABLE_ACCENT_BOUNDARY", "true");
  try {
    const first = { moras: [a], accent: 1 };
    const second = { moras: [me], accent: 1 };
    for (const phrases of [
      [rain], [first, first], [first, { ...second, moras: [{ ...me, consonant: "n" }] }],
      [{ ...first, moras: [{ ...a, vowel: "A" }] }, second],
      [{ ...first, pause_mora: pause }, second], [{ ...first, is_interrogative: true }, second],
      [first, { ...second, pause_mora: pause }], [first, { ...second, is_interrogative: true }],
    ]) {
      const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json({ ...query, accent_phrases: phrases }));
      await expect(createTalkEngine(request).synthesize("雨", 1, undefined, undefined, [combined])).rejects.toThrow("読み");
      expect(request).toHaveBeenCalledOnce();
    }
  } finally {
    vi.unstubAllEnvs();
  }
});

test("区切り編集が無効なら指定を無視せず通信前に合成を断る", async () => {
  vi.stubEnv("VITE_ENABLE_ACCENT_BOUNDARY", "false");
  try {
    const request = vi.fn<typeof fetch>();
    await expect(createTalkEngine(request).synthesize("雨", 1, undefined, undefined, [combined])).rejects.toThrow("有効");
    expect(request).not.toHaveBeenCalled();
  } finally {
    vi.unstubAllEnvs();
  }
});
