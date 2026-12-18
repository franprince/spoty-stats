#!/usr/bin/env python3
"""Saves one screenshot per view, theme and width of a running Music Stats.

Usage:
  python3 tests/visual/capture.py <base url> <output folder>
      [--signin-url URL] [--empty-url URL] [--only TEXT]
      [--themes dark,light] [--widths 320,360,820,1440] [--chromium PATH]

Purpose: the before and after pictures of a visual change, taken the same way
every time, on an invented archive (see make_fixture.py). It drives a local
headless Chromium over the DevTools protocol. It only reads the app: the
clicks it makes open a dialog, open the filters and pick custom dates.

For repeatable pictures it starts from a fresh browser profile, sets the page
clock to a fixed moment and timezone, and asks for reduced motion, so pages
open in their finished state.

  --signin-url  a second server started with APP_PASSWORD, for the sign-in page
  --empty-url   a server on an empty database, for the first-run screen
  --only        capture only the states whose name contains TEXT
  --themes      capture only these themes
  --widths      capture these widths (default 360,820,1440; 320 is the
                narrowest width the app supports)

Needs the `websockets` Python package and a Chromium (`chromium-browser`,
`chromium` or `google-chrome` on PATH, or --chromium). It is not part of
`bun run test`. See specs/2026-11-20-unified-theme-navigation/verification.md.
"""
import argparse
import asyncio
import base64
import json
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import websockets

VIEWS = [
    ("home", "?tab=home"),
    ("moments-on-this-day", "?tab=moments&section=on-this-day"),
    ("moments-milestones", "?tab=moments&section=milestones"),
    ("favorites-top", "?tab=favorites&section=top"),
    ("favorites-on-repeat", "?tab=favorites&section=on-repeat"),
    ("favorites-weekly", "?tab=favorites&section=weekly"),
    ("favorites-spoken", "?tab=favorites&section=spoken"),
    ("explore-habits", "?tab=explore&section=habits"),
    ("explore-compare", "?tab=explore&section=compare"),
    ("explore-chapters", "?tab=explore&section=chapters"),
    ("explore-rediscovery", "?tab=explore&section=rediscovery"),
    ("explore-journeys", "?tab=explore&section=journeys"),
    ("explore-context", "?tab=explore&section=context"),
    ("explore-sessions", "?tab=explore&section=sessions"),
    ("explore-stories", "?tab=explore&section=stories"),
    ("data-activity", "?tab=data&section=activity"),
    ("data-import", "?tab=data&section=import"),
    ("data-library", "?tab=data&section=library"),
    ("data-connections", "?tab=data&section=connections"),
    ("data-access", "?tab=data&section=access"),
    ("data-coverage", "?tab=data&section=coverage"),
]
WIDTHS = {320: 700, 360: 780, 820: 1100, 1440: 900}
DEFAULT_WIDTHS = (360, 820, 1440)
THEMES = ("dark", "light")
NOW = "2026-11-20T15:00:00Z"
TIMEZONE = "America/Argentina/Buenos_Aires"
MAX_HEIGHT = 15000

BOOT = """(() => {
  const base = Date.parse('%(now)s');
  const t0 = performance.now();
  const Real = Date;
  class Fixed extends Real {
    constructor(...args) {
      if (args.length) super(...args);
      else super(base + (performance.now() - t0));
    }
    static now() {
      return base + (performance.now() - t0);
    }
  }
  window.Date = Fixed;
  try {
    localStorage.setItem('spotystats-theme', '%(theme)s');
  } catch {}
  %(extra)s
})();"""

HOLD_REQUESTS = """
  const realFetch = window.fetch;
  window.fetch = (url, ...rest) =>
    String(url).includes('/api/') && !String(url).includes('/api/session')
      ? new Promise(() => {})
      : realFetch(url, ...rest);
"""
FAIL_REQUESTS = """
  const realFetch = window.fetch;
  window.fetch = (url, ...rest) =>
    String(url).includes('/api/') && !String(url).includes('/api/session')
      ? Promise.resolve(
          new Response(JSON.stringify({ error: 'Unavailable for this picture.' }), {
            status: 500,
            headers: { 'Content-Type': 'application/json' },
          }),
        )
      : realFetch(url, ...rest);
"""

