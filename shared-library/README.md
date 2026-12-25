# Shared library

Templates that Sutra Pro shares between computers. The app reads this folder from the default branch and takes the items that pass its checks.

- A template arrives here as a pull request that the app opens after a run. The pull request adds folders under `templates/` and `run-templates/` and touches nothing outside `shared-library/`. The app never merges: a person reviews and merges it.
- Before anything is sent, the app's cleaning check refuses an item that holds a secret, a home path, an email address, a phone number, a link or run data. It cannot find a business fact written in prose, and whatever is merged here can be read by everyone who can read this repository. Read the pull request for that before you merge.
- A version never changes. A change to a template is a new `v<N>` folder.
- `library.json` marks the folder as a shared library. Do not remove it.

Layout: `templates/<type>/<section>/<name>/v<N>/` (`item.json`, `spec.json`), `run-templates/<id>/v<N>/` (`item.json`, `template.json`), `programs/<name>/v<N>/` (`item.json`, `files/`). The rules are in `sutra-pro/docs/DECISIONS.md` (D501, D880, D881).
