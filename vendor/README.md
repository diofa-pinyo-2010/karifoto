# Vendored packages

## `halftome-szamlazz-client-2.0.0.tgz`

A packed copy of the fork
[nemethricsi/szamlazz-client](https://github.com/nemethricsi/szamlazz-client),
branch `advance-invoices`, commit `fcfc94c0592803973b335f3d6e71b6d9dd30affa`.

It is committed instead of depending on the GitHub repo because pnpm installs
GitHub dependencies as tarballs from `codeload.github.com`, which some build
environments (e.g. Claude Code cloud sessions) cannot reach. A file in the repo
installs everywhere without network access.

To update it after changing the fork:

```bash
git clone https://github.com/nemethricsi/szamlazz-client /tmp/szamlazz-client
cd /tmp/szamlazz-client && git checkout <commit>
npm pack --ignore-scripts --pack-destination <karifoto>/vendor
cd <karifoto> && pnpm install   # refreshes the lockfile integrity hash
```

Keep the file name in step with `package.json` if the version changes, and
update the commit above. Once the changes are released upstream, switch back to
the npm package and delete this file.
