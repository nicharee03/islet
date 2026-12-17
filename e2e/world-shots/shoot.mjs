#!/usr/bin/env node
/**
 * Screenshots of the World, and the numbers behind it, for checking a change to its look.
 * Used by the verify-design-change skill (.claude/skills/verify-design-change/SKILL.md).
 *
 * Starts the web app's Vite dev server only (no Docker, no database) and answers every
 * /api call from fixture.mjs, so each run draws the same World. Reduced motion is on, so
 * Islands don't bob and koi don't swim: shots are stills and compare pixel for pixel.
 *
 *   node world-shots/shoot.mjs                      shots of the working tree
 *   node world-shots/shoot.mjs --ref main           shots of another commit, via a git worktree
 *   node world-shots/shoot.mjs --out some/dir       where to write (default world-shots/out/<ref or "now">)
 *
 * Writes landscape.png, portrait.png, home.png, home-open.png, home-detail.png, home-new.png,
 * island-<name>.png, zone-<name>.png (Zone views, where the app has them: back again, after a
 * reload, and the Board they link to too) and report.json.
 * Exits 1 if there were console errors or the World didn't draw.
 */
import { chromium } from '@playwright/test'
import { execFileSync, spawn } from 'node:child_process'
import {
  existsSync,
  mkdirSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { closeUps, replies, zoneViews } from './fixture.mjs'

const here = dirname(fileURLToPath(import.meta.url))
const repo = resolve(here, '../..')

const args = process.argv.slice(2)
const arg = (name) => {
  const i = args.indexOf(name)
  return i === -1 ? undefined : args[i + 1]
}
const ref = arg('--ref')
const out = resolve(
  arg('--out') ?? join(here, 'out', ref ? ref.replace(/[^\w.-]/g, '_') : 'now'),
)
const port = Number(arg('--port') ?? (ref ? 5191 : 5190))

/** The web app to serve: this checkout's, or a worktree of `ref` sharing its node_modules. */
function webDir() {
  const web = join(repo, 'apps/web')
  if (!existsSync(join(web, 'node_modules'))) {
    throw new Error('Run `npm ci` in apps/web first.')
  }
  if (!ref) return { dir: web, cleanup() {} }
  const tree = join(tmpdir(), `islet-shots-${process.pid}`)
  execFileSync('git', ['-C', repo, 'worktree', 'add', '--detach', tree, ref], {
    stdio: 'ignore',
  })
  symlinkSync(
    join(web, 'node_modules'),
    join(tree, 'apps/web/node_modules'),
    // A junction needs no admin rights on Windows; elsewhere it is a plain symlink
    'junction',
  )
  return {
    dir: join(tree, 'apps/web'),
    cleanup() {
      // Unlink first: removing the worktree through the link would empty the real node_modules
      rmSync(join(tree, 'apps/web/node_modules'))
      execFileSync('git', ['-C', repo, 'worktree', 'remove', '--force', tree], {
        stdio: 'ignore',
      })
    },
  }
}

async function startVite(dir) {
  const vite = spawn(
    process.execPath,
    [
      join(dir, 'node_modules/vite/bin/vite.js'),
      '--port',
      String(port),
      '--strictPort',
    ],
    { cwd: dir, stdio: ['ignore', 'pipe', 'pipe'] },
  )
  let log = ''
  vite.stdout.on('data', (d) => (log += d))
  vite.stderr.on('data', (d) => (log += d))
  const url = `http://localhost:${port}`
  for (let t = 0; t < 120; t++) {
    if (vite.exitCode !== null) throw new Error(`Vite exited:\n${log}`)
    try {
      if ((await fetch(url)).ok) return { url, stop: () => vite.kill() }
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500))
  }
  vite.kill()
  throw new Error(`Vite didn't start:\n${log}`)
}

/**
 * Counts WebGL draw calls and triangles per frame, without touching the app's code.
 * Runs in the page before any of its scripts.
 */
function countDraws() {
  const stats = { frames: [], draws: 0, triangles: 0 }
  window.__worldStats = stats
  const TRIANGLES = 0x0004
  const wrap = (proto, name, countArg, instancesArg) => {
    const original = proto[name]
    if (!original) return
    proto[name] = function (...a) {
      stats.draws++
      if (a[0] === TRIANGLES) {
        stats.triangles +=
          (a[countArg] / 3) * (instancesArg ? a[instancesArg] : 1)
      }
      return original.apply(this, a)
    }
  }
  for (const proto of [
    WebGLRenderingContext.prototype,
    WebGL2RenderingContext.prototype,
  ]) {
    wrap(proto, 'drawArrays', 2)
    wrap(proto, 'drawElements', 1)
  }
  wrap(WebGL2RenderingContext.prototype, 'drawArraysInstanced', 2, 3)
  wrap(WebGL2RenderingContext.prototype, 'drawElementsInstanced', 1, 4)
  let last = performance.now()
  const tick = (now) => {
    if (stats.draws) {
      stats.frames.push({
        ms: now - last,
        draws: stats.draws,
        triangles: stats.triangles,
      })
    }
    stats.draws = 0
    stats.triangles = 0
    last = now
    requestAnimationFrame(tick)
  }
  requestAnimationFrame(tick)
}

