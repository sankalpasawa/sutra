// Sutra's launcher for the bundled srt (D462). The desktop app runs it on Electron's own node with ELECTRON_RUN_AS_NODE=1;
// that variable is removed here so it never reaches the sandboxed command. cli.js runs srt's main() on import.
delete process.env.ELECTRON_RUN_AS_NODE;
// D589: in a packaged Electron (process.versions.electron set, process.defaultApp not) commander keeps argv[1] as a user
// argument, so this file's own path became srt's first argument: `windows-install` was never matched and srt ran its default
// action. Marking the process as a default app makes commander start at argv[2], as on plain node.
if (process.versions.electron && !process.defaultApp) process.defaultApp = true;
// D768: `--sutra-any-host` answers srt's question about a site no rule names (its documented ask callback) with yes. srt judges what a NAME resolves
// to (this computer, cloud metadata, `deniedResolvedAddresses`) but takes a bare address and `localhost` for the caller's own choice, so those are judged
// here: localhost is refused, and an address, however it is written, by srt's own guard as if a name had resolved to it. The flag is Sutra's: taken out.
const anyHost = process.argv.indexOf('--sutra-any-host');
if (anyHost > 1) {
    process.argv.splice(anyHost, 1);
    const { SandboxManager } = await import('./node_modules/@anthropic-ai/sandbox-runtime/dist/index.js');
    const { canonicalizeHost } = await import('./node_modules/@anthropic-ai/sandbox-runtime/dist/sandbox/parent-proxy.js');
    const { createResolvedAddressGuard } = await import('./node_modules/@anthropic-ai/sandbox-runtime/dist/sandbox/resolved-address-guard.js');
    const { isLoopbackName } = await import('./node_modules/@anthropic-ai/sandbox-runtime/dist/sandbox/address.js');
    const { isIP } = await import('node:net');
    const initialize = SandboxManager.initialize;
    SandboxManager.initialize = (config, ask, ...rest) => {
        const guard = createResolvedAddressGuard(config.network);
        const open = async ({ host, port }) => {
            const to = canonicalizeHost(host);
            return to !== undefined && !isLoopbackName(to) && (!isIP(to) || guard.permits('a-name', to, port));
        };
        return initialize(config, ask ?? open, ...rest);
    };
}
// D854: `--sutra-read-sign-in <file>` lets this one launch READ one file srt's grant on the Windows profile always leaves out: the sign-in a real run
// declared. It is srt's own option for the embedding program, never a setting: srt admits that exact file, and never a write or a folder above it.
const signIn = process.argv.indexOf('--sutra-read-sign-in');
if (signIn > 1) {
    const [, file] = process.argv.splice(signIn, 2);
    const { SandboxManager } = await import('./node_modules/@anthropic-ai/sandbox-runtime/dist/index.js');
    const initialize = SandboxManager.initialize;
    SandboxManager.initialize = (config, ask, monitor = false, options = {}) =>
        initialize(config, ask, monitor, { ...options, dangerouslyAllowReadOfProfileExclusions: [file] });
}
await import('./node_modules/@anthropic-ai/sandbox-runtime/dist/cli.js');
