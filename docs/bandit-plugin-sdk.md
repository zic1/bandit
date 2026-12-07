# Bandit Native Plugin SDK

Bandit has its own independent plugin format, manifest schema, permission framework, namespaced storage API, and lifecycle manager. **Bandit plugins are intentionally not compatible with Vencord plugins.**

## Quick Start

Import `defineBanditPlugin` from `@bandit/sdk`:

```ts
import { defineBanditPlugin } from "@bandit/sdk";

export default defineBanditPlugin({
    id: "example.hello-bandit",
    name: "Hello Bandit",
    description: "An example native Bandit plugin.",
    version: "1.0.0",
    author: "Your Name",
    minBanditVersion: "0.2.0-alpha.1",
    category: "utility",

    permissions: [
        {
            permission: "storage.local",
            reason: "Persist local plugin state."
        },
        {
            permission: "notifications.create",
            reason: "Show a greeting notification on activation."
        }
    ],

    async start(ctx) {
        ctx.logger.info("Plugin started");
        ctx.onCleanup(() => {
            ctx.logger.info("Cleanup complete");
        });
    },

    stop(ctx) {
        ctx.logger.info("Plugin stopped");
    }
});
```

See the bundled reference plugin in `src/bandit/plugins/starter/index.ts` and the first-party `AutoDelete` plugin in `src/bandit/plugins/autoDelete/index.ts`.

## Manifest Fields

Every plugin manifest is validated by `validatePluginManifest` before registration:

- `id` (required): 3–64 lowercase characters (`[a-z0-9._-]`), globally unique.
- `name` (required): Display name (at least 2 characters).
- `description` (required): Clear user-facing summary.
- `version` (required): Strict semver (`X.Y.Z` with optional pre-release).
- `author` (required): Author or publisher name.
- `minBanditVersion` (optional): Minimum Bandit semver required. Incompatible plugins are rejected on registration.
- `homepage` / `repository` (optional): Valid `http(s)` URLs.
- `permissions` (optional): Array of permission IDs or `{ permission, reason }` declarations.
- `dependencies` (optional): Array of plugin IDs or `{ id, minVersion }` entries. Circular or missing dependencies are detected before startup.
- `requiresRestart` (optional): Signals that toggling requires reloading Discord.
- `category` (optional): `"privacy" | "utility" | "appearance" | "developer" | "other"`.

## Permissions & Security Model

Available SDK permissions:

| Permission | Risk | Requires Explicit Approval |
| :--- | :--- | :--- |
| `storage.local` | Low | No |
| `notifications.create` | Low | No |
| `settings.read` | Low | No |
| `settings.write` | Moderate | Yes |
| `messages.read` | Moderate | Yes |
| `channels.read` | Moderate | Yes |
| `messages.send` | Elevated | Yes |
| `messages.delete.own` | Elevated | Yes |
| `network.external` | Elevated | Yes |

**Honest security boundary:** Bandit plugins run in the shared renderer process. Permissions enforce SDK API gates, require user review before enabling sensitive capabilities, and appear in Bandit's Privacy Centre audit view—they do **not** create an OS-level security sandbox.

## Plugin Settings

Declare typed, grouped settings in the `settings` field of `defineBanditPlugin`:

- `boolean` (switch)
- `select` (dropdown with `options`)
- `slider` (range with `min`, `max`, `step`, `markers`, `unit`)
- `string` (text input)
- `number` (numeric input)
- `button` (action callback receiving `BanditPluginContext`)
- `info` (informational or warning callout)

Settings render automatically inside Bandit's native plugin modal grouped by `group`.

## Namespaced Storage

`ctx.storage` requires `storage.local` and scopes all keys to `plugin:<pluginId>:<key>`:

- `get`, `set`, `remove`, `keys`, `clear`, `exportData`
- `migrate(targetVersion, migrator)` for versioned schema upgrades
- Uninstalling a removable plugin or clicking **Clear Plugin Storage** purges only that plugin's namespace.

## Local Development & Testing

1. Add your plugin folder under `src/bandit/plugins/<your-plugin>/index.ts`.
2. Register it in `src/bandit/plugins/index.ts`.
3. Open **User Settings -> Bandit -> Developer Settings** to validate manifests, inspect errors, and hot-reload enabled plugins.
4. Run tests and checks:
   - `pnpm exec tsx --test src/bandit/__tests__/*.test.ts`
   - `pnpm test:ts`
   - `pnpm lint`
   - `pnpm fmt:check`
   - `pnpm build --dev`
