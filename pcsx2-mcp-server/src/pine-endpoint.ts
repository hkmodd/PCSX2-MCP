import { posix } from 'node:path';

export type PineEndpoint = { host: string; port: number } | { path: string };

export function pineEndpoint(port = 28011, override?: string, platform = process.platform,
                             env: NodeJS.ProcessEnv = process.env): PineEndpoint {
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('Invalid PINE slot');
  if (override?.startsWith('tcp://')) {
    const url = new URL(override);
    const number = Number(url.port);
    if (!url.hostname || !number || url.username || url.password || url.search || url.hash || url.pathname)
      throw new Error('Expected tcp://host:port');
    return { host: url.hostname.replace(/^\[|\]$/g, ''), port: number };
  }
  if (platform === 'win32' && override === undefined) return { host: '127.0.0.1', port };
  const dir = (platform === 'darwin' ? env.TMPDIR : env.XDG_RUNTIME_DIR) ?? '/tmp';
  const suffix = port === 28011 ? '' : '.' + port;
  const path = override ?? posix.join(dir, 'pcsx2.sock' + suffix);
  if (!posix.isAbsolute(path) || path.includes('\0')) throw new Error('Expected an absolute PINE socket path');
  const limit = platform === 'linux' ? 107 : 103;
  if (Buffer.byteLength(path) > limit) throw new Error('PINE socket path exceeds ' + limit + ' bytes: ' + path);
  return { path };
}

export function endpointName(endpoint: PineEndpoint): string {
  return 'path' in endpoint ? endpoint.path : endpoint.host + ':' + endpoint.port;
}
