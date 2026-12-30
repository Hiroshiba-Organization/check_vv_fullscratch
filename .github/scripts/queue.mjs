import console from "node:console";
import { execFileSync } from "node:child_process";
import { env, argv } from "node:process";
import { pathToFileURL } from "node:url";

const repo = "Hiroshiba-Organization/check_vv_fullscratch";
const protectedPath = /^(?:\.github\/|\.compound-engineering\/|compound\.yaml$|HUMAN-MESSAGE\.md$)|(?:^|\/)AGENTS\.md$/i;

export function reason(pr, files, run, review) {
  if (!pr || pr.state !== "OPEN" || pr.isDraft || pr.isInMergeQueue ||
      pr.author?.login !== "Hiroshiba" || pr.baseRefName !== "main" ||
      pr.headRepository?.nameWithOwner !== repo || pr.mergeable !== "MERGEABLE")
    return "投稿者・ブランチ・マージ可否が条件外です";
  if (!pr.closingIssuesReferences.nodes.some(i => i.repository.nameWithOwner === repo))
    return "同じリポジトリの Issue との紐づけがありません";
  if (pr.reviewThreads.pageInfo.hasNextPage || pr.reviewThreads.nodes.some(t => !t.isResolved))
    return "未解決または未確認のレビューがあります";
  if (!files.length || files.length !== pr.changedFiles ||
      files.some(f => !f.filename || protectedPath.test(f.filename) ||
        (f.status === "renamed" && !f.previous_filename) ||
        (f.previous_filename && protectedPath.test(f.previous_filename))))
    return "人の確認対象、または変更一覧が不完全です";
  if (review?.creator?.login !== "Hiroshiba" || review.state !== "success" ||
      review.context !== "ai-review/pr-" + pr.number)
    return "最新コミットに AI のマージ可判定がありません";
  if (!run || run.conclusion !== "success" || run.status !== "completed" ||
      run.head_sha !== pr.headRefOid || run.event !== "pull_request" ||
      run.head_repository?.full_name !== repo ||
      !run.pull_requests.some(p => p.number === pr.number))
    return "最新コミットに対応する Verify の成功を確認できません";
}

function gh(...args) {
  return JSON.parse(execFileSync("gh", ["api", ...args], {
    encoding: "utf8", maxBuffer: 16 * 1024 * 1024,
  }));
}

const query = `query($number: Int!) {
  repository(owner:"Hiroshiba-Organization",name:"check_vv_fullscratch"){
    pullRequest(number:$number){
      id number state isDraft isInMergeQueue author{login} baseRefName
      headRepository{nameWithOwner} headRefOid mergeable changedFiles
      reviewThreads(first:100){pageInfo{hasNextPage} nodes{isResolved}}
      closingIssuesReferences(first:100){nodes{repository{nameWithOwner}}}
    }
  }
}`;

function enqueue() {
  const number = env.PR_NUMBER || env.REVIEW_CONTEXT?.match(/^ai-review\/pr-([1-9]\d*)$/)?.[1];
  if (env.GITHUB_REPOSITORY !== repo || !/^[1-9]\d*$/.test(number))
    throw new Error("対象リポジトリまたは PR 番号を確認できません");

  const api = "repos/" + repo;
  const read = () => gh("graphql", "-f", "query=" + query, "-F", "number=" + number)
    .data.repository.pullRequest;
  const original = read();
  if (!original || original.isInMergeQueue || original.state !== "OPEN") return;
  const files = gh("--paginate", "--slurp", api + "/pulls/" + number + "/files?per_page=100").flat();
  const sha = original.headRefOid;
  const [run] = gh(api + "/actions/workflows/verify.yml/runs?event=pull_request&per_page=1&head_sha=" + sha).workflow_runs;
  // 最新順。後から取り消された成功判定は使わない。
  const review = gh(api + "/commits/" + sha + "/statuses?per_page=100")
    .find(s => s.context === "ai-review/pr-" + number);
  const pr = read();
  if (pr?.headRefOid !== sha) throw new Error("判定中に PR が更新されました");
  const skip = reason(pr, files, run, review);
  if (skip) return console.log(skip);
  const { jobs } = gh(api + "/actions/runs/" + run.id + "/attempts/" + run.run_attempt + "/jobs");
  if (!jobs.some(j => j.name === "verify" && j.conclusion === "success" &&
      j.steps.some(s => s.name === "アプリの検証" && s.conclusion === "success")))
    return console.log("アプリの検証が完了していません");
  const mutation = `mutation($id:ID!, $sha:GitObjectID!) {
    enqueuePullRequest(input:{pullRequestId:$id,expectedHeadOid:$sha}){
      mergeQueueEntry{id}
    }
  }`;
  const result = gh("graphql", "-f", "query=" + mutation, "-f", "id=" + pr.id, "-f", "sha=" + sha);
  if (!result.data.enqueuePullRequest.mergeQueueEntry?.id) throw new Error("投入を確認できません");
  console.log("マージキューに投入しました", number, sha);
}

if (argv[1] && import.meta.url === pathToFileURL(argv[1]).href) enqueue();
