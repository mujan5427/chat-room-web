# Git Workflow

## 1. Branch Strategy

- Each task must be implemented in its own dedicated branch.
- Never implement tasks directly on `master` or other protected branches.
- Always create a new branch from the latest `master`.
- Before creating a branch, check the current Git status.
- Never overwrite, discard, or commit unrelated pre-existing changes.
- If a branch for the same task already exists, reuse it instead of creating another branch.

### Branch Naming Convention

Use the following format:

`<type>/<task-id>`

Supported types:

- `feat/`: New features
- `fix/`: Bug fixes
- `refactor/`: Code refactoring
- `test/`: Test-related changes
- `chore/`: Maintenance tasks
- `docs/`: Documentation changes

Examples:

- `feat/FE-123`
- `fix/FE-124`
- `refactor/FE-125`

## 2. Commit Convention

Follow Conventional Commits.

Format:

`<type>(<scope>): <description>`

Examples:

- `feat(profile): add user profile page`
- `fix(auth): handle expired access token`
- `refactor(api): simplify request handling`
- `test(auth): add login integration tests`
- `chore(deps): update dependencies`

Rules:

- Commit only changes related to the assigned task.
- Keep commits logically organized and focused.
- Do not include unrelated files or changes.
- Do not use vague messages such as "update", "fix", or "changes".
- Do not amend existing commits unless explicitly instructed.
- Never use `git push --force` or rewrite shared branch history.
- Do not bypass Git hooks or validation checks.

## 3. Pre-Commit Validation

Before creating commits:

1. Run all required static analysis checks.
2. Run relevant unit and integration tests.
3. Run required E2E tests.
4. Run the production build.
5. Review `git diff` and `git diff --cached`.
6. Verify that all modified files belong to the assigned task scope.
7. Ensure no unrelated or prohibited files have been modified.

If any required validation fails:

- Fix the issue before committing.
- Do not disable, weaken, or remove existing tests or validation rules to achieve a passing result.
- Do not commit or create a PR if required checks remain unresolved.
- Report blockers if they cannot be resolved.

## 4. Commit & Push

After all required validations pass:

1. Stage only files related to the assigned task.
2. Review the staged diff.
3. Create commits following Conventional Commits.
4. Push the task branch to the remote repository.

Use:

`git push -u origin <branch-name>`

## 5. Pull Request Creation

Create a Pull Request only after:

- Implementation is complete.
- All required local validations pass.
- Git diff scope validation passes.
- Changes have been committed and pushed.

### PR Title Convention

Follow Conventional Commits:

`<type>(<scope>): <description>`

Example:

`feat(profile): implement user profile page`

### PR Description Template

Include the following sections:

#### Summary
- Briefly describe what was implemented.

#### Requirements
- List the task requirements that have been completed.

#### Implementation Details
- Describe important technical decisions and changes.

#### Validation
- List the checks and tests performed.
- Include their results.

#### Scope
- Summarize the files or modules modified.

#### Risks & Notes
- Document known limitations, risks, or follow-up work.

### PR Rules

- Use `master` as the default target branch.
- Link the corresponding task or issue.
- Do not merge the PR automatically.
- Do not bypass branch protection or required status checks.
- If a PR for the same task already exists, update the existing PR instead of creating a duplicate.
- Never claim that CI has passed until GitHub Actions reports a successful result.

## 6. Task Completion Report

After creating the PR, provide:

- Task ID
- Branch name
- Commit SHA(s)
- PR URL
- Validation results
- Any unresolved issues or known limitations

The task is considered delivered when the PR has been successfully created.

# Documentation Guidelines

## Root `README.md` Policy

- Do not create or recreate `README.md` in the project root (`/README.md`).
- Coding agents must follow this rule for all subsequent tasks, including
  documentation updates and project setup.

## `DESIGN.md`

The shared frontend design system document. Record interface design standards
and shared component specifications here so pages and components use consistent
visual styles and interaction patterns.

## `LESSON.md`

Record problems encountered and lessons learned. Each entry must include:

- Date and time
- Title
- Scope
- Problem description
- Root cause
- Fix
- Preventive measures

## `docs/architecture/adr/*.md`

Record technical architecture decisions as Markdown files in this directory.
Each decision record must include:

- Date and time
- Title
- Scope
- Decision outcome
- Reasons
- Rejected alternatives

## `docs/reference/*.md`

Store reference documentation as Markdown files in this directory, including
API documentation and permission definitions.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
