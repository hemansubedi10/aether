// Update check: when Heman publishes a new @hemansubedi10/aethercli to npm,
// opening the CLI shows a prominent popup with the update command.
//
// Rules: cached in ~/.aether/update-check.json, network at most once per 6h,
// 1.5s timeout, never blocks or fails the CLI (offline = silent), opt out
// with AETHER_NO_UPDATE_CHECK=1. AETHER_UPDATE_REGISTRY_URL overrides the
// registry document URL (used by tests / mirrors).
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { randomBytes } from "node:crypto";

export const PACKAGE_NAME = "@hemansubedi10/aethercli";
export const UPDATE_COMMAND = `npm install -g ${PACKAGE_NAME}`;
export const CHANGELOG_URL = "https://github.com/hemansubedi10/aether/blob/main/CHANGELOG.md";
export const DEFAULT_REGISTRY_URL =
  "https://registry.npmjs.org/" + encodeURIComponent(PACKAGE_NAME).replace("%40", "@") + "/latest";
export const UPDATE_CACHE_TTL_MS = 6 * 60 * 60 * 1000;
export const UPDATE_TIMEOUT_MS = 1500;

export interface UpdateInfo {
  current: string;
  latest: string;
  updateAvailable: boolean;
  command: string;
  changelogUrl: string;
  checkedAt: number;
  fromCache: boolean;
}

export interface UpdateCache {
  latest: string;
  checkedAt: number;
}

export function updateCachePath(): string {
  return path.join(os.homedir(), ".aether", "update-check.json");
}

/** Parse "1.2.3" / "v1.2.3-beta.1" into comparable parts, or null. */
export function parseVersion(v: string): { parts: number[]; prerelease: string } | null {
  const m = String(v ?? "").trim().match(/^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+.*)?$/);
  if (!m) return null;
  return { parts: [Number(m[1]), Number(m[2]), Number(m[3])], prerelease: m[4] ?? "" };
}

/** -1 / 0 / 1. Unparseable versions compare equal (never nag on garbage). */
export function compareVersions(a: string, b: string): number {
  const pa = parseVersion(a);
  const pb = parseVersion(b);
  if (!pa || !pb) return 0;
  for (let i = 0; i < 3; i++) {
    if (pa.parts[i] !== pb.parts[i]) return pa.parts[i] < pb.parts[i] ? -1 : 1;
  }
  // Release > prerelease of the same version.
  if (!pa.prerelease && pb.prerelease) return 1;
  if (pa.prerelease && !pb.prerelease) return -1;
  if (pa.prerelease === pb.prerelease) return 0;
  return pa.prerelease < pb.prerelease ? -1 : 1;
}

export function isNewerVersion(latest: string, current: string): boolean {
  return compareVersions(latest, current) > 0;
}

export function readUpdateCache(file = updateCachePath()): UpdateCache | null {
  try {
    const obj = JSON.parse(fs.readFileSync(file, "utf8"));
    if (typeof obj?.latest === "string" && parseVersion(obj.latest) &&
        typeof obj?.checkedAt === "number" && Number.isFinite(obj.checkedAt)) {
      return { latest: obj.latest, checkedAt: obj.checkedAt };
    }
  } catch { /* missing/corrupt cache = no cache */ }
  return null;
}

