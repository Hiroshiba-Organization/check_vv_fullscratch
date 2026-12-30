import { expect, test, vi } from "vitest";
import { createEngineServices } from "./engineServices";
import { createTalkEngine } from "./talkEngine";

test("既定のエンジンはワークベンチ内で再利用し、別のワークベンチとは共有しない", () => {
  const first = createEngineServices();
  const second = createEngineServices();
  expect(first.talk).toBe(first.talk);
  expect(first.song).toBe(first.song);
  expect(first.talk).not.toBe(second.talk);
  expect(first.song).not.toBe(second.song);
});

test("片方の実装だけを差し替え、初めて利用するまで生成しない", () => {
  const request = vi.fn<typeof fetch>();
  const talk = vi.fn(() => createTalkEngine(request));
  const engines = createEngineServices({ talk });
  expect(engines.song.listStyles).toBeTypeOf("function");
  expect(talk).not.toHaveBeenCalled();
  expect(engines.talk).toBe(engines.talk);
  expect(talk).toHaveBeenCalledOnce();
  expect(request).not.toHaveBeenCalled();
});
