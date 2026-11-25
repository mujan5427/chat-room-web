import { describe, expect, it, vi } from "vitest";
import normalize from "../.github/scripts/normalize-release-tags.cjs";

function fixture({ canonicalSha, immutable = false, failUpdate = false } = {}) {
  const refs = new Map([["tags/v1.0.0", "tag-object-sha"]]);
  if (canonicalSha) refs.set("tags/1.0.0", canonicalSha);
  const release = { id: 123, tag_name: "v1.0.0", name: "v1.0.0", body: "release notes", assets: ["asset"], immutable };
  const listTags = vi.fn();
  const listReleases = vi.fn();
  const github = {
    paginate: async (method) => method === listTags
      ? [...refs.keys()].map((ref) => ({ name: ref.slice(5) })) : [release],
    rest: {
      repos: {
        listTags, listReleases,
        updateRelease: vi.fn(async ({ tag_name, name }) => {
          if (failUpdate) throw new Error("release update denied");
          Object.assign(release, { tag_name, name });
        }),
      },
      git: {
        getRef: vi.fn(async ({ ref }) => {
          if (!refs.has(ref)) throw Object.assign(new Error("not found"), { status: 404 });
          return { data: { object: { sha: refs.get(ref) } } };
        }),
        createRef: vi.fn(async ({ ref, sha }) => { refs.set(ref.slice(5), sha); }),
        deleteRef: vi.fn(async ({ ref }) => { refs.delete(ref); }),
      },
    },
  };
  return { github, refs, release, context: { repo: { owner: "owner", repo: "repo" } }, core: { info: vi.fn() } };
}

describe("legacy release migration", () => {
  it("preserves the tagged Git object, release ID, notes, and assets and is repeatable", async () => {
    const f = fixture();
    await normalize(f);
    expect([...f.refs]).toEqual([["tags/1.0.0", "tag-object-sha"]]);
    expect(f.release).toMatchObject({ id: 123, tag_name: "1.0.0", name: "1.0.0", body: "release notes", assets: ["asset"] });
    await normalize(f);
    expect(f.github.rest.git.createRef).toHaveBeenCalledTimes(1);
    expect(f.github.rest.repos.updateRelease).toHaveBeenCalledTimes(1);
  });

  it("refuses a canonical tag pointing to another object without changing either tag", async () => {
    const f = fixture({ canonicalSha: "different-sha" });
    await expect(normalize(f)).rejects.toThrow("Git object differs");
    expect(f.github.rest.git.deleteRef).not.toHaveBeenCalled();
    expect(f.github.rest.repos.updateRelease).not.toHaveBeenCalled();
  });

  it("retains the old tag when updating the release fails and can resume", async () => {
    const f = fixture({ failUpdate: true });
    await expect(normalize(f)).rejects.toThrow("release update denied");
    expect(f.refs.get("tags/v1.0.0")).toBe("tag-object-sha");
    expect(f.refs.get("tags/1.0.0")).toBe("tag-object-sha");
    expect(f.github.rest.git.deleteRef).not.toHaveBeenCalled();
    f.github.rest.repos.updateRelease.mockImplementation(async ({ tag_name, name }) => {
      Object.assign(f.release, { tag_name, name });
    });
    await normalize(f);
    expect([...f.refs]).toEqual([["tags/1.0.0", "tag-object-sha"]]);
    expect(f.github.rest.git.createRef).toHaveBeenCalledTimes(1);
  });

  it("stops before making changes to an immutable release", async () => {
    const f = fixture({ immutable: true });
    await expect(normalize(f)).rejects.toThrow("immutable release");
    expect(f.github.rest.git.createRef).not.toHaveBeenCalled();
    expect(f.github.rest.git.deleteRef).not.toHaveBeenCalled();
  });

  it("does not delete a legacy tag if it moves during migration", async () => {
    const f = fixture();
    f.github.rest.repos.updateRelease.mockImplementation(async () => {
      f.refs.set("tags/v1.0.0", "moved-sha");
    });
    await expect(normalize(f)).rejects.toThrow("Tag changed during normalization");
    expect(f.github.rest.git.deleteRef).not.toHaveBeenCalled();
  });
});
