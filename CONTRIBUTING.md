# Contributing to NekoLattice

[简体中文](CONTRIBUTING.zh-CN.md) · [Build instructions](docs/dev/DEVELOPMENT.md) · [Code of conduct](CODE_OF_CONDUCT.md)

A typo fix, a better translation or a regression test can go straight to a pull request. To pick up an existing task, look for [good first issue](https://github.com/Hisakazu333/NekoLattice/issues?q=is%3Aopen%20is%3Aissue%20label%3A%22good%20first%20issue%22) or [help wanted](https://github.com/Hisakazu333/NekoLattice/issues?q=is%3Aopen%20is%3Aissue%20label%3A%22help%20wanted%22).

## Report a problem

Check [existing issues](https://github.com/Hisakazu333/NekoLattice/issues) first. For a transfer bug, include both operating systems, both app versions, the connection type and the step that failed. A useful report might read “I sent a folder from macOS to Windows over the LAN. I disconnected after file 300 of 500. Both computers are online again, but the sender still says it’s waiting for the receiver.”

Use temporary files to reproduce the problem. Remove paths, device identifiers, codes and credentials from public logs. [Report vulnerabilities privately](SECURITY.md).

## Start a patch

Discuss large UI changes, new dependencies, protocol or storage changes, permissions, cross-network behavior and releases with the maintainer before you implement them. Include one use case and explain what happens to older clients and interrupted operations. Keep remote access and bundle imports opt-in. Never sync credentials or private folders by default.

Fork the repository on GitHub. Substitute your account and a branch name for your change.

```sh
git clone https://github.com/YOUR_USERNAME/NekoLattice.git
cd NekoLattice
git remote add upstream https://github.com/Hisakazu333/NekoLattice.git
git fetch upstream
git switch -c fix/transfer-timeout upstream/develop
```

For desktop work, install stable Rust, a current Node.js 22 LTS release and the [Tauri 2 prerequisites](https://v2.tauri.app/start/prerequisites/). Run `npm ci` and `npm run tauri dev` from the repository root. The [module index](docs/dev/MODULES.md) maps features to code. When fixing a bug, add a test that reproduces it first.

## Verification

For documentation, preview the rendered Markdown, check links and commands, and run `git diff --check`. For code, run the checks that apply to your patch.

**Desktop and scripts**

```sh
npm run build
node --test "apps/desktop/test/*.test.*" "scripts/*.test.mjs"
```

Include screenshots for UI changes. Check focus, cancellation, empty states and both themes. Use the Tauri app for native dialogs, drag and drop and window behavior. Keep existing assertions meaningful when the UI changes.

**Rust**

```sh
cargo fmt --all --check
cargo clippy --workspace --all-targets
cargo test --workspace
```

For transfers, describe what happened on both computers. Protocol changes need a real TCP or iroh loopback test with a SHA-256 check. Cover older clients, refusal, disconnects and recovery. Keep test data separate from your own files and paired devices.

**Dependencies and security**

```sh
npm audit --omit=dev
npm run security:audit
```

## Open the pull request

1. Keep the branch focused on one change. Review `git status` and `git diff --check`. Stage only the files you intend to contribute.
2. Use [Conventional Commits](https://www.conventionalcommits.org/en/v1.0.0/) in English or Chinese, for example `fix(network): resume downloads after reconnecting`.
3. Push to your fork. Set the PR base to **`Hisakazu333/NekoLattice` → `develop`**. Use a draft if the patch is still in progress.
4. Link the issue. Include reproduction steps, results and anything you could not verify. For a new feature, update [feature status](docs/product/STATUS.md). Keep the [translated READMEs](docs/dev/README_TRANSLATIONS.md) in sync for installation, security and platform changes.

Ordinary patches use squash merges. Delete your topic branch after merge. Only release PRs go from `develop` to `main`. Never rewrite shared history. Only [@Hisakazu333](https://github.com/Hisakazu333) may merge upstream PRs, manage access or authorize a release. See [Governance](GOVERNANCE.md).

## Licensing and authorship

Participation is voluntary and unpaid, with no fixed hours or implied repository access. You retain copyright and contribute under [Apache-2.0, section 5](LICENSE). No separate CLA is required. Preserve third-party notices and attribution.

Submit only work you have permission to share. Exclude proprietary employer code, unlicensed assets and private data. You are responsible for the origin, behavior and tests of generated code as well. The maintainer may request changes, defer a patch or decline it.
