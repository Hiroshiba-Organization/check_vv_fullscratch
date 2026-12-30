// main から取得してローカルで実行する。台帳は変更しない。
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { argv } from "node:process";
import console from "node:console";

const [, , number, mode] = argv;
if (!/^[1-9]\d*$/.test(number) || !["--dry-run", "--publish"].includes(mode))
  throw new Error("PR 番号と --dry-run または --publish が必要です");
const repo = "repos/Hiroshiba-Organization/check_vv_fullscratch";
const api = (...args) => execFileSync("gh", ["api", ...args], { encoding: "utf8" });
const pr = JSON.parse(api(repo + "/pulls/" + number));
const path = ".context/compound-engineering/afg/ledger.jsonl";
const records = readFileSync(path, "utf8").trim().split("\n").map(line => JSON.parse(line));
const review = records.findLast(r => r.event === "receipt" && r.kind === "review" &&
  r.subject === "pr:" + number && r.head === pr.head.sha);
const state = review?.ok === true ? "success" : "failure";
console.log("PR", number, pr.head.sha, state);
if (mode === "--publish") {
  api(repo + "/statuses/" + pr.head.sha, "-f", "context=ai-review/pr-" + number,
    "-f", "state=" + state, "-f", "description=afg 独立レビューの判定");
}
