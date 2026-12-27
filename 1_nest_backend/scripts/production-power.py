"""Scoped Windows power requests. stdin EOF also covers abrupt owner exit."""
import ctypes as ct
import sys
from ctypes import wintypes as win

class Reason(ct.Structure):
    _fields_ = [('version', win.ULONG), ('flags', win.DWORD), ('reason', win.LPWSTR),
                ('reserved', ct.c_void_p * 2)]

def main():
    k = ct.WinDLL('kernel32', use_last_error=True)
    k.PowerCreateRequest.argtypes = [ct.POINTER(Reason)]
    k.PowerCreateRequest.restype = win.HANDLE
    for op in (k.PowerSetRequest, k.PowerClearRequest):
        op.argtypes = [win.HANDLE, ct.c_int]
        op.restype = win.BOOL
    k.CloseHandle.argtypes = [win.HANDLE]
    ctx = Reason(0, 1, 'Threads Studio: active local DRAFT production')
    # Permit bounded renewal after an observed wake/gap. Balance each set on the
    # same handle before replacing it, even when an operation fails.
    while True:
        if not hold(k, ctx):
            return

def hold(k, ctx):
    handle = k.PowerCreateRequest(ct.byref(ctx))
    if not handle or handle == win.HANDLE(-1).value:
        raise ct.WinError(ct.get_last_error())
    acquired = []
    try:
        for kind in (1, 3):  # SystemRequired + ExecutionRequired. No display request.
            if not k.PowerSetRequest(handle, kind):
                raise ct.WinError(ct.get_last_error())
            acquired.append(kind)
        print("HELD", flush=True)
        renew = sys.stdin.buffer.read(1) == b'R'
    finally:
        cleared = [k.PowerClearRequest(handle, kind) for kind in reversed(acquired)]
        closed = k.CloseHandle(handle)
        if not closed or not all(cleared):
            raise RuntimeError('POWER_RELEASE_UNVERIFIED')
        print("RELEASED", flush=True)
    return renew

if __name__ == '__main__':
    main()
