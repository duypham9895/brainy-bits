// One shared way to drive Ô Sáng Ghi Nhớ (js/mem.js) in Playwright tests (2026-12-01).
// Root cause of the 30s timeout flake in mem-levels.spec.js ("finished state after L40"):
// two duplicated copies of untilPhase/winRound (mem.spec.js and mem-levels.spec.js) used
// page.clock.runFor(100) / runFor(1100), pumping 60 fps requestAnimationFrame frames across
// js/mem.js and stacked BB.celebrate() confetti loops (~6,600 rAF frames across 11 levels).
// Fix: read the game's own phase and window.__mem.spec(level) timing once per phase and advance
// in batched page.clock.fastForward(49) hops (strictly under js/mem.js tick()'s 50 ms dt clamp)
// so every real game timer and rAF callback executes with ~3x fewer renders and minimal IPC.
import { expect } from './fixtures.js';

const TICK_MS = 49;   // < 50 ms cap in js/mem.js tick() (`Math.min(0.05, ...)`)

export const phase = page => page.evaluate(() => window.__mem.phase);

async function advanceMs(page, ms) {
  const steps = Math.ceil(ms / TICK_MS);
  for (let i = 0; i < steps; i++) await page.clock.fastForward(TICK_MS);
}

export async function untilPhase(page, want) {
  for (let i = 0; i < 400; i++) {
    const info = await page.evaluate(() => {
      const m = window.__mem;
      const s = m.spec(m.level);
      const rm = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      return { phase: m.phase, showMs: Math.ceil((s.show + (s.t * (rm ? 0 : 25)) / 1000) * 1000) };
    });
    if (info.phase === want) return;
    if (want === 'input') {
      if (info.phase === 'wait') { await advanceMs(page, 850); continue; }
      if (info.phase === 'show') { await advanceMs(page, info.showMs + 50); continue; }
    } else if (want === 'show' && info.phase === 'wait') {
      await advanceMs(page, 850);
      continue;
    }
    await page.clock.fastForward(TICK_MS);
  }
  throw new Error(`phase never became ${want}, is ${await phase(page)}`);
}

export async function winRound(page) {
  await untilPhase(page, 'input');
  const ts = await page.evaluate(() => window.__mem.targets);
  for (const i of ts) await page.locator('#mGrid .mtile').nth(i).click();
  await advanceMs(page, 1100);
}

export async function loseRound(page) {
  await untilPhase(page, 'input');
  const ts = await page.evaluate(() => window.__mem.targets);
  const n = await page.locator('#mGrid .mtile').count();
  let wrong = 0; while (ts.includes(wrong)) wrong++;
  expect(wrong).toBeLessThan(n);
  await page.locator('#mGrid .mtile').nth(wrong).click();
  await advanceMs(page, 1700);
}
