import { expect, test, vi } from "vitest";
import { createSongEngine } from "./songEngine";

const origin = "http://127.0.0.1:50021";
const note = { pitch: "C♯4", start: 2, length: 1, lyric: "あ" };
const options = { tempo: 120, frameRate: 100, teacherId: 6, voiceId: 3 };
const query = {
  f0: [0], volume: [0], phonemes: [{ phoneme: "pau", frame_length: 1 }],
  volumeScale: 1, outputSamplingRate: 24000, outputStereo: false, tension: null,
};

test("歌い方と歌声に使えるスタイルを分け、エンジンのフレームレートを返す", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValueOnce(Response.json([
    { name: "甲", styles: [
      { id: 0, type: "talk", name: "通常" },
      { id: 6, type: "singing_teacher", name: "歌い方" },
      { id: 3, type: "frame_decode", name: "歌声" },
      { id: 4, type: "sing", name: "歌唱" },
    ] },
  ])).mockResolvedValueOnce(Response.json({ frame_rate: 93.75 }));
  const both = { speakerName: "甲", styleName: "歌唱", id: 4 };
  expect(await createSongEngine(request).listStyles()).toEqual({
    teachers: [{ speakerName: "甲", styleName: "歌い方", id: 6 }, both],
    voices: [{ speakerName: "甲", styleName: "歌声", id: 3 }, both],
    frameRate: 93.75,
  });
  for (const path of ["/singers", "/engine_manifest"]) {
    expect(request).toHaveBeenCalledWith(origin + path, expect.objectContaining({ method: "GET" }));
  }
});

const wav = new Blob([Uint8Array.from(atob(
  "UklGRiYAAABXQVZFZm10IBAAAAABAAEAwF0AAIC7AAACABAAZGF0YQIAAAAAAA=="
), c => c.charCodeAt(0))], { type: "audio/wav" });

test("楽譜を時間順に並べ、休符と各音符の長さを累積時刻から決めて歌声を合成する", async () => {
  const body = JSON.stringify(query, null, 2);
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(new Response(body))
    .mockResolvedValueOnce(new Response(wav));
  const signal = new AbortController().signal;
  const result = await createSongEngine(request).synthesize([
    { ...note, start: 4, length: 2 }, note,
  ], options, signal);
  expect(request).toHaveBeenCalledTimes(2);
  const post = {
    method: "POST", headers: { "Content-Type": "application/json" },
    signal, redirect: "error", credentials: "omit",
  };
  expect(request).toHaveBeenNthCalledWith(1, origin + "/sing_frame_audio_query?speaker=6",
    expect.objectContaining(post));
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
    notes: [
      { key: null, frame_length: 29, lyric: "" },
      { key: 61, frame_length: 12, lyric: "あ" },
      { key: null, frame_length: 13, lyric: "" },
      { key: 61, frame_length: 25, lyric: "あ" },
      { key: null, frame_length: 16, lyric: "" },
    ],
  });
  expect(request).toHaveBeenNthCalledWith(2, origin + "/frame_synthesis?speaker=3",
    expect.objectContaining({ ...post, body }));
  expect(await result.arrayBuffer()).toEqual(await wav.arrayBuffer());
});

test("冒頭の空小節を休符に含め、2 小節目から 3 小節目に続く単音を分割せず送る", async () => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(query))
    .mockResolvedValueOnce(new Response(wav));
  await createSongEngine(request).synthesize([{ ...note, start: 32, length: 3 }], options);
  expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
    notes: [
      { key: null, frame_length: 404, lyric: "" },
      { key: 61, frame_length: 37, lyric: "あ" },
      { key: null, frame_length: 16, lyric: "" },
    ],
  });
});

test.each([
  { pitch: "C2", key: 36 }, { pitch: "B3", key: 59 }, { pitch: "C4", key: 60 },
  { pitch: "C5", key: 72 }, { pitch: "F♯6", key: 90 }, { pitch: "C7", key: 96 },
])("単音 $pitch のノート番号を歌声合成に送る", async ({ pitch, key }) => {
  const request = vi.fn<typeof fetch>()
    .mockResolvedValueOnce(Response.json(query))
    .mockResolvedValueOnce(new Response(wav));
  await createSongEngine(request).synthesize([{ ...note, pitch }], options);
  expect(JSON.parse(String(request.mock.calls[0][1]?.body)).notes[1].key).toBe(key);
});

test("無効な入力や音符の重複は通信前にエラーにする", async () => {
  const request = vi.fn<typeof fetch>();
  const { synthesize } = createSongEngine(request);
  await expect(synthesize([], options)).rejects.toThrow(/音符/);
  await expect(synthesize([note, note], options)).rejects.toThrow(/重な/);
  await expect(synthesize([{ ...note, pitch: "H4" }], options)).rejects.toThrow(/音高/);
  await expect(synthesize([{ ...note, pitch: "B1" }], options)).rejects.toThrow(/音高/);
  await expect(synthesize([{ ...note, pitch: "C♯7" }], options)).rejects.toThrow(/音高/);
  await expect(synthesize([{ ...note, lyric: " " }], options)).rejects.toThrow(/歌詞/);
  await expect(synthesize([{ ...note, length: 0 }], options)).rejects.toThrow(/長さ/);
  await expect(synthesize([note], { ...options, tempo: 0 })).rejects.toThrow(/テンポ/);
  await expect(synthesize([note], { ...options, voiceId: -1 })).rejects.toThrow(/歌声/);
  expect(request).not.toHaveBeenCalled();
});

test("中断、不正な応答、通信失敗のときは合成を続けず歌詞を表示しない", async () => {
  const controller = new AbortController();
  const request = vi.fn<typeof fetch>()
    .mockImplementationOnce(async () => {
      controller.abort();
      return Response.json(query);
    })
    .mockResolvedValueOnce(Response.json({ ...query, volume: [] }))
    .mockResolvedValueOnce(Response.json({ ...query, phonemes: [null] }))
    .mockResolvedValueOnce(new Response("歌詞の詳細", { status: 400 }))
    .mockRejectedValueOnce(new Error("歌詞の詳細"));
  const { synthesize } = createSongEngine(request);
  await expect(synthesize([note], options, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  await expect(synthesize([note], options)).rejects.toThrow(/応答/);
  await expect(synthesize([note], options)).rejects.toThrow(/応答/);
  await expect(synthesize([note], options)).rejects.toThrow(/^音声エンジンでエラーが発生しました（HTTP 400）。$/);
  await expect(synthesize([note], options)).rejects.toThrow(/^音声エンジンに接続できません。エンジンの起動と接続設定を確認してください。$/);
  expect(request).toHaveBeenCalledTimes(5);
});
