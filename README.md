# Bandit

![Bandit banner](banner.png)

**Take back your Discord.**

Bandit is a privacy-focused Discord client fork built on the open-source foundation of [Vencord](https://github.com/Vendicated/Vencord). It is developing its own identity, native plugin ecosystem, and tools that give users more control over their client.

[GitHub](https://github.com/zic1/bandit) · [Issues](https://github.com/zic1/bandit/issues) · [Discussions](https://github.com/zic1/bandit/discussions)

---

## What is Bandit?

Bandit retains useful parts of Vencord's technical foundation while building a distinct client experience and a plugin platform designed specifically for Bandit.

The goal is simple: make customization understandable, put users in control of plugin capabilities, and give developers a clear way to build Bandit-native extensions.

## Features

- **Bandit-native plugin system** — a dedicated SDK, manifest format, lifecycle manager, and plugin settings.
- **Permission declarations** — plugins declare the capabilities they need; sensitive permissions require user approval.
- **Namespaced plugin storage** — plugin data is kept separate and supports persistent settings.
- **Native settings integration** — Bandit settings and plugin management live inside Discord's settings interface.
- **Privacy-focused direction** — a focus on user control, transparency, and minimizing unnecessary data collection.

## First-party plugins

### AutoDelete

AutoDelete lets you schedule deletion of your own messages with configurable expiration rules.

Current controls include DM support, server and channel include/exclude rules, pinned-message and attachment exclusions, pause/resume, and a persistent deletion queue. Deletion is subject to Discord's API limits and restrictions.

## Get started

Bandit is currently a source-build project. There are no official prebuilt installers published yet.

### Requirements

- Node.js 22 or newer
- pnpm

### Build for development

```sh
git clone https://github.com/zic1/bandit.git
cd bandit
pnpm install
pnpm build --dev
```

Follow the output and project instructions for launching the development build.

### Run checks

```sh
pnpm test:ts
pnpm lint
pnpm fmt:check
pnpm test
```

## Plugin development

Bandit provides a native plugin SDK and manifest format. Plugins should target Bandit's SDK and explicitly declare their required permissions rather than assuming compatibility with another client’s plugin system.

The SDK and developer documentation are evolving. Start with [the plugin SDK documentation](docs/bandit-plugin-sdk.md).

## Security model

Bandit's permission framework is intended to make plugin capabilities visible and give users control over sensitive access.

**Important:** plugins currently execute in the client's shared renderer environment. Permission checks are capability controls; they are not a security sandbox or process isolation. Only install plugins from sources you trust.

## Project status

Bandit is under active development. APIs, plugin behavior, and user interfaces may change. Do not treat development builds as stable releases.

## Credits and license

Bandit builds on the open-source [Vencord](https://github.com/Vendicated/Vencord) project and retains parts of its technical infrastructure. We acknowledge and credit the upstream project and its contributors.

This project is not affiliated with, endorsed by, or sponsored by Discord Inc.

Bandit is distributed under the **GNU General Public License v3.0**. See [LICENSE](LICENSE) for details.