SETTLED = """(async () => {
  const start = performance.now();
  const pause = (ms) => new Promise((done) => setTimeout(done, ms));
  const waiting = () =>
    !document.querySelector('main') ||
    document.querySelector(
      'main .analytics-skeleton, main .analytics-loading, [aria-busy="true"]',
    ) ||
    [...document.querySelectorAll('main [role="status"]')].some((node) =>
      /loading|calculating|opening/i.test(node.textContent || ''),
    );
  const walk = async () => {
    const total = document.documentElement.scrollHeight;
    for (let y = 0; y < total; y += window.innerHeight) {
      window.scrollTo(0, y);
      await pause(120);
    }
    return total;
  };
  // Panels that load when they scroll into view show a loader until then, so
  // the page is walked whenever it has grown and while anything still loads.
  let settled = false;
  for (let calm = 0, walked = -1, stuck = 0; performance.now() - start < %(limit)d; ) {
    const grown = document.documentElement.scrollHeight !== walked;
    if (document.querySelector('main') && (grown || stuck >= 8)) {
      walked = await walk();
      stuck = 0;
      calm = 0;
      continue;
    }
    if (waiting()) {
      calm = 0;
      stuck++;
    } else if (++calm >= 6) {
      settled = true;
      break;
    }
    await pause(150);
  }
  await document.fonts.ready;
  window.scrollTo(0, 0);
  await pause(400);
  return settled;
})()"""

OPEN_DIALOG = """(() => {
  const name = document.querySelector('table .ui-button.is-text');
  if (!name) return false;
  name.click();
  return true;
})()"""
DIALOG_OPEN = """new Promise((resolve) => {
  const start = performance.now();
  const tick = () => {
    const dialog = document.querySelector('dialog[open]');
    const ready = dialog && !dialog.querySelector('.analytics-loading, [aria-busy="true"]');
    if (ready || performance.now() - start > 12000)
      setTimeout(() => resolve(!!ready), 600);
    else setTimeout(tick, 150);
  };
  tick();
})"""
OPEN_FILTERS = """(() => {
  const toggle = document.querySelector('.period-toggle');
  if (!toggle) return false;
  if (toggle.getAttribute('aria-expanded') !== 'true') toggle.click();
  return true;
})()"""
PICK_EMPTY_DATES = """new Promise((resolve) => {
  const custom = [...document.querySelectorAll('.period-panel button')].find(
    (button) => /custom dates/i.test(button.textContent || ''),
  );
  if (!custom) return resolve(false);
  custom.click();
  setTimeout(() => {
    const set = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set;
    const fields = document.querySelectorAll('.period-panel input[type="date"]');
    if (fields.length < 2) return resolve(false);
    ['2019-01-01', '2019-01-31'].forEach((value, index) => {
      set.call(fields[index], value);
      fields[index].dispatchEvent(new Event('input', { bubbles: true }));
      fields[index].dispatchEvent(new Event('change', { bubbles: true }));
    });
    resolve(true);
  }, 300);
})"""