export function writeUpdateCache(cache: UpdateCache, file = updateCachePath()): void {
  try {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.tmp-${process.pid}-${randomBytes(4).toString("hex")}`;
    fs.writeFileSync(tmp, JSON.stringify(cache, null, 2) + "\n", { encoding: "utf8", mode: 0o600 });
    fs.renameSync(tmp, file);
  } catch { /* cache is best-effort */ }
}

export type FetchLatest = (url: string, timeoutMs: number) => Promise<string | null>;

async function defaultFetchLatest(url: string, timeoutMs: number): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  timer.unref?.();
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { accept: "application/json", "user-agent": "aethercli-update-check" },
    });
    if (!res.ok) return null;
    const data: any = await res.json();
    const version = data?.version ?? data?.["dist-tags"]?.latest;
    return typeof version === "string" && parseVersion(version) ? version : null;
  } catch {
    return null; // offline / DNS / timeout: silent
  } finally {
    clearTimeout(timer);
  }
}

export interface CheckUpdateOptions {
  current: string;
  force?: boolean;
  cacheFile?: string;
  registryUrl?: string;
  fetchLatest?: FetchLatest;
  now?: number;
  env?: NodeJS.ProcessEnv;
}

/** Returns update info, or null when opted out / unknown / offline with no
 *  fresh cache. Never throws. */
export async function checkForUpdate(opts: CheckUpdateOptions): Promise<UpdateInfo | null> {
  const env = opts.env ?? process.env;
  if (env.AETHER_NO_UPDATE_CHECK === "1" && !opts.force) return null;
  const now = opts.now ?? Date.now();
  const cacheFile = opts.cacheFile ?? updateCachePath();
  const cached = readUpdateCache(cacheFile);
  const fresh = cached !== null && now - cached.checkedAt < UPDATE_CACHE_TTL_MS && cached.checkedAt <= now;

  const toInfo = (latest: string, checkedAt: number, fromCache: boolean): UpdateInfo => ({
    current: opts.current,
    latest,
    updateAvailable: isNewerVersion(latest, opts.current),
    command: UPDATE_COMMAND,
    changelogUrl: CHANGELOG_URL,
    checkedAt,
    fromCache,
  });

  if (fresh && !opts.force) return toInfo(cached.latest, cached.checkedAt, true);

  const url = opts.registryUrl ?? env.AETHER_UPDATE_REGISTRY_URL ?? DEFAULT_REGISTRY_URL;
  let latest: string | null = null;
  try {
    latest = await (opts.fetchLatest ?? defaultFetchLatest)(url, UPDATE_TIMEOUT_MS);
  } catch {
    latest = null;
  }
  if (latest) {
    writeUpdateCache({ latest, checkedAt: now }, cacheFile);
    return toInfo(latest, now, false);
  }
  // Offline: a stale cache that already knows about a newer version may
  // still be shown; otherwise stay silent rather than guessing.
  if (cached && isNewerVersion(cached.latest, opts.current)) {
    return toInfo(cached.latest, cached.checkedAt, true);
  }
  return null;
}

function box(lines: string[], color: boolean): string {
  const width = Math.max(...lines.map((l) => l.length));
  const paint = (s: string) => (color ? `\x1b[35;1m${s}\x1b[0m` : s);
  const top = paint("╭" + "─".repeat(width + 2) + "╮");
  const bottom = paint("╰" + "─".repeat(width + 2) + "╯");
  const body = lines.map((l) => paint("│") + " " + l.padEnd(width) + " " + paint("│"));
  return [top, ...body, bottom].join("\n");
}

/** Prominent popup for TTY; one plain line for non-TTY / NO_COLOR pipes. */
export function formatUpdatePopup(
  info: UpdateInfo,
  opts: { tty?: boolean; color?: boolean } = {}
): string {
  if (!info.updateAvailable) return "";
  const tty = opts.tty ?? Boolean(process.stdout.isTTY);
  const color = tty && (opts.color ?? !process.env.NO_COLOR);
  if (!tty) {
    return `Aether update available: ${info.current} -> ${info.latest}. Run: ${info.command} (changelog: ${info.changelogUrl})`;
  }
  return box([
    `✦ Aether update available!  ${info.current}  →  ${info.latest}`,
    "",
    `Update now:  ${info.command}`,
    `What's new:  ${info.changelogUrl}`,
    `Or run:      aether update`,
  ], color);
}

export function formatUpdateStatus(info: UpdateInfo | null, current: string): string {
  if (!info) {
    return [
      `Aether ${current} — could not check npm for updates (offline, timed out, or opted out).`,
      `Manual update: ${UPDATE_COMMAND}`,
    ].join("\n");
  }
  if (!info.updateAvailable) {
    return `Aether ${current} is up to date (latest on npm: ${info.latest}).`;
  }
  return formatUpdatePopup(info, { tty: true });
}