// Home's label: "Focus on Home…" before it opened a panel (#89), "Open Home…" since
const HOME = /^(Focus on|Open) Home, your own Island/

async function answerApi(page) {
  await page.route(
    (url) => url.pathname.startsWith('/api/'),
    async (route) => {
      const url = new URL(route.request().url())
      const key = `${route.request().method()} ${url.pathname}`
      const reply = replies[key + url.search] ?? replies[key]
      if (!reply) problems.push(`No fixture reply for ${key}${url.search}`)
      await route.fulfill({
        status: reply?.status ?? 404,
        contentType: 'application/json',
        body: JSON.stringify(reply?.body ?? { detail: 'Not found' }),
      })
    },
  )
}

/** Waits for the World's canvas, then a few frames so it has drawn. */
async function worldDrawn(page) {
  await page.locator('canvas').waitFor({ timeout: 60_000 })
  await page.evaluate(
    () =>
      new Promise((done) => {
        let n = 0
        const step = () => (++n >= 10 ? done() : requestAnimationFrame(step))
        requestAnimationFrame(step)
      }),
  )
}

/** Pairs of text labels whose boxes overlap on screen. */
async function overlappingLabels(page) {
  return page.evaluate(() => {
    const view = { w: innerWidth, h: innerHeight }
    const labels = [...document.querySelectorAll('[role="region"] button')]
      .filter((b) => b.textContent.trim())
      .map((b) => ({
        text: b.textContent.trim(),
        r: b.getBoundingClientRect(),
      }))
      .filter(
        ({ r }) =>
          r.width &&
          r.right > 0 &&
          r.bottom > 0 &&
          r.left < view.w &&
          r.top < view.h,
      )
    const pairs = []
    for (let i = 0; i < labels.length; i++)
      for (let j = i + 1; j < labels.length; j++) {
        const a = labels[i].r
        const b = labels[j].r
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left)
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top)
        if (x > 2 && y > 2) pairs.push([labels[i].text, labels[j].text])
      }
    return pairs
  })
}

/** Frame times and draw counts while the World is panned and zoomed with the keyboard. */
async function measure(page) {
  await page.evaluate(() => (window.__worldStats.frames = []))
  const stage = page.getByRole('region', { name: /^World\./ })
  await stage.focus()
  for (const key of [
    'ArrowRight',
    'ArrowRight',
    'ArrowDown',
    '+',
    '+',
    'ArrowLeft',
    '-',
    '0',
  ]) {
    await page.keyboard.press(key)
    await page.waitForTimeout(400)
  }
  const frames = await page.evaluate(() => window.__worldStats.frames)
  const sorted = frames.map((f) => f.ms).sort((a, b) => a - b)
  const median = (xs) =>
    [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)] ?? 0
  return {
    frames: frames.length,
    frameMsP95: Number(
      (sorted[Math.floor(sorted.length * 0.95)] ?? 0).toFixed(1),
    ),
    drawCalls: median(frames.map((f) => f.draws)),
    triangles: Math.round(median(frames.map((f) => f.triangles))),
  }
}

const problems = []