class Browser:
    """A minimal DevTools-protocol client for one page."""

    def __init__(self, socket):
        self.socket = socket
        self.next_id = 0
        self.replies = {}
        self.events = {}
        self.session = None
        self.wide = []
        self.reader = asyncio.create_task(self._read())

    async def _read(self):
        async for raw in self.socket:
            message = json.loads(raw)
            if "id" in message:
                future = self.replies.pop(message["id"], None)
                if future and not future.done():
                    future.set_result(message)
            else:
                for future in self.events.pop(message.get("method"), []):
                    if not future.done():
                        future.set_result(message.get("params", {}))

    async def send(self, method, **params):
        self.next_id += 1
        message = {"id": self.next_id, "method": method, "params": params}
        if self.session and not method.startswith("Target."):
            message["sessionId"] = self.session
        future = asyncio.get_running_loop().create_future()
        self.replies[self.next_id] = future
        await self.socket.send(json.dumps(message))
        reply = await asyncio.wait_for(future, 60)
        if "error" in reply:
            raise RuntimeError(f"{method}: {reply['error'].get('message')}")
        return reply.get("result", {})

    def event(self, name):
        future = asyncio.get_running_loop().create_future()
        self.events.setdefault(name, []).append(future)
        return future

    async def run(self, expression):
        result = await self.send(
            "Runtime.evaluate",
            expression=expression,
            awaitPromise=True,
            returnByValue=True,
        )
        if "exceptionDetails" in result:
            raise RuntimeError(result["exceptionDetails"].get("text", "script failed"))
        return result.get("result", {}).get("value")

    async def open(self, url, limit=20000):
        loaded = self.event("Page.loadEventFired")
        await self.send("Page.navigate", url=url)
        try:
            await asyncio.wait_for(loaded, 30)
        except asyncio.TimeoutError:
            pass
        return await self.run(SETTLED % {"limit": limit})

    async def picture(self, path, full=True):
        params = {"format": "png"}
        if full:
            metrics = await self.send("Page.getLayoutMetrics")
            size = metrics["cssContentSize"]
            params["captureBeyondViewport"] = True
            params["clip"] = {
                "x": 0,
                "y": 0,
                "width": size["width"],
                "height": min(size["height"], MAX_HEIGHT),
                "scale": 1,
            }
        shot = await self.send("Page.captureScreenshot", **params)
        path.write_bytes(base64.b64decode(shot["data"]))
        # A page wider than its window scrolls sideways: report it.
        extra = await self.run(
            "document.documentElement.scrollWidth - window.innerWidth"
        )
        if extra and extra > 0:
            self.wide.append(f"{path.name} (+{extra}px)")


def find_chromium(explicit):
    for name in [explicit, "chromium-browser", "chromium", "google-chrome"]:
        if name and shutil.which(name):
            return shutil.which(name)
    sys.exit("No Chromium found. Pass --chromium PATH.")


async def capture(args):
    out = Path(args.out)
    out.mkdir(parents=True, exist_ok=True)
    profile = tempfile.mkdtemp(prefix="music-stats-shots-")
    process = subprocess.Popen(
        [
            find_chromium(args.chromium),
            "--headless=new",
            "--remote-debugging-port=0",
            f"--user-data-dir={profile}",
            "--no-first-run",
            "--no-default-browser-check",
            "--hide-scrollbars",
            "--disable-gpu",
            "--force-color-profile=srgb",
            "about:blank",
        ],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
    )
    try:
        port_file = Path(profile) / "DevToolsActivePort"
        deadline = time.time() + 20
        while not port_file.exists():
            if time.time() > deadline:
                sys.exit("Chromium did not start.")
            await asyncio.sleep(0.1)
        port, path = port_file.read_text().split("\n")[:2]
        async with websockets.connect(
            f"ws://127.0.0.1:{port}{path}", max_size=None
        ) as socket:
            browser = Browser(socket)
            target = await browser.send("Target.createTarget", url="about:blank")
            attached = await browser.send(
                "Target.attachToTarget", targetId=target["targetId"], flatten=True
            )
            browser.session = attached["sessionId"]
            await browser.send("Page.enable")
            await browser.send("Runtime.enable")
            # A page in the background does not run in-view observers.
            await browser.send("Page.bringToFront")
            await browser.send(
                "Emulation.setEmulatedMedia",
                features=[{"name": "prefers-reduced-motion", "value": "reduce"}],
            )
            await browser.send("Emulation.setTimezoneOverride", timezoneId=TIMEZONE)
            slow = await shoot_all(browser, args, out)
            wide = browser.wide
            browser.reader.cancel()
        if slow:
            print(f"{len(slow)} pictures were taken before the page settled:")
            for name in slow:
                print(f"  {name}")
        if wide:
            print(f"{len(wide)} pages are wider than their window:")
            for name in wide:
                print(f"  {name}")
        else:
            print("No page is wider than its window.")
    finally:
        process.terminate()
        try:
            process.wait(10)
        except subprocess.TimeoutExpired:
            process.kill()
        shutil.rmtree(profile, ignore_errors=True)


