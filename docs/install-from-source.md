# Install from source

To test a local change or use a [GitHub release](https://github.com/devhowyalike/mallware-etc/releases) that isn't on npm, run `npm ci` in the framework checkout. See `peerDependencies` in its [package.json](../package.json) for supported versions.

From your app's root, set `mallware` to the checkout path. These commands build the library, save the versioned archive in `vendor/` and install it.

```sh
mallware=../mallware-etc
mkdir -p vendor
archive=$(npm pack "$mallware" --pack-destination vendor --silent | tail -n 1)
npm install "./vendor/$archive"
```

Commit the archive, package manifest and lockfile in your app so fresh installs use the same build. For a local build, record the framework commit with `git rev-parse HEAD` in the framework checkout.
