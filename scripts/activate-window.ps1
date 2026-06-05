param([string]$ProcessName = 'WindowsTerminal')

Add-Type @"
using System;
using System.Runtime.InteropServices;
public class WTActivator {
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll")] public static extern void keybd_event(byte bVk, byte bScan, uint dwFlags, int dwExtraInfo);
    public static void ForceForeground(IntPtr h) {
        if (IsIconic(h)) ShowWindow(h, 9);
        keybd_event(0x12, 0, 0, 0);
        SetForegroundWindow(h);
        keybd_event(0x12, 0, 2, 0);
    }
}
"@

# Walk up the process tree to find the ancestor WindowsTerminal
$target = $null
$pid2 = $PID
for ($i = 0; $i -lt 10; $i++) {
    $cim = Get-CimInstance Win32_Process -Filter "ProcessId=$pid2" -ErrorAction SilentlyContinue
    if (-not $cim) { break }
    $pid2 = $cim.ParentProcessId
    if (-not $pid2 -or $pid2 -eq 0) { break }
    $parent = Get-Process -Id $pid2 -ErrorAction SilentlyContinue
    if ($parent -and $parent.ProcessName -eq $ProcessName) {
        $target = $parent
        break
    }
}

# Fallback: first process with that name
if (-not $target) {
    $target = Get-Process -Name $ProcessName -ErrorAction SilentlyContinue | Select-Object -First 1
}

if ($target -and $target.MainWindowHandle -ne [IntPtr]::Zero) {
    [WTActivator]::ForceForeground($target.MainWindowHandle)
}