async def shoot_all(browser, args, out):
    slow = []
    count = 0

    def wanted(name):
        return not args.only or args.only in name

    async def boot(theme, extra=""):
        added = await browser.send(
            "Page.addScriptToEvaluateOnNewDocument",
            source=BOOT % {"now": NOW, "theme": theme, "extra": extra},
        )
        return added["identifier"]

    async def unboot(identifier):
        await browser.send(
            "Page.removeScriptToEvaluateOnNewDocument", identifier=identifier
        )

    for theme in args.themes:
        for width in args.widths:
            height = WIDTHS[width]
            await browser.send(
                "Emulation.setDeviceMetricsOverride",
                width=width,
                height=height,
                deviceScaleFactor=1,
                mobile=False,
            )
            suffix = f"__{theme}__{width}.png"
            script = await boot(theme)
            for name, search in VIEWS:
                if not wanted(name):
                    continue
                started = time.time()
                settled = await browser.open(f"{args.base}/{search}")
                await browser.picture(out / f"{name}{suffix}")
                count += 1
                if not settled:
                    slow.append(f"{name}{suffix} ({time.time() - started:.0f}s)")
            if wanted("state-dialog"):
                await browser.open(f"{args.base}/?tab=favorites&section=top")
                if await browser.run(OPEN_DIALOG):
                    if not await browser.run(DIALOG_OPEN):
                        slow.append(f"state-dialog{suffix}")
                    await browser.picture(out / f"state-dialog{suffix}", full=False)
                    count += 1
            if wanted("state-filters"):
                await browser.open(f"{args.base}/?tab=favorites&section=top")
                if await browser.run(OPEN_FILTERS):
                    await asyncio.sleep(0.4)
                    await browser.picture(out / f"state-filters{suffix}", full=False)
                    count += 1
            if wanted("state-empty"):
                await browser.open(f"{args.base}/?tab=favorites&section=top")
                await browser.run(OPEN_FILTERS)
                await asyncio.sleep(0.3)
                if await browser.run(PICK_EMPTY_DATES):
                    await browser.run(SETTLED % {"limit": 12000})
                    await browser.picture(out / f"state-empty{suffix}")
                    count += 1
            await unboot(script)
            if wanted("state-loading"):
                script = await boot(theme, HOLD_REQUESTS)
                await browser.open(f"{args.base}/?tab=explore&section=habits", 2500)
                await browser.picture(out / f"state-loading{suffix}")
                count += 1
                await unboot(script)
            if wanted("state-error"):
                script = await boot(theme, FAIL_REQUESTS)
                await browser.open(f"{args.base}/?tab=explore&section=habits", 6000)
                await browser.picture(out / f"state-error{suffix}")
                count += 1
                await unboot(script)
            script = await boot(theme)
            if args.signin_url and wanted("state-sign-in"):
                await browser.open(f"{args.signin_url}/", 6000)
                await browser.picture(out / f"state-sign-in{suffix}")
                count += 1
            if args.empty_url and wanted("state-first-run"):
                await browser.open(f"{args.empty_url}/", 8000)
                await browser.picture(out / f"state-first-run{suffix}")
                count += 1
            await unboot(script)
            print(f"{theme} {width}px done ({count} pictures so far)", flush=True)
    print(f"{count} pictures in {out}")
    return slow


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("base", help="for example http://127.0.0.1:3105")
    parser.add_argument("out", help="folder for the PNG files")
    parser.add_argument("--signin-url")
    parser.add_argument("--empty-url")
    parser.add_argument("--only")
    parser.add_argument("--themes", default=",".join(THEMES))
    parser.add_argument("--widths", default=",".join(str(w) for w in DEFAULT_WIDTHS))
    parser.add_argument("--chromium")
    args = parser.parse_args()
    args.base = args.base.rstrip("/")
    args.themes = [t for t in args.themes.split(",") if t in THEMES]
    args.widths = [int(w) for w in args.widths.split(",") if int(w) in WIDTHS]
    for name in ("signin_url", "empty_url"):
        if getattr(args, name):
            setattr(args, name, getattr(args, name).rstrip("/"))
    asyncio.run(capture(args))


if __name__ == "__main__":
    main()
