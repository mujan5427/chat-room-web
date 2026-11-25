// Migrate legacy release identifiers without changing the tagged Git objects.
// Version selection for new releases remains exclusively semantic-release's job.
module.exports = async function normalizeReleaseTags({ github, context, core }) {
  const repo = context.repo;
  const legacyVersion = /^v(\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?(?:\+[0-9A-Za-z.-]+)?)$/;
  const tags = await github.paginate(github.rest.repos.listTags, { ...repo, per_page: 100 });
  const releases = await github.paginate(github.rest.repos.listReleases, { ...repo, per_page: 100 });

  for (const tag of tags) {
    const match = legacyVersion.exec(tag.name);
    if (!match) continue;
    const version = match[1];
    const linked = releases.filter((release) => release.tag_name === tag.name);
    if (linked.some((release) => release.immutable)) {
      throw new Error(`Cannot normalize immutable release ${tag.name}`);
    }
    if (linked.length && releases.some((release) => release.tag_name === version)) {
      throw new Error(`Both ${tag.name} and ${version} already have releases`);
    }

    const oldRef = await github.rest.git.getRef({ ...repo, ref: `tags/${tag.name}` });
    let newRef;
    try {
      newRef = await github.rest.git.getRef({ ...repo, ref: `tags/${version}` });
    } catch (error) {
      if (error.status !== 404) throw error;
    }
    if (newRef && newRef.data.object.sha !== oldRef.data.object.sha) {
      throw new Error(`Refusing to replace ${version}: its Git object differs from ${tag.name}`);
    }
    if (!newRef) {
      await github.rest.git.createRef({
        ...repo, ref: `refs/tags/${version}`, sha: oldRef.data.object.sha,
      });
    }
    for (const release of linked) {
      // Update the existing release, preserving its ID, notes, and assets.
      await github.rest.repos.updateRelease({
        ...repo, release_id: release.id, tag_name: version, name: version,
      });
    }

    // Do not delete a legacy ref if either ref moved during migration.
    const currentOld = await github.rest.git.getRef({ ...repo, ref: `tags/${tag.name}` });
    const currentNew = await github.rest.git.getRef({ ...repo, ref: `tags/${version}` });
    if ([currentOld, currentNew].some((ref) => ref.data.object.sha !== oldRef.data.object.sha)) {
      throw new Error(`Tag changed during normalization of ${tag.name}`);
    }
    await github.rest.git.deleteRef({ ...repo, ref: `tags/${tag.name}` });
    core.info(`Normalized ${tag.name} to ${version}`);
  }
};
