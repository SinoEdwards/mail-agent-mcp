# Windows bundle release

Build with x64 Node.js 22.12+ on Windows. CI and the npm release draft cannot publish. The registry job is separate and has no repository write access.

1. Bump package, lock, bundle manifest, registry metadata, changelog and public links together. Keep the registry checksum outside the archive.
2. Run `npm ci` and `npm run build:mcpb` in a clean checkout. Use a fresh output path for each release. The build refuses to overwrite an existing bundle.
3. Record the printed SHA-256 in server.json and README.md. Run `npm run check:mcpb` to test the actual archive in an empty profile, then validate the manifest and server.json with the MCPB and Registry CLIs.
4. Require tests, build, lint, isolated discovery, git diff checks, release secret scan, dependency audits and package dry run before merging. Verify CI again on main.
5. Create a lightweight release tag on that exact main commit. Attach the tested archive to the public GitHub release. Verify the anonymous download against the recorded hash.
6. With maintainer approval, dispatch **Register verified MCPB** on main as the repository owner. Enter the version without v. The job verifies tag, archive, namespace and publisher checksums before using GitHub OIDC. No npm publication or stored registry credential is involved.
7. Verify the public Registry entry, download its identifier from a clean client, check SHA-256 and run a counts-only smoke test. Use a new version for any change to published bytes.
