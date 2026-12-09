// node:os: ingest.mjs reads homedir() and the CPU count; neither matters to the logic the phone runs.
export const homedir = () => '/', cpus = () => [{}], tmpdir = () => '/tmp', platform = () => 'ios', EOL = '\n';
export default { homedir, cpus, tmpdir, platform, EOL };
