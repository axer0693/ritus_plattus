$ErrorActionPreference = 'Stop'

$source = @'
using System;
using System.Runtime.InteropServices;

public static class TabletInput
{
    private const uint PT_PEN = 3;
    private const uint POINTER_FLAG_INRANGE = 0x00000002;
    private const uint POINTER_FLAG_INCONTACT = 0x00000004;
    private const uint POINTER_FLAG_DOWN = 0x00010000;
    private const uint POINTER_FLAG_UPDATE = 0x00020000;
    private const uint POINTER_FLAG_UP = 0x00040000;
    private const uint PEN_MASK_PRESSURE = 0x00000001;
    private const uint MOUSEEVENTF_MOVE = 0x0001;
    private const uint MOUSEEVENTF_LEFTDOWN = 0x0002;
    private const uint MOUSEEVENTF_LEFTUP = 0x0004;
    private const uint MOUSEEVENTF_RIGHTDOWN = 0x0008;
    private const uint MOUSEEVENTF_RIGHTUP = 0x0010;
    private const uint MOUSEEVENTF_WHEEL = 0x0800;
    private const uint MOUSEEVENTF_ABSOLUTE = 0x8000;
    private const uint MOUSEEVENTF_VIRTUALDESK = 0x4000;
    private static readonly IntPtr PenDevice;
    private static readonly IntPtr OriginalDpiContext;
    private static uint frameId;
    private static bool penIsDown;
    private static double lastPenX = 0.5;
    private static double lastPenY = 0.5;
    private static double relativeRemainderX;
    private static double relativeRemainderY;
    private static double scrollRemainder;

    [StructLayout(LayoutKind.Sequential)]
    private struct Point
    {
        public int X;
        public int Y;
        public Point(int x, int y) { X = x; Y = y; }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PointerInfo
    {
        public uint PointerType;
        public uint PointerId;
        public uint FrameId;
        public uint PointerFlags;
        public IntPtr SourceDevice;
        public IntPtr HwndTarget;
        public Point PixelLocation;
        public Point HimetricLocation;
        public Point PixelLocationRaw;
        public Point HimetricLocationRaw;
        public uint Time;
        public uint HistoryCount;
        public int InputData;
        public uint KeyStates;
        public ulong PerformanceCount;
        public int ButtonChangeType;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PointerPenInfo
    {
        public PointerInfo PointerInfo;
        public uint PenFlags;
        public uint PenMask;
        public uint Pressure;
        public uint Rotation;
        public int TiltX;
        public int TiltY;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct PointerTypeInfo
    {
        public uint Type;
        public PointerPenInfo PenInfo;
    }

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr CreateSyntheticPointerDevice(uint pointerType, uint maxCount, uint feedbackMode);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool InjectSyntheticPointerInput(IntPtr device, ref PointerTypeInfo pointerInfo, uint count);

    [DllImport("user32.dll")]
    private static extern void DestroySyntheticPointerDevice(IntPtr device);

    [DllImport("user32.dll")]
    private static extern int GetSystemMetrics(int index);

    [DllImport("user32.dll", SetLastError = true)]
    private static extern bool GetCursorPos(out Point point);

    [DllImport("user32.dll")]
    private static extern uint GetDpiForSystem();

    [DllImport("user32.dll", SetLastError = true)]
    private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr dpiContext);

    [DllImport("user32.dll")]
    private static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extraInfo);

    static TabletInput()
    {
        OriginalDpiContext = SetThreadDpiAwarenessContext(new IntPtr(-4));
        if (OriginalDpiContext == IntPtr.Zero)
            throw new InvalidOperationException("Windows could not enable per-monitor DPI awareness. Error " + Marshal.GetLastWin32Error() + ".");

        PenDevice = CreateSyntheticPointerDevice(PT_PEN, 1, 3);
        if (PenDevice == IntPtr.Zero)
            throw new InvalidOperationException("Windows could not create a synthetic pen device. Error " + Marshal.GetLastWin32Error() + ". Windows 10 version 1809 or newer is required.");
    }

