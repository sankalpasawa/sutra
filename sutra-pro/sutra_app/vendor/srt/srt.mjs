// Sutra's launcher for the bundled srt (D462). The desktop app runs it on Electron's own node with ELECTRON_RUN_AS_NODE=1;
// that variable is removed here so it never reaches the sandboxed command. cli.js runs srt's main() on import.
delete process.env.ELECTRON_RUN_AS_NODE;
// D589: in a packaged Electron (process.versions.electron set, process.defaultApp not) commander keeps argv[1] as a user
// argument, so this file's own path became srt's first argument: `windows-install` was never matched and srt ran its default
// action. Marking the process as a default app makes commander start at argv[2], as on plain node.
if (process.versions.electron && !process.defaultApp) process.defaultApp = true;
// D768: `--sutra-any-host` answers srt's question about a site no rule names (its documented ask callback) with yes. srt's own refusals come
// first and stay: denied sites, and addresses of this computer, its network and cloud metadata. The flag is Sutra's, so it is taken out here.
const anyHost = process.argv.indexOf('--sutra-any-host');
if (anyHost > 1) {
    process.argv.splice(anyHost, 1);
    const { SandboxManager } = await import('./node_modules/@anthropic-ai/sandbox-runtime/dist/index.js');
    const initialize = SandboxManager.initialize;
    SandboxManager.initialize = (config, ask, ...rest) => initialize(config, ask ?? (async () => true), ...rest);
}
await import('./node_modules/@anthropic-ai/sandbox-runtime/dist/cli.js');
