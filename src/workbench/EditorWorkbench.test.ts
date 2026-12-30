// @vitest-environment jsdom
import { mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import EditorWorkbench from "./EditorWorkbench.vue";

afterEach(() => { vi.unstubAllEnvs(); });

test.each([undefined, "false"])("フラグが %s のときはトークだけを表示する", flag => {
  vi.stubEnv("VITE_ENABLE_SONG", flag);
  const app = mount(EditorWorkbench);
  expect(app.get("h1").text()).toBe("トーク");
  expect(app.find("nav").exists()).toBe(false);
  app.unmount();
});

test("切り替え後も両方の入力と音符の選択を保持する", async () => {
  vi.stubEnv("VITE_ENABLE_SONG", "true");
  const app = mount(EditorWorkbench);
  await app.get("#line-0").setValue("おはよう");
  const [talk, song] = app.findAll("nav button");
  await song.trigger("click");
  expect(app.get("h1").text()).toBe("ソング");
  await app.get("td button").trigger("click");
  await app.get<HTMLInputElement>(".properties input").setValue("あ");
  await talk.trigger("click");
  expect(app.get<HTMLInputElement>("#line-0").element.value).toBe("おはよう");
  await song.trigger("click");
  expect(app.get<HTMLInputElement>(".properties input").element.value).toBe("あ");
  app.unmount();
});