    public static void Initialize() { }

    public static void Handle(
        string type,
        string pointerType,
        string mappingMode,
        string button,
        double x,
        double y,
        double deltaX,
        double deltaY,
        double pressure)
    {
        if (type == "release")
        {
            Release();
            return;
        }

        if (type == "click")
        {
            Click(button);
            return;
        }

        if (type == "scroll")
        {
            Scroll(deltaY);
            return;
        }

        if (pointerType == "pen")
        {
            if (mappingMode == "relative")
            {
                MoveMouseRelative(deltaX, deltaY);
                InjectPenAtCursor(type, pressure);
            }
            else
            {
                InjectPen(type, x, y, pressure);
                MoveMouseAbsolute(x, y);
            }
            return;
        }

        if (mappingMode == "relative")
            MoveMouseRelative(deltaX, deltaY);
        else
            MoveMouseAbsolute(x, y);
    }

    private static void InjectPen(string type, double x, double y, double pressure)
    {
        lastPenX = x;
        lastPenY = y;
        int width = Math.Max(1, GetSystemMetrics(78));
        int height = Math.Max(1, GetSystemMetrics(79));
        int pixelX = (int)Math.Round(x * (width - 1));
        int pixelY = (int)Math.Round(y * (height - 1));
        uint dpi = GetDpiForSystem();
        if (dpi == 0) dpi = 96;
        uint flags;
        if (type == "pointerDown")
        {
            flags = POINTER_FLAG_INRANGE | POINTER_FLAG_INCONTACT | POINTER_FLAG_DOWN;
            penIsDown = true;
        }
        else if (type == "pointerUp")
        {
            flags = POINTER_FLAG_INRANGE | POINTER_FLAG_UP;
            penIsDown = false;
        }
        else
        {
            flags = POINTER_FLAG_INRANGE | (penIsDown ? POINTER_FLAG_INCONTACT | POINTER_FLAG_UPDATE : POINTER_FLAG_UPDATE);
        }

        PointerInfo pointer = new PointerInfo();
        pointer.PointerType = PT_PEN;
        pointer.PointerId = 1;
        pointer.FrameId = ++frameId;
        pointer.PointerFlags = flags;
        pointer.PixelLocation = new Point(pixelX, pixelY);
        pointer.PixelLocationRaw = pointer.PixelLocation;
        pointer.HimetricLocation = new Point(
            (int)Math.Round(pixelX * 2540.0 / dpi),
            (int)Math.Round(pixelY * 2540.0 / dpi)
        );
        pointer.HimetricLocationRaw = pointer.HimetricLocation;
        pointer.HistoryCount = 1;

        PointerTypeInfo input = new PointerTypeInfo();
        input.Type = PT_PEN;
        input.PenInfo.PointerInfo = pointer;
        input.PenInfo.PenMask = PEN_MASK_PRESSURE;
        input.PenInfo.Pressure = (uint)Math.Round(Math.Max(0, Math.Min(1, pressure)) * 1024);
        input.PenInfo.PenFlags = 0;

        if (!InjectSyntheticPointerInput(PenDevice, ref input, 1))
            throw new InvalidOperationException("Windows could not inject pen input. Error " + Marshal.GetLastWin32Error() + ".");
    }

    private static void InjectPenAtCursor(string type, double pressure)
    {
        Point cursor;
        if (!GetCursorPos(out cursor))
            throw new InvalidOperationException("Windows could not read the current cursor position. Error " + Marshal.GetLastWin32Error() + ".");

        int left = GetSystemMetrics(76);
        int top = GetSystemMetrics(77);
        int width = Math.Max(1, GetSystemMetrics(78));
        int height = Math.Max(1, GetSystemMetrics(79));
        double x = (cursor.X - left) / (double)Math.Max(1, width - 1);
        double y = (cursor.Y - top) / (double)Math.Max(1, height - 1);
        InjectPen(type, Math.Max(0, Math.Min(1, x)), Math.Max(0, Math.Min(1, y)), pressure);
    }

