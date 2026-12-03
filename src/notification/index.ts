/**
 * 通知模块导出
 */

export { sendSystemNotification } from './system';
export { speakNotification } from './voice';
export {
  getTerminalApp,
  getMacOSTerminalBundleId,
  getMacOSFocusCommand,
  activateTerminalWindow,
  platform
} from './terminal';
