# Changelog

Consumer-visible changes since the last release. Released versions live in
[GitHub releases](https://github.com/block65/vite-plugin-vinext-payload/releases).

## Unreleased

**Breaking**

- **The `payload` peer range is now `^3.92.1`**, the version the plugin is tested on. It previously allowed `^3.82.0`, but nothing tested versions before 3.92.1.

**Changed**

- **The plugin no longer installs a native module.** It parses the code it patches with Vite's own parser, so `@ast-grep/napi` and its per-platform binary are gone from its dependencies.

**Fixed**

- **The `import.meta.url` guard now covers calls with a comment inside the argument**, such as `fileURLToPath(/** #__KEEP__ */ import.meta.url)`. These were previously left unguarded.
