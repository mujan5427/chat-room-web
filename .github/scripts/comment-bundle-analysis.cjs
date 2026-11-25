module.exports = async function commentBundleAnalysis({ github, context, summaryPath = '.next/diagnostics/bundle-analysis/summary.md' }) {
  const { readFile } = await import('node:fs/promises');
  const { data: pull } = await github.rest.pulls.get({ ...context.repo, pull_number: context.issue.number });
  // A slow older check can finish after a newer run has already posted its report.
  if (pull.head.sha !== context.payload.pull_request.head.sha) return;
  const marker = '<!-- awa-bundle-analysis -->';
  const summary = await readFile(summaryPath, 'utf8');
  const body = `${summary}\nCommit: ${context.payload.pull_request.head.sha}\n[Workflow run](${context.serverUrl}/${context.repo.owner}/${context.repo.repo}/actions/runs/${context.runId})`;
  const params = { ...context.repo, issue_number: context.issue.number };
  const comments = await github.paginate(github.rest.issues.listComments, { ...params, per_page: 100 });
  const existing = comments.find((comment) => comment.user?.type === 'Bot' && comment.body?.startsWith(marker));
  if (existing) {
    await github.rest.issues.updateComment({ ...context.repo, comment_id: existing.id, body });
  } else {
    await github.rest.issues.createComment({ ...params, body });
  }
};
