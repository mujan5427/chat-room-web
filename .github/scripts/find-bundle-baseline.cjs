// Absence, expiry, or API failures must not prevent reporting the PR's sizes.
module.exports = async function findBundleBaseline({ github, context, core }) {
  try {
    for await (const { data } of github.paginate.iterator(github.rest.actions.listWorkflowRuns, {
      ...context.repo, workflow_id: 'release.yml', branch: 'master', event: 'push', status: 'success', per_page: 100,
    })) {
      for (const run of data) {
        const artifacts = await github.paginate(github.rest.actions.listWorkflowRunArtifacts, {
          ...context.repo, run_id: run.id, per_page: 100,
        });
        const baseline = artifacts.find((artifact) => artifact.name === 'bundle-baseline' && !artifact.expired);
        if (baseline) {
          core.setOutput('run-id', String(run.id));
          core.info(`Using master bundle baseline from run ${run.id} (${run.head_sha})`);
          return;
        }
      }
    }
    core.info('No successful master bundle baseline is available yet.');
  } catch (error) {
    core.warning(`Unable to fetch master baseline; differences will show –: ${error.message}`);
  }
};
