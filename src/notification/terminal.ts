/**
 * 终端检测和激活模块
 */

import { execSync, execFileSync } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { TerminalApp, Platform } from '../types';

const platform = process.platform as Platform;

const DEFAULT_MACOS_BUNDLE_ID = 'com.apple.Terminal';

/**
 * 仅作兼容保留与非直观 TERM_PROGRAM 名称兜底（macOS 默认自动探测 Bundle ID）
 */
export const macOSBundleIds: Record<string, string> = {
  'Warp': 'dev.warp.Warp-Stable',
  'iTerm': 'com.googlecode.iterm2',
  'Ghostty': 'com.mitchellh.ghostty',
  'Rex': 'com.superlogical.rex',
  'Terminal': DEFAULT_MACOS_BUNDLE_ID
};

/**
 * TERM_PROGRAM 值与 .app 文件名不一致时的别名兜底
 */
const TERM_PROGRAM_ALIASES: Record<string, string> = {
  'apple_terminal': 'com.apple.Terminal',
  'iterm.app': 'com.googlecode.iterm2',
  'iterm': 'com.googlecode.iterm2',
  'iterm2': 'com.googlecode.iterm2',
  'warpterminal': 'dev.warp.Warp-Stable',
  'warp': 'dev.warp.Warp-Stable',
  'vscode': 'com.microsoft.VSCode',
  'vscode-insiders': 'com.microsoft.VSCodeInsiders',
  'wezterm': 'com.github.wez.wezterm',
  'ghostty': 'com.mitchellh.ghostty',
  'alacritty': 'org.alacritty',
  'kitty': 'net.kovidgoyal.kitty',
  'hyper': 'co.zeit.hyper',
  'tabby': 'org.tabby',
  'rio': 'com.raphaelamorim.rio'
};

const NON_APP_TERM_PROGRAMS = new Set(['tmux', 'screen', 'dumb']);

let cachedMacOSBundleId: string | null = null;

function extractPlistField(plistPath: string, key: string): string | null {
  try {
    const value = execFileSync('plutil', ['-extract', key, 'raw', plistPath], {
      encoding: 'utf-8',
      timeout: 2000,
      stdio: ['ignore', 'pipe', 'ignore']
    }).trim();
    return value || null;
  } catch {
    return null;
  }
}

function isPlistTruthy(value: string | null): boolean {
  if (!value) return false;
  const lower = value.toLowerCase();
  return lower === 'true' || lower === '1';
}

/**
 * 读取 .app 包的 CFBundleIdentifier，自动跳过后台/无界面辅助应用
 */
function readGuiAppBundleId(appPath: string): string | null {
  const plistPath = path.join(appPath, 'Contents', 'Info.plist');
  if (!fs.existsSync(plistPath)) return null;

  // 跳过 LSUIElement / LSBackgroundOnly 的后台服务包（例如 Rex Server.app）
  if (
    isPlistTruthy(extractPlistField(plistPath, 'LSUIElement')) ||
    isPlistTruthy(extractPlistField(plistPath, 'LSBackgroundOnly'))
  ) {
    return null;
  }

  return extractPlistField(plistPath, 'CFBundleIdentifier');
}

/**
 * 沿父进程树向上追溯所属的 macOS GUI .app Bundle ID
 */
