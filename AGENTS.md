# Inside the Pattern development instructions

Follow the source-only Git workflow in `CONTRIBUTING.md` for every development task.

- Inspect Git status first and preserve existing changes.
- Continue this existing application on `dev/inside-the-pattern`.
- Implement and verify the requested work; run relevant tests and lint.
- Review all changed, new and untracked source, then commit all intended verified source, tests, safe configuration examples, scripts and documentation.
- Push routine verified non-secret source changes to `https://github.com/bilalsatti12/youtube.git` on `dev/inside-the-pattern`. This is explicitly authorized by the creator.
- Verify the remote branch SHA equals local HEAD and report the SHA and push status.
- Preserve the public upstream; never push to the original author's repository.
- Never force-push, reset history, overwrite unrelated work or update main without explicit creator authorization.
- Never commit/push `.env`, API keys, OAuth credentials/tokens, runtime SQLite files, generated/imported media, local backup archives, dependencies or private logs.
- Off-device cloud/external/encrypted backup setup is deferred at the creator's request. Do not ask for a backup destination/passphrase or block development on it. GitHub source preservation is the current backup requirement.
- Keep Setup Mode and existing Manual Flow/clean-render safety contracts unless explicitly authorized otherwise. No paid generation or YouTube writes in milestone 1.5.
