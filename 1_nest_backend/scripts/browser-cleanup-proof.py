"""Read-only, fail-closed check of an interrupted browser monitor's process cohort."""
import json
import sys
import psutil

def verify(pids):
    if not pids or len(pids) > 512 or any(type(i) is not int or i < 1 for i in pids):
        raise ValueError("OWNERSHIP_UNKNOWN")
    # Missing creation dates in legacy captures: a reused PID is ambiguous, never terminate it.
    if any(psutil.pid_exists(i) for i in pids):
        raise RuntimeError("RECORDED_PID_STILL_PRESENT")
    for proc in psutil.process_iter():
        try:
            if proc.ppid() in pids:
                raise RuntimeError("RECORDED_DESCENDANT_PRESENT")
            name = proc.name().lower()
            if name not in ('chrome.exe','msedge.exe','chrome-headless-shell.exe','headless_shell.exe',
                            'python.exe','pythonw.exe','node.exe','ffmpeg.exe','ffprobe.exe'):
                continue
            args = ' '.join(proc.cmdline()).lower()
            if any(s in args for s in ('browser-resource-monitor.py','puppeteer_dev_chrome_profile',
                                        'puppeteer_dev_chrome','--remote-debugging-pipe',
                                        'kokoro-studio.py','studio-render.cjs')):
                raise RuntimeError("POSSIBLE_WORKER_REMAINS")
        except psutil.NoSuchProcess:
            continue
    print('OWNED_TREE_ABSENT')

if __name__ == '__main__':
    try:
        verify(json.loads(sys.stdin.readline()))
    except Exception:
        sys.exit(1)