async function main() {
  mkdirSync(out, { recursive: true })
  const web = webDir()
  let vite
  let browser
  try {
    vite = await startVite(web.dir)
    browser = await chromium.launch({
      ...(process.env.PW_CHROMIUM
        ? { executablePath: process.env.PW_CHROMIUM }
        : {}),
      // A real GPU when there is one; SwiftShader otherwise, which is slow but draws the same.
      args: ['--enable-unsafe-swiftshader'],
    })
    const report = { ref: ref ?? 'working tree', console: [], views: {} }

    const shoot = async (name, viewport, then) => {
      const page = await browser.newPage({ viewport, reducedMotion: 'reduce' })
      page.on('console', (m) => {
        // The driver's notes come from taking screenshots, not from the app.
        if (
          ['error', 'warning'].includes(m.type()) &&
          !m.text().includes('GL Driver Message')
        )
          report.console.push(`[${name}] ${m.type()}: ${m.text()}`)
      })
      page.on('pageerror', (e) =>
        report.console.push(`[${name}] pageerror: ${e.message}`),
      )
      await page.addInitScript(countDraws)
      await answerApi(page)
      await page.goto(`${vite.url}/world`)
      try {
        await worldDrawn(page)
      } catch {
        problems.push(`${name}: the World didn't draw`)
        await page.screenshot({ path: join(out, `${name}.png`) })
        await page.close()
        return
      }
      await page.screenshot({ path: join(out, `${name}.png`) })
      await then?.(page)
      await page.close()
    }

    for (const [name, viewport] of [
      ['landscape', { width: 1440, height: 900 }],
      ['portrait', { width: 390, height: 844 }],
    ]) {
      await shoot(name, viewport, async (page) => {
        const overlaps = await overlappingLabels(page)
        report.views[name] = {
          overlappingLabels: overlaps,
          ...(await measure(page)),
        }
      })
    }

    // Close-ups, as a person gets by choosing an Island's name.
    await shoot('closeups', { width: 1440, height: 900 }, async (page) => {
      for (const target of ['Home', ...closeUps]) {
        const label = target === 'Home' ? HOME : `Focus on ${target}`
        // After a close-up the other names sit off screen, so press them without the pointer.
        await page
          .getByRole('button', { name: label })
          .evaluate((b) => b.click())
        if (target === 'Home') {
          // Home opens its panel too: shot once open, then closed so the World shows whole
          await page.waitForTimeout(600)
          await page.screenshot({ path: join(out, 'home-open.png') })
          await page.keyboard.press('Escape')
        }
        await page.waitForTimeout(300)
        const file =
          target === 'Home' ? 'home' : `island-${target.toLowerCase()}`
        await page.screenshot({ path: join(out, `${file}.png`) })
      }
      // Home up close, for details too small to judge at the app's own focus zoom.
      await page.getByRole('button', { name: HOME }).evaluate((b) => b.click())
      await page.keyboard.press('Escape')
      for (let k = 0; k < 3; k++)
        await page.getByRole('button', { name: 'Zoom in' }).click()
      await page.waitForTimeout(300)
      await page.screenshot({ path: join(out, 'home-detail.png') })
      // Home as a new user has it, before any Milestone
      await page.route('**/api/world/home/', (route) =>
        route.fulfill({ json: { milestones: 0 } }),
      )
      await page.reload()
      await worldDrawn(page)
      await page.getByRole('button', { name: HOME }).evaluate((b) => b.click())
      await page.keyboard.press('Escape')
      for (let k = 0; k < 3; k++)
        await page.getByRole('button', { name: 'Zoom in' }).click()
      await page.waitForTimeout(300)
      await page.screenshot({ path: join(out, 'home-new.png') })
    })
    rmSync(join(out, 'closeups.png'), { force: true })

    // Zone views, as a person gets by choosing a Zone's name, in landscape and portrait.
    // An older commit with no Zone view takes none.
    for (const [suffix, viewport] of [
      ['', { width: 1440, height: 900 }],
      ['-portrait', { width: 390, height: 844 }],
    ]) {
      await shoot(`zones${suffix}`, viewport, async (page) => {
        for (const { island, zone, file } of zoneViews) {
          await page
            .getByRole('button', { name: `Focus on ${island}` })
            .evaluate((b) => b.click())
          await page
            .getByRole('group', { name: island, exact: true })
            .getByRole('button', { name: zone, exact: true })
            .evaluate((b) => b.click())
          const back = page.getByRole('button', { name: /Back to World/ })
          if (!(await back.isVisible().catch(() => false))) {
            await page.keyboard.press('Escape')
            continue
          }
          await page.waitForTimeout(300)
          await page.screenshot({ path: join(out, `${file}${suffix}.png`) })
          await page.keyboard.press('Escape')
          await page.waitForTimeout(300)
          if (suffix || file !== zoneViews[0].file) continue
          // Back in the World as it was, with focus on the Zone's name
          await page.screenshot({ path: join(out, 'zone-back.png') })
          // A reload in a Zone view shows the World
          await page
            .getByRole('group', { name: island, exact: true })
            .getByRole('button', { name: zone, exact: true })
            .evaluate((b) => b.click())
          await page.reload()
          await worldDrawn(page)
          await page.screenshot({ path: join(out, 'zone-reload.png') })
          // The Zone view's link to the Board at its Stage
          await page
            .getByRole('button', { name: `Focus on ${island}` })
            .evaluate((b) => b.click())
          await page
            .getByRole('group', { name: island, exact: true })
            .getByRole('button', { name: zone, exact: true })
            .evaluate((b) => b.click())
          await page
            .getByRole('link', { name: `Open the Board at ${zone}` })
            .click()
          await page.getByRole('list', { name: 'Stages' }).waitFor()
          await page.waitForTimeout(300)
          await page.screenshot({ path: join(out, 'zone-board.png') })
          await page.goto(`${vite.url}/world`)
          await worldDrawn(page)
        }
      })
      rmSync(join(out, `zones${suffix}.png`), { force: true })
    }

    report.problems = problems
    writeFileSync(
      join(out, 'report.json'),
      JSON.stringify(report, null, 2) + '\n',
    )
    console.log(JSON.stringify(report, null, 2))
    console.log(`\nShots in ${out}`)
    process.exitCode = report.console.length || problems.length ? 1 : 0
  } finally {
    await browser?.close()
    vite?.stop()
    web.cleanup()
  }
}

main().catch((e) => {
  console.error(e)
  process.exit(2)
})
