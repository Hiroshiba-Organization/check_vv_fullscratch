// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import type { SongEngine } from "../service/songEngine";
import type { TalkEngine } from "../service/talkEngine";
import EditorWorkbench from "./EditorWorkbench.vue";

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

test("画面を切り替え、編集データを開き直しても、各エンジンは一度だけ生成し接続は明示操作で行う", async () => {
  vi.stubEnv("VITE_ENABLE_SONG", "true");
  const request = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", request);
  const style = { id: 1, speakerName: "甲", styleName: "通常" };
  const talkStyles = vi.fn(async () => [style]);
  const songStyles = vi.fn(async () => ({ teachers: [style], voices: [style], frameRate: 100 }));
  const talk = vi.fn((): TalkEngine => ({
    listStyles: talkStyles,
    synthesize: vi.fn<TalkEngine["synthesize"]>(),
    connectWaves: vi.fn<TalkEngine["connectWaves"]>(),
  }));
  const song = vi.fn((): SongEngine => ({
    listStyles: songStyles, synthesize: vi.fn<SongEngine["synthesize"]>(),
  }));
  const app = mount(EditorWorkbench, { props: { engineFactories: { talk, song } } });
  async function click(name: string) {
    await app.findAll("button").find(item => item.text() === name)!.trigger("click");
    await flushPromises();
  }
  expect(talk).toHaveBeenCalledOnce();
  expect(song).not.toHaveBeenCalled();
  await click("ソング");
  expect(song).toHaveBeenCalledOnce();
  expect(talkStyles).not.toHaveBeenCalled();
  expect(songStyles).not.toHaveBeenCalled();
  await click("エンジンに接続");
  await click("トーク");
  await click("エンジンに接続");
  await click("ソング");
  expect(app.find("#song-voice").exists()).toBe(true);

  const data = new TextEncoder().encode(JSON.stringify({
    format: "vv-fullscratch", version: 1, talk: [{ text: "新しい台本" }],
  }));
  vi.spyOn(window, "confirm").mockReturnValue(true);
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementationOnce(function (this: HTMLInputElement) {
    Object.defineProperty(this, "files", { value: [{ size: data.byteLength, arrayBuffer: async () => data.buffer }] });
    this.dispatchEvent(new Event("change"));
  });
  await click("編集データを開く");
  expect(app.find("#song-voice").exists()).toBe(false);
  expect(songStyles).toHaveBeenCalledOnce();
  await click("エンジンに接続");
  await click("トーク");
  expect(app.get<HTMLInputElement>("#line-0").element.value).toBe("新しい台本");
  expect(talkStyles).toHaveBeenCalledOnce();
  await click("エンジンに接続");
  expect(talkStyles).toHaveBeenCalledTimes(2);
  expect(songStyles).toHaveBeenCalledTimes(2);
  expect(talk).toHaveBeenCalledOnce();
  expect(song).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
  app.unmount();
});
