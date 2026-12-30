import assert from "node:assert/strict";
import test from "node:test";
import { reason } from "./queue.mjs";

const repository = { nameWithOwner: "Hiroshiba-Organization/check_vv_fullscratch" };
const pr = {
  number: 7, state: "OPEN", isDraft: false, isInMergeQueue: false,
  author: { login: "Hiroshiba" }, baseRefName: "main", headRepository: repository,
  headRefOid: "abc", mergeable: "MERGEABLE", changedFiles: 1,
  reviewThreads: { pageInfo: { hasNextPage: false }, nodes: [] },
  closingIssuesReferences: { nodes: [{ repository }] },
};
const files = [{ filename: "src/editor.vue" }];
const review = { creator: { login: "Hiroshiba" }, context: "ai-review/pr-7", state: "success" };
const run = {
  conclusion: "success", status: "completed", head_sha: "abc", event: "pull_request",
  head_repository: { full_name: repository.nameWithOwner }, pull_requests: [{ number: 7 }],
};

test("同一リポジトリの Issue と最新 CI と AI 判定が揃う場合に許可", () => {
  assert.equal(reason(pr, files, run, review), undefined);
  assert.equal(reason(pr, [{ filename: "package.json" }], run, review), undefined);
});
test("対象外の投稿者、fork、競合、下書き、投入済み、Issue 不備を除外", () => {
  for (const patch of [
    { author: { login: "other" } }, { headRepository: null }, { baseRefName: "develop" },
    { mergeable: "UNKNOWN" }, { isDraft: true }, { isInMergeQueue: true }, { state: "CLOSED" },
    { closingIssuesReferences: { nodes: [] } }, { changedFiles: 2 },
  ]) assert.ok(reason({ ...pr, ...patch }, files, run, review));
});
test("各階層の AGENTS.md にも通常の投入条件を適用する", () => {
  for (const filename of ["AGENTS.md", "src/editor/AGENTS.md"]) {
    const changes = [{ filename }];
    assert.equal(reason(pr, changes, run, review), undefined);
    assert.ok(reason(pr, changes, { ...run, conclusion: "failure" }, review));
    assert.ok(reason(pr, changes, run, undefined));
    assert.ok(reason(pr, changes, run, { ...review, state: "failure" }));
    assert.ok(reason({ ...pr, changedFiles: 2 },
      [...changes, { filename: "HUMAN-MESSAGE.md" }], run, review));
    assert.ok(reason(pr, [{ filename, status: "renamed", previous_filename: ".github/queue.md" }], run, review));
  }
});
test("保護ファイルは移動元も確認する", () => {
  for (const filename of [".github/workflows/a.yml", ".compound-engineering/config.yaml",
    "compound.yaml", "HUMAN-MESSAGE.md", ".github/AGENTS.md", ".compound-engineering/AGENTS.md"]) {
    assert.ok(reason(pr, [{ filename }], run, review));
    assert.ok(reason(pr, [{ ...files[0], status: "renamed", previous_filename: filename }], run, review));
  }
});
test("未完了、失敗、古いコミット、別 PR の CI では投入しない", () => {
  assert.ok(reason(pr, files, undefined, review));
  for (const patch of [
    { head_sha: "old" }, { conclusion: "failure" }, { status: "in_progress" },
    { pull_requests: [{ number: 8 }] }, { event: "merge_group" }, { head_repository: null },
  ]) assert.ok(reason(pr, files, { ...run, ...patch }, review));
});
test("AI 判定なし、失敗、別 PR、別アカウントでは投入しない", () => {
  assert.ok(reason(pr, files, run));
  for (const patch of [
    { state: "failure" }, { context: "ai-review/pr-8" }, { creator: { login: "other" } },
  ]) assert.ok(reason(pr, files, run, { ...review, ...patch }));
});
test("未解決の指摘や未取得のレビューがあれば保留", () => {
  for (const reviewThreads of [
    { pageInfo: { hasNextPage: true } },
    { pageInfo: { hasNextPage: false }, nodes: [{ isResolved: false }] },
  ]) assert.ok(reason({ ...pr, reviewThreads }, files, run, review));
});
