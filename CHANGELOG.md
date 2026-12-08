# Changelog

Consumer-visible changes since the last release. Released versions live in
[GitHub releases](https://github.com/block65/vite-plugin-vinext-payload/releases).

## Unreleased

**Breaking**

- **The `vinext` peer dependency is now pinned to exactly `1.4.8`** (was `1.4.3`). Upgrade `vinext` at the same time as this plugin. On Cloudflare, `@vinext/cloudflare` releases after 1.3.3 need vinext 1.4.5 or later, and 1.5.1 needs 1.4.8.
- **The `payload` peer range is now `^3.94.2`**, the version the plugin is tested on (was `^3.92.1`).
- Tested with Vite `8.4.1`.

**Fixed**

- **Payload's dev schema push to D1 works again on Payload 3.93 and later.** Payload 3.93 changed how its SQLite adapter loads `drizzle-kit/api`, and the plugin's rewrite no longer matched it. Under `vite dev` in workerd the push failed with `require.resolve is not a function`, so first-register and every query on a fresh database failed with `no such table`.
