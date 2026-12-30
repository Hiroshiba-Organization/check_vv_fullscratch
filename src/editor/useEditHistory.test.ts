import { afterEach, expect, test, vi } from "vitest";
import { useEditHistory } from "./useEditHistory";

afterEach(() => { vi.restoreAllMocks(); });

test("直近の 100 操作を逆順に戻し、順方向にやり直す。初期化するとどちらも残らない", () => {
  const restore = vi.fn();
  const history = useEditHistory<number>(restore);
  for (let index = 0; index < 101; index++) history.record(index, index + 1);
  for (let index = 101; index > 1; index--) {
    history.undo();
    expect(restore).toHaveBeenLastCalledWith(index, index - 1);
  }
  history.undo();
  expect(restore).toHaveBeenCalledTimes(100);
  expect(history.canUndo.value).toBe(false);
  history.redo();
  expect(restore).toHaveBeenLastCalledWith(1, 2);
  expect(history.canUndo.value).toBe(true);
  expect(history.canRedo.value).toBe(true);
  history.clear();
  history.undo();
  history.redo();
  expect(restore).toHaveBeenCalledTimes(101);
  expect(history.canUndo.value).toBe(false);
  expect(history.canRedo.value).toBe(false);
});

test("同じ項目の 1 秒以内の連続編集は最初と最後を保持し、間隔・項目・フォーカスで区切る", () => {
  const now = vi.spyOn(performance, "now").mockReturnValue(0);
  const restore = vi.fn();
  const history = useEditHistory<number>(restore);
  history.record(0, 1, "文章");
  now.mockReturnValue(1000);
  history.record(1, 2, "文章");
  now.mockReturnValue(2001);
  history.record(2, 3, "文章");
  history.record(3, 4, "音量");
  history.endGroup();
  history.record(4, 5, "音量");
  for (let i = 0; i < 4; i++) history.undo();
  history.redo();
  expect(restore.mock.calls).toEqual([[5, 4], [4, 3], [3, 2], [2, 0], [0, 2]]);
  history.record(2, 6, "文章");
  expect(history.canRedo.value).toBe(false);
  history.undo();
  expect(restore).toHaveBeenLastCalledWith(6, 2);
});
