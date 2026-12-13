import { expect, test } from '@playwright/test';
import type { LocalCommand, LocalSnapshot } from '../../apps/tv/src/desktop/local-contract.mjs';

test('local library restores its tile after playback and exposes audio and subtitle selection', async ({ page }) => {
  await page.addInitScript(() => {
    const state: LocalSnapshot = {
      items: [{ id: 'fixture', title: 'Approved clip', durationMs: 12_000 }], positions: {},
      active: null, busy: false, paused: true, volume: 100, fullscreen: false, error: null, tracks: [],
    };
    Object.defineProperty(window, 'nexusLocal', { value: {
      snapshot: async () => structuredClone(state),
      command: async (command: LocalCommand) => {
        if (command.action === 'play') {
          state.active = command.id;
          state.tracks = [
            { id: 1, type: 'audio', title: 'Main', selected: true },
            { id: 2, type: 'audio', title: 'Commentary', selected: false },
            { id: 1, type: 'sub', title: 'English', selected: true },
          ];
        } else if (command.action === 'audio') {
          state.tracks.forEach(track => { if (track.type === 'audio') track.selected = track.id === command.id; });
        } else if (command.action === 'subtitle') {
          state.tracks.forEach(track => { if (track.type === 'sub') track.selected = false; });
        } else if (command.action === 'stop') {
          state.active = null;
          state.positions.fixture = 2500;
        }
        return structuredClone(state);
      },
    } });
  });
  await page.goto('/');
  const tile = page.getByRole('button', { name: 'Approved clip' });
  await expect(tile).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: 'Play', exact: true })).toBeFocused();
  await page.getByRole('button', { name: 'Commentary' }).click();
  await expect(page.getByRole('button', { name: 'Commentary' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Off', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Off', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Approved clip · Resume' })).toBeFocused();
});
