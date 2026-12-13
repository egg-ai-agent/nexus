import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Duplex } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { superviseDesktop } from './desktop-supervisor.mjs';

const fixture = fileURLToPath(new URL('../tests/fixtures/fake-desktop-supervisor.mjs', import.meta.url));

function launch(mode: string, startupMs = 1500) {
  const child = spawn(process.execPath, [fixture, mode], { stdio: ['ignore', 'pipe', 'ignore', 'pipe'] });
  const channel = child.stdio[3];
  if (!(channel instanceof Duplex)) throw new Error('Test subprocess has no private channel');
  const controller = new AbortController();
  let output = '';
  const bootstrapped = new Promise<void>(resolve => {
    child.stdout?.on('data', chunk => {
      output += chunk.toString();
      if (output.includes('bootstrapped')) resolve();
    });
  });
  const result = superviseDesktop(child, channel, { mock: true }, {
    signal: controller.signal,
    limits: { startupMs, shutdownMs: 120, signalMs: 120 },
  });
  return { result, controller, child, bootstrapped, output: () => output };
}

describe('BOOT-01 / BOOT-02 / PLAY-02 supervised desktop lifecycle', () => {
  it('requests graceful shutdown and waits for the child to flush before reporting success', async () => {
    const task = launch('graceful');
    await task.bootstrapped;
    task.controller.abort();
    await expect(task.result).resolves.toBe(0);
    expect(task.output()).toContain('flushed');
    expect(task.child.exitCode).toBe(0);
  });

  it('reports failure for a child that never signals readiness', async () => {
    const task = launch('no-ready', 350);
    await expect(task.result).resolves.toBe(1);
    expect(task.output()).toContain('flushed');
  });

  it('escalates against only the owned child when graceful shutdown and SIGTERM are ignored', async () => {
    const task = launch('hang');
    await task.bootstrapped;
    task.controller.abort();
    await expect(task.result).resolves.toBe(1);
    expect(task.child.signalCode).toBe('SIGKILL');
  });

  it('rejects a zero exit without readiness and a malformed acknowledgement', async () => {
    await expect(launch('early-exit').result).resolves.toBe(1);
    await expect(launch('invalid').result).resolves.toBe(1);
  });
});
