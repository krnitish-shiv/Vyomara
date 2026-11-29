/** This Mac's status: CPU, memory, disk, battery, uptime. */
import { execFile } from 'node:child_process';
import { statfs } from 'node:fs/promises';
import { cpus, freemem, totalmem, uptime } from 'node:os';

// ── This Mac ───────────────────────────────────────────────────────────────

function runQuietly(file: string, args: readonly string[]): Promise<string> {
  return new Promise(resolve => {
    execFile(file, args, { timeout: 5_000 }, (error, stdout) => resolve(error ? '' : String(stdout).trim()));
  });
}

const gigabytes = (bytes: number): string => `${(bytes / 1e9).toFixed(1)} GB`;

export async function systemInfo(): Promise<Record<string, unknown>> {
  const [macOS, model, battery, disk] = await Promise.all([
    runQuietly('/usr/bin/sw_vers', ['-productVersion']),
    runQuietly('/usr/sbin/sysctl', ['-n', 'hw.model']),
    runQuietly('/usr/bin/pmset', ['-g', 'batt']),
    statfs('/').catch(() => undefined),
  ]);
  const charge = /(\d+)%;\s*([^;]+);\s*([^\n]*)/u.exec(battery);
  const seconds = uptime();
  return {
    macOS: macOS || 'unknown',
    model: model || 'unknown',
    chip: cpus()[0]?.model ?? 'unknown',
    cores: cpus().length,
    memory: { total: gigabytes(totalmem()), freeApprox: gigabytes(freemem()) },
    ...(disk ? { disk: { total: gigabytes(disk.blocks * disk.bsize), free: gigabytes(disk.bavail * disk.bsize) } } : {}),
    battery: charge
      ? { percent: Number(charge[1]), state: (charge[2] as string).trim(), remaining: (charge[3] as string).replace(/present: true/u, '').trim() || undefined }
      : battery.includes('AC Power') ? 'on AC power (no battery)' : 'unknown',
    uptime: `${Math.floor(seconds / 86_400)} days ${Math.floor(seconds % 86_400 / 3_600)} hours`,
  };
}
