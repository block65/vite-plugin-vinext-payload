# Changelog

Consumer-visible changes since the last release. Released versions live in
[GitHub releases](https://github.com/block65/vite-plugin-vinext-payload/releases).

## Unreleased

**Fixed**

- **`vite dev` on Cloudflare starts with a Payload storage adapter installed through pnpm's global virtual store.** The server environments pre-bundled the adapter's client entry point (for example `@payloadcms/storage-r2/client`), and its `@payloadcms/ui` import resolved to a `file://` URL that workerd cannot load. Startup failed with `No such module "workers/runner-worker/file:/…/@payloadcms/ui/…"`. The storage adapters, `@payloadcms/plugin-import-export`, `@payloadcms/plugin-multi-tenant` and `@payloadcms/plugin-stripe` are no longer pre-bundled outside the client.
