#!/usr/bin/env node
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
  assert.equal(reason({ ...pr, changedFiles: 2 },
    [{ filename: "AGENTS.md" }, { filename: ".github/scripts/queue.mjs" }], run, review), undefined);
});
test("対象外の投稿者、fork、競合、下書き、投入済み、Issue 不備を除外", () => {
  for (const patch of [
    { author: { login: "other" } }, { headRepository: null }, { baseRefName: "develop" },
    { mergeable: "UNKNOWN" }, { isDraft: true }, { isInMergeQueue: true }, { state: "CLOSED" },
    { closingIssuesReferences: { nodes: [] } }, { changedFiles: 2 },
  ]) assert.ok(reason({ ...pr, ...patch }, files, run, review));
});
test("指示書、CI、開発設定、依存関係などにも Verify と独立レビューの成功が必要", () => {
  for (const filename of [
    "AGENTS.md", "src/editor/AGENTS.md", ".github/AGENTS.md",
    ".github/workflows/verify.yml", ".github/actions/setup/action.yml", ".github/scripts/queue.mjs",
    ".codex/config.toml", "CLAUDE.md", ".devcontainer/devcontainer.json",
    ".gitignore", ".github/CODEOWNERS", "tsconfig.json", "vite.config.ts",
    "eslint.config.js", "vitest.config.ts", "package.json", "pnpm-lock.yaml", "pnpm-workspace.yaml",
    "scripts/build.mjs", "bin/setup", "Dockerfile", ".husky/pre-commit", ".editorconfig",
    "node_modules/example/index.js", "src/editor.test.ts", "assets/icon.png", ".gitmodules",
    "改行\nを含むファイル", "docs/compound.yaml", "docs/contract.yaml", "docs/HUMAN-MESSAGE.md",
  ]) {
    const changes = [{ filename }];
    assert.equal(reason(pr, changes, run, review), undefined, filename);
    assert.ok(reason(pr, changes, undefined, review), filename);
    assert.ok(reason(pr, changes, { ...run, conclusion: "failure" }, review), filename);
    assert.ok(reason(pr, changes, { ...run, conclusion: "skipped" }, review), filename);
    assert.ok(reason(pr, changes, run, undefined), filename);
    assert.ok(reason(pr, changes, run, { ...review, state: "failure" }), filename);
    assert.ok(reason({ ...pr, changedFiles: 2 },
      [...changes, { filename: "HUMAN-MESSAGE.md" }], run, review), filename);
  }
});
test("保護ファイルの混在、移動、移動元の欠落を除外する", () => {
  const moved = { filename: "AGENTS.md", status: "renamed" };
  assert.equal(reason(pr, [{ ...moved, previous_filename: ".github/AGENTS.md" }], run, review), undefined);
  assert.ok(reason(pr, [moved], run, review));
  for (const filename of [
    ".compound-engineering", ".compound-engineering/config.yaml", ".compound-engineering/AGENTS.md",
    "compound.yaml", "contract.yaml", "HUMAN-MESSAGE.md",
  ]) {
    assert.ok(reason(pr, [{ filename }], run, review), filename);
    assert.ok(reason(pr, [{ ...moved, previous_filename: filename }], run, review), filename);
    assert.ok(reason(pr, [{ ...moved, filename, previous_filename: ".github/AGENTS.md" }], run, review), filename);
    assert.ok(reason({ ...pr, changedFiles: 2 },
      [{ filename: ".github/scripts/queue.mjs" }, { filename }], run, review), filename);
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
