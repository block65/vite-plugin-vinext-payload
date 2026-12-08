# Changelog

Consumer-visible changes since the last release. Released versions live in
[GitHub releases](https://github.com/block65/vite-plugin-vinext-payload/releases).

## Unreleased

**Fixed**

- **Payload's dev schema push to D1 works again on Payload 3.93 and later.** Payload 3.93 changed how its SQLite adapter loads `drizzle-kit/api`, and the plugin's rewrite no longer matched it. Under `vite dev` in workerd the push failed with `require.resolve is not a function`, so first-register and every query on a fresh database failed with `no such table`.
