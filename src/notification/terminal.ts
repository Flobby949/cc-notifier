/**
 * 终端检测和激活模块
 */

import { execSync } from 'child_process';
import { TerminalApp, Platform } from '../types';

const platform = process.platform as Platform;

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
 * macOS 终端 Bundle ID 映射
 */
export const macOSBundleIds: Record<string, string> = {
  'Warp': 'dev.warp.Warp-Stable',
  'iTerm': 'com.googlecode.iterm2',
  'Ghostty': 'com.mitchellh.ghostty',
  'Rex': 'com.superlogical.rex',
  'Terminal': 'com.apple.Terminal'
};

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
export function activateMacOSTerminal(terminalApp: TerminalApp): void {
  if (platform !== 'darwin') return;

  try {
    const bundleId = macOSBundleIds[terminalApp] || 'com.apple.Terminal';
    // 使用 -b 参数通过 Bundle ID 激活应用
    execSync(`open -b "${bundleId}"`, { stdio: 'ignore', timeout: 5000 });
  } catch (error) {
    // 激活失败不影响主流程
  }
}

/**
 * 激活终端窗口（跨平台）
 */
export function activateTerminalWindow(): void {
  const terminalApp = getTerminalApp();

  if (platform === 'darwin') {
    activateMacOSTerminal(terminalApp);
  } else if (platform === 'win32') {
    activateWindowsTerminal(terminalApp);
  }
}

export { platform };
