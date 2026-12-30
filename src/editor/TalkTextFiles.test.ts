// @vitest-environment jsdom
import { flushPromises, mount } from "@vue/test-utils";
import { afterEach, expect, test, vi } from "vitest";
import TalkEditor from "./TalkEditor.vue";

afterEach(() => { vi.restoreAllMocks(); });

function selectFile(content: Promise<ArrayBuffer>) {
  vi.spyOn(HTMLInputElement.prototype, "click").mockImplementationOnce(function (this: HTMLInputElement) {
    expect(this.type).toBe("file");
    Object.defineProperty(this, "files", { value: [{ size: 10, arrayBuffer: () => content }] });
    this.dispatchEvent(new Event("change"));
  });
}

test("置き換えを取り消すと元の台本が残り、確認すると選んだ台本を編集できる", async () => {
  const editor = mount(TalkEditor, { attachTo: document.body });
  await editor.get("input").setValue("元の台本");
  const confirm = vi.spyOn(window, "confirm").mockReturnValueOnce(false).mockReturnValueOnce(true);
  const text = new TextEncoder().encode("次の台本\n").buffer;
  selectFile(Promise.resolve(text));
  await editor.get(".text-files button").trigger("click");
  await flushPromises();
  expect(editor.get("input").element.value).toBe("元の台本");

  selectFile(Promise.resolve(text));
  await editor.get(".text-files button").trigger("click");
  await flushPromises();
  expect(confirm).toHaveBeenCalledTimes(2);
  expect(editor.findAll("input").map(row => row.element.value)).toEqual(["次の台本", ""]);
  expect(document.activeElement).toBe(editor.get("input").element);
  await editor.get("input").trigger("keydown", { key: "Enter" });
  expect(editor.findAll("input")).toHaveLength(3);
  editor.unmount();
});

test("読み込み中に編集した場合と復号失敗時は元の台本を保持する", async () => {
  const editor = mount(TalkEditor);
  let finish!: (value: ArrayBuffer) => void;
  selectFile(new Promise(resolve => { finish = resolve; }));
  await editor.get(".text-files button").trigger("click");
  await editor.get("input").setValue("編集中");
  finish(new TextEncoder().encode("別の台本").buffer);
  await flushPromises();
  expect(editor.get("input").element.value).toBe("編集中");
  expect(editor.get('[role="alert"]').text()).toContain("編集");

  selectFile(Promise.resolve(new Uint8Array([0xff]).buffer));
  await editor.get(".text-files button").trigger("click");
  await flushPromises();
  expect(editor.get("input").element.value).toBe("編集中");
  expect(editor.get('[role="alert"]').text()).toContain("UTF-8");
  editor.unmount();
});