function detectBundleIdFromProcessTree(): string | null {
  try {
    const output = execFileSync('ps', ['-axo', 'pid=,ppid=,comm='], {
      encoding: 'utf-8',
      timeout: 3000,
      stdio: ['ignore', 'pipe', 'ignore']
    });

    const procMap = new Map<number, { ppid: number; comm: string }>();
    for (const line of output.split('\n')) {
      const match = line.match(/^\s*(\d+)\s+(\d+)\s+(.+)$/);
      if (match) {
        procMap.set(parseInt(match[1], 10), {
          ppid: parseInt(match[2], 10),
          comm: match[3].trim()
        });
      }
    }

    let pid = process.ppid;
    const visited = new Set<number>();
    for (let depth = 0; depth < 25 && pid > 1 && !visited.has(pid); depth++) {
      visited.add(pid);
      const info = procMap.get(pid);
      if (!info) break;

      // 非贪婪匹配最外层 .app（兼容 Electron 等 Frameworks/Helper.app 结构）
      const appMatch = info.comm.match(/^(.+?\.app)\/Contents\//);
      if (appMatch) {
        const bundleId = readGuiAppBundleId(appMatch[1]);
        if (bundleId) {
          return bundleId;
        }
      }

      pid = info.ppid;
    }
  } catch {
    // 忽略进程树探测失败，继续后续策略
  }
  return null;
}

/**
 * 按应用名在本地查找 .app 并提取 Bundle ID（先查标准目录，再回退 Spotlight）
 */
function findBundleIdByAppName(name: string): string | null {
  const cleanName = name.trim().replace(/\.app$/i, '');
  if (!cleanName || NON_APP_TERM_PROGRAMS.has(cleanName.toLowerCase())) {
    return null;
  }

  const targetFile = `${cleanName.toLowerCase()}.app`;
  const searchDirs = [
    '/Applications',
    path.join(os.homedir(), 'Applications'),
    '/System/Applications',
    '/System/Applications/Utilities'
  ];

  for (const dir of searchDirs) {
    try {
      if (!fs.existsSync(dir)) continue;
      for (const entry of fs.readdirSync(dir)) {
        if (entry.toLowerCase() === targetFile) {
          const bundleId = readGuiAppBundleId(path.join(dir, entry));
          if (bundleId) return bundleId;
        }
      }
    } catch {
      // 忽略目录权限错误
    }
  }

  // Spotlight 兜底（支持非标准安装目录）
  if (!/["'\\\/\0]/.test(cleanName)) {
    try {
      const query = `kMDItemContentType == "com.apple.application-bundle" && kMDItemFSName == "${cleanName}.app"c`;
      const output = execFileSync('mdfind', [query], {
        encoding: 'utf-8',
        timeout: 3000,
        stdio: ['ignore', 'pipe', 'ignore']
      });
      const candidates = output
        .split('\n')
        .map(line => line.trim())
        .filter(Boolean)
        .sort((a, b) => {
          const rank = (p: string) =>
            p.startsWith('/Applications/') ? 0 : p.includes('/Applications/') ? 1 : 2;
          return rank(a) - rank(b);
        });

      for (const appPath of candidates) {
        const bundleId = readGuiAppBundleId(appPath);
        if (bundleId) return bundleId;
      }
    } catch {
      // Spotlight 不可用时静默忽略
    }
  }

  return null;
}

/**
 * 根据 TERM_PROGRAM 动态解析 macOS Bundle ID
 */
function detectBundleIdFromTermProgram(): string | null {
  const termProgram = (process.env.TERM_PROGRAM || '').trim();
  if (!termProgram) return null;

  const dynamicId = findBundleIdByAppName(termProgram);
  if (dynamicId) return dynamicId;

  const lower = termProgram.toLowerCase();
  if (TERM_PROGRAM_ALIASES[lower]) {
    return TERM_PROGRAM_ALIASES[lower];
  }

  return null;
}

/**
 * 自动探测当前 macOS 终端的 Bundle ID（带进程内缓存）
 *
 * 探测优先级：
 * 1. 环境变量 CC_NOTIFIER_BUNDLE_ID（显式覆盖）
 * 2. 父进程树向上追溯最外层 GUI .app 的 Info.plist
 * 3. LaunchServices 注入的 __CFBundleIdentifier
 * 4. TERM_PROGRAM 动态查找本地 .app / 别名兜底
 * 5. 回退到 com.apple.Terminal
 */
export function getMacOSTerminalBundleId(): string {
  if (platform !== 'darwin') return DEFAULT_MACOS_BUNDLE_ID;
  if (cachedMacOSBundleId) return cachedMacOSBundleId;

  const override = process.env.CC_NOTIFIER_BUNDLE_ID?.trim();
  if (override) {
    cachedMacOSBundleId = override;
    return cachedMacOSBundleId;
  }

  const detected =
    detectBundleIdFromProcessTree() ||
    process.env.__CFBundleIdentifier?.trim() ||
    detectBundleIdFromTermProgram() ||
    DEFAULT_MACOS_BUNDLE_ID;

  cachedMacOSBundleId = detected;
  return cachedMacOSBundleId;
}

/**
 * 检测当前终端应用
 */
export function getTerminalApp(): TerminalApp {
  const termProgram = process.env.TERM_PROGRAM || '';

  if (platform === 'darwin') {
    if (termProgram.includes('Warp')) {
      return 'Warp';
    } else if (termProgram.includes('iTerm')) {
      return 'iTerm';
    } else if (termProgram.toLowerCase().includes('ghostty')) {
      return 'Ghostty';
    } else if (termProgram.toLowerCase() === 'rex' || process.env.REX_SESSION) {
      return 'Rex';
    } else if (termProgram) {
      return termProgram;
    }
    return 'Terminal';
  } else if (platform === 'win32') {
    if (process.env.WT_SESSION) {
      return 'WindowsTerminal';
    } else if (process.env.TERM_PROGRAM === 'vscode') {
      return 'VSCode';
    }
    return 'cmd';
  }

  return 'Terminal';
}

/**
 * 激活 Windows 终端窗口
 *
 * Windows enforces a foreground lock: background processes calling
 * SetForegroundWindow only flash the taskbar icon instead of actually
 * bringing the window to front.  We use an external .ps1 script that
 * simulates an Alt keypress before calling SetForegroundWindow — the
 * OS allows a process that just received keyboard input to claim the
 * foreground, which lifts the restriction.
 *
 * Inline PowerShell via -Command is avoided because the C# Add-Type
 * here-string and nested double quotes break across the multiple
 * escaping layers (JS → cmd.exe → powershell).
 */
export function activateWindowsTerminal(terminalApp: TerminalApp): void {
  if (platform !== 'win32') return;

  try {
    let processName: string;

    switch (terminalApp) {
      case 'WindowsTerminal':
        processName = 'WindowsTerminal';
        break;
      case 'VSCode':
        processName = 'Code';
        break;
      default:
        return;
    }

    const os = require('os');
    const path = require('path');
    const scriptDir = path.join(os.homedir(), '.claude', 'cc-notifier', 'scripts');
    const scriptPath = path.join(scriptDir, 'activate-window.ps1');

    execSync(
      `powershell -NoProfile -ExecutionPolicy Bypass -File "${scriptPath}" ${processName}`,
      { stdio: 'ignore', timeout: 5000 }
    );
  } catch (error) {
    // 激活失败不影响主流程
  }
}

/**
 * 激活 macOS 终端窗口
 */
export function activateMacOSTerminal(terminalApp?: TerminalApp): void {
  if (platform !== 'darwin') return;

  try {
    const bundleId =
      (terminalApp && terminalApp !== 'Terminal' ? macOSBundleIds[terminalApp] : undefined) ||
      getMacOSTerminalBundleId();
    // 使用 -b 参数通过 Bundle ID 激活应用
    execFileSync('open', ['-b', bundleId], { stdio: 'ignore', timeout: 5000 });
  } catch (error) {
    // 激活失败不影响主流程
  }
}

/**
 * 激活终端窗口（跨平台）
 */
export function activateTerminalWindow(): void {
  if (platform === 'darwin') {
    activateMacOSTerminal();
  } else if (platform === 'win32') {
    activateWindowsTerminal(getTerminalApp());
  }
}

export { platform };
