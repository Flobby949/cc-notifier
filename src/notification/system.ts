/**
 * 系统通知模块（跨平台）
 */

import { execFileSync } from 'child_process';
import notifier from 'node-notifier';
import { SessionData } from '../types';
import {
  platform,
  getTerminalApp,
  getMacOSTerminalBundleId,
  getMacOSFocusCommand,
  activateWindowsTerminal
} from './terminal';

/**
 * 发送系统通知（跨平台入口）
 * @param session 会话数据
 * @param customTitle 自定义标题（可选）
 */
export function sendSystemNotification(session: SessionData, customTitle?: string): void {
  const title = customTitle || (session.stopReason.includes('error') ? '⚠️ 任务完成（有错误）' : '✅ 任务完成');
  const durationText = session.duration ? `耗时 ${session.duration} 秒` : '';
  const message = customTitle ? session.stopReason : `会话: ${session.sessionId.substring(0, 8)}... ${durationText}`;

  if (platform === 'darwin') {
    sendMacOSNotification(title, message, session.stopReason.includes('error'));
  } else if (platform === 'win32') {
    sendWindowsNotification(title, message);
  } else {
    sendGenericNotification(title, message);
  }
}

/**
 * macOS 通知
 */
function sendMacOSNotification(title: string, message: string, isError: boolean): void {
  const sound = isError ? 'Basso' : 'Glass';
  const bundleId = getMacOSTerminalBundleId();
  const focusCommand = getMacOSFocusCommand();

  try {
    const args = [
      '-title', title,
      '-message', message,
      '-sound', sound,
      '-activate', bundleId
    ];
    if (focusCommand) {
      args.push('-execute', focusCommand);
    }
    execFileSync('terminal-notifier', args);
  } catch (error) {
    // 回退到原生通知
    try {
      const escapedMsg = message.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      const escapedTitle = title.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
      execFileSync('osascript', [
        '-e',
        `display notification "${escapedMsg}" with title "${escapedTitle}" sound name "${sound}"`
      ]);
    } catch (fallbackError) {
      console.error('macOS 通知发送失败:', fallbackError);
    }
  }
}

/**
 * Windows 通知
 */
function sendWindowsNotification(title: string, message: string): void {
  try {
    const terminalApp = getTerminalApp();

    notifier.notify({
      title: title,
      message: message,
      sound: true,
      wait: true
    }, (err, response, metadata) => {
      if (!err && metadata?.activationType === 'clicked') {
        activateWindowsTerminal(terminalApp);
      }
    });
  } catch (error) {
    // Windows 通知失败静默降级，不影响主流程
  }
}

/**
 * 通用通知（Linux 等平台）
 */
function sendGenericNotification(title: string, message: string): void {
  try {
    notifier.notify({
      title: title,
      message: message,
      sound: true
    });
  } catch (error) {
    // 通用通知失败静默降级，不影响主流程
  }
}
