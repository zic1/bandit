# BANDIT

**Take back your Discord.**

An independent Discord client focused on privacy, customization, and a native plugin ecosystem.

[Source](https://github.com/zic1/bandit) · [Issues](https://github.com/zic1/bandit/issues) · [Upstream foundation](https://github.com/Vendicated/Vencord)

---

## About

Bandit builds on the open-source technical foundation of [Vencord](https://github.com/Vendicated/Vencord) while developing an independent product identity and a Bandit-native plugin platform.

The project focuses on giving users clear control over client customization and plugin capabilities, while giving developers a purpose-built SDK.

## Highlights

- **Bandit-native plugin SDK** — a dedicated API for plugins built for Bandit.
- **Granular permissions** — plugins declare the capabilities they need, with explicit approval for sensitive permissions.
- **Namespaced storage** — plugin data is separated by plugin and supports migrations and data management.
- **Plugin lifecycle management** — dependency checks, startup and cleanup handling, hot reload, and uninstall support.
- **Native settings integration** — Bandit settings are integrated into Discord's settings interface.
- **Privacy-focused controls** — configurable client privacy features and transparent plugin permission disclosures.

## First-party plugins

### AutoDelete

Automatically schedule deletion of your own messages using configurable expiration rules, with channel/server exclusions and other safeguards.

Plugin behavior is subject to Discord's API limits and deletion restrictions.

## Building from source

### Requirements

- Node.js 22 or later
- pnpm (the repository's package manager)

### Development build

```sh
pnpm install
pnpm build --dev
```

### Checks

```sh
pnpm test:ts
pnpm lint
pnpm fmt:check
pnpm test
```

## Plugin development

Bandit has its own plugin SDK and manifest format. Plugins should target Bandit's SDK and declare their required permissions rather than assuming compatibility with another client's plugin ecosystem.

The SDK implementation and developer documentation are evolving alongside the project.

## Security and privacy

Bandit's permission framework is designed to make plugin capabilities visible and give users control over sensitive permissions.

**Security boundary:** plugins currently execute in the client's shared renderer environment. Permission checks are capability controls, not a security sandbox or process isolation boundary. Do not treat third-party plugins as fully isolated code.

## Technical foundation and attribution

Bandit is built on the open-source [Vencord](https://github.com/Vendicated/Vencord) project and retains portions of its technical infrastructure. Bandit-specific functionality, branding, and its native plugin ecosystem are developed in this repository.

Bandit is not affiliated with, endorsed by, or sponsored by Discord Inc.

## License

This repository includes the GNU General Public License v3.0. See [LICENSE](LICENSE) for the license text and applicable terms.