    private static void MoveMouseAbsolute(double x, double y)
    {
        uint absoluteX = (uint)Math.Round(Math.Max(0, Math.Min(1, x)) * 65535);
        uint absoluteY = (uint)Math.Round(Math.Max(0, Math.Min(1, y)) * 65535);
        mouse_event(MOUSEEVENTF_MOVE | MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_VIRTUALDESK, absoluteX, absoluteY, 0, UIntPtr.Zero);
    }

    private static void MoveMouseRelative(double deltaX, double deltaY)
    {
        int width = Math.Max(1, GetSystemMetrics(78));
        int height = Math.Max(1, GetSystemMetrics(79));
        relativeRemainderX += deltaX * width;
        relativeRemainderY += deltaY * height;
        int moveX = (int)Math.Truncate(relativeRemainderX);
        int moveY = (int)Math.Truncate(relativeRemainderY);
        relativeRemainderX -= moveX;
        relativeRemainderY -= moveY;
        if (moveX != 0 || moveY != 0)
        {
            mouse_event(
                MOUSEEVENTF_MOVE,
                unchecked((uint)moveX),
                unchecked((uint)moveY),
                0,
                UIntPtr.Zero
            );
        }
    }

    private static void Scroll(double deltaY)
    {
        scrollRemainder += deltaY * 960;
        int wheelDelta = (int)Math.Truncate(scrollRemainder);
        scrollRemainder -= wheelDelta;
        if (wheelDelta != 0)
        {
            mouse_event(MOUSEEVENTF_WHEEL, 0, 0, unchecked((uint)wheelDelta), UIntPtr.Zero);
        }
    }

    private static void Click(string button)
    {
        if (button == "right")
        {
            mouse_event(MOUSEEVENTF_RIGHTDOWN, 0, 0, 0, UIntPtr.Zero);
            mouse_event(MOUSEEVENTF_RIGHTUP, 0, 0, 0, UIntPtr.Zero);
        }
        else
        {
            mouse_event(MOUSEEVENTF_LEFTDOWN, 0, 0, 0, UIntPtr.Zero);
            mouse_event(MOUSEEVENTF_LEFTUP, 0, 0, 0, UIntPtr.Zero);
        }
    }

    private static void Release()
    {
        if (penIsDown)
        {
            InjectPen("pointerUp", lastPenX, lastPenY, 0);
        }
    }

    public static void Shutdown()
    {
        Release();
        DestroySyntheticPointerDevice(PenDevice);
        SetThreadDpiAwarenessContext(OriginalDpiContext);
    }
}
'@

$bridgeInitialized = $false
try {
    Add-Type -TypeDefinition $source
    [TabletInput]::Initialize()
    $bridgeInitialized = $true
} catch {
    [Console]::Error.WriteLine("Could not initialize Windows pen input: " + $_.Exception.Message)
    exit 1
}

try {
    while ($null -ne ($line = [Console]::In.ReadLine())) {
        try {
            $message = $line | ConvertFrom-Json
            $pointerType = if ($message.pointerType -eq 'pen') { 'pen' } else { 'mouse' }
            [TabletInput]::Handle(
                [string]$message.type,
                $pointerType,
                [string]$message.mappingMode,
                [string]$message.button,
                [double]$message.x,
                [double]$message.y,
                [double]$message.deltaX,
                [double]$message.deltaY,
                [double]$message.pressure
            )
        } catch {
            [Console]::Error.WriteLine("Windows input failed: " + $_.Exception.Message)
        }
    }
} finally {
    if ($bridgeInitialized) {
        [TabletInput]::Shutdown()
    }
}
