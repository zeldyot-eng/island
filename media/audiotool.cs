/*
 * audiotool.cs — крошечный нативный помощник для панели задач острова.
 *
 * Зачем отдельный exe: CoreAudio, яркость WMI, состояние питания и
 * перечисление окон требуют COM/P-Invoke. PowerShell каждый раз
 * стартует ~0,5 с, а exe отвечает за десятки миллисекунд.
 *
 * Компилируется csc.exe из .NET Framework при первом запуске приложения.
 * Команды:
 *   status [excludePid]    → volume=..;muted=..;foreground=..
 *   setvolume <0-100>
 *   setmute <0|1>
 *   setbrightness <0-100>
 *   windows <excludePid>   → строки: hwnd US pid US name US exe US title
 *   activate <previous> <hwnd…> → кнопка панели задач: свернуть активное / поднять остальное
 *   tray                   → скрытые значки: hwnd US pid US uid US callback US name US exe US title
 *   trayclick <hwnd> <uid> <callback> → левый клик по значку трея
 *   trayright <hwnd> <uid> <callback> [version] → правый клик (меню приложения)
 *   focus <hwnd>
 *   close <hwnd>           → WM_CLOSE
 *   icon <appid|path>      → PNG base64 (иконка приложения)
 *   thumbs <maxW> <hwnd…>  → hwnd US PNG base64 (миниатюра окна для превью)
 *   keys <имя>             → системный шорткат Windows (showdesktop, taskview,
 *                            desktopleft/right/new/close) — рабочие столы
 *   shell <taskbar> <icons> [stateFile] → 0 показать, 1 скрыть, 2 не трогать
 *   shellstate             → taskbar=..;icons=..
 */

using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.IO;
using System.Management;
using System.Net.NetworkInformation;
using System.Runtime.InteropServices;
using System.Text;
using Accessibility;
using Microsoft.Win32;

namespace IslandTool
{
    internal static class Program
    {
        private static int Main(string[] args)
        {
            try
            {
                Console.OutputEncoding = Encoding.UTF8;
                string command = args.Length > 0 ? args[0].ToLowerInvariant() : "status";

                switch (command)
                {
                    case "status":
                        Print("volume=" + Audio.VolumePercent());
                        Print("muted=" + (Audio.IsMuted() ? "1" : "0"));
                        Print("brightness=" + Brightness.Get());
                        Print("battery=" + Power.Battery());
                        Print("charging=" + (Power.Charging() ? "1" : "0"));
                        Print("network=" + Network.Kind());
                        Print("online=" + (Network.Online() ? "1" : "0"));
                        Print("foreground=" + Windows.Foreground(ParseInt(args, 1, -1)));
                        return 0;

                    case "setvolume":
                        Audio.SetVolumePercent(ParseInt(args, 1, 50));
                        return 0;

                    case "setmute":
                        Audio.SetMuted(ParseInt(args, 1, 0) != 0);
                        return 0;

                    case "setbrightness":
                        Brightness.Set(ParseInt(args, 1, 50));
                        return 0;

                    case "windows":
                        Windows.Print(ParseInt(args, 1, -1));
                        return 0;

                    case "activate":
                    {
                        long previous = 0;
                        if (args.Length > 1) long.TryParse(args[1], out previous);

                        var handles = new List<long>();
                        for (int i = 2; i < args.Length; i++)
                        {
                            long handle;
                            if (long.TryParse(args[i], out handle) && handle > 0) handles.Add(handle);
                        }
                        Windows.Activate(previous, handles);
                        return 0;
                    }

                    case "tray":
                        Tray.Print();
                        return 0;

                    case "trayclick":
                        Tray.Click(
                            long.Parse(args.Length > 1 ? args[1] : "0"),
                            uint.Parse(args.Length > 2 ? args[2] : "0"),
                            uint.Parse(args.Length > 3 ? args[3] : "0"));
                        return 0;

                    case "trayright":
                        Tray.RightClick(
                            long.Parse(args.Length > 1 ? args[1] : "0"),
                            uint.Parse(args.Length > 2 ? args[2] : "0"),
                            uint.Parse(args.Length > 3 ? args[3] : "0"),
                            ParseInt(args, 4, 0));
                        return 0;

                    case "focus":
                        Windows.Focus(long.Parse(args.Length > 1 ? args[1] : "0"));
                        return 0;

                    case "find":
                        Windows.Find(args.Length > 1 ? args[1] : "");
                        return 0;

                    case "close":
                        return Windows.Close(long.Parse(args.Length > 1 ? args[1] : "0")) ? 0 : 1;

                    case "icon":
                        string png = ShellIcon.Extract(args.Length > 1 ? args[1] : "");
                        if (string.IsNullOrEmpty(png)) return 1;
                        Console.WriteLine(png);
                        return 0;

                    case "thumbs":
                    {
                        int maxW = ParseInt(args, 1, 320);
                        for (int i = 2; i < args.Length; i++)
                        {
                            long handle;
                            if (!long.TryParse(args[i], out handle) || handle <= 0) continue;
                            string data = Windows.Capture(handle, maxW);
                            if (!string.IsNullOrEmpty(data))
                                Console.WriteLine(handle + "\u001f" + data);
                        }
                        return 0;
                    }

                    case "keys":
                        Keys.Send(args.Length > 1 ? args[1].ToLowerInvariant() : "");
                        return 0;

                    case "shell":
                        ShellUi.Apply(
                            ParseInt(args, 1, 2),
                            ParseInt(args, 2, 2),
                            args.Length > 3 ? args[3] : "");
                        return 0;

                    case "shellstate":
                        Print("taskbar=" + (ShellUi.TaskbarHidden() ? "1" : "0"));
                        Print("icons=" + (ShellUi.DesktopIconsHidden() ? "1" : "0"));
                        return 0;

                    case "taskbar-show":
                        ShellCtl.ShowAll();
                        return 0;

                    case "taskbar-autohide":
                        ShellCtl.SetAutoHide(
                            ParseInt(args, 1, 1) == 1,
                            args.Length > 2 ? args[2] : "",
                            args.Length > 3 && args[3] == "force");
                        return 0;

                    case "taskbar-config":
                        ShellCtl.Config();
                        return 0;

                    case "center":
                        ShellCtl.CenterOnce(
                            args.Length > 1 && args[1] == "left" ? "left" : "center");
                        return 0;

                    case "centerreset":
                        ShellCtl.CenterReset();
                        return 0;

                    case "centerloop":
                        int parentPid = 0;
                        if (args.Length > 2) { int.TryParse(args[2], out parentPid); }
                        ShellCtl.CenterLoop(
                            args.Length > 1 && args[1] == "left" ? "left" : "center",
                            parentPid);
                        return 0;

                    default:
                        return 2;
                }
            }
            catch (Exception error)
            {
                Console.Error.WriteLine(error.Message);
                return 1;
            }
        }

        private static int ParseInt(string[] args, int index, int fallback)
        {
            if (args.Length <= index) return fallback;
            int value;
            return int.TryParse(args[index], out value) ? value : fallback;
        }

        private static void Print(string line)
        {
            Console.WriteLine(line);
        }
    }

    /* ------------------------- CoreAudio ------------------------- */

    internal static class Audio
    {
        [ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
        private class MMDeviceEnumeratorComObject { }

        [ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDeviceEnumerator
        {
            int EnumAudioEndpoints(int dataFlow, int stateMask, out IntPtr devices);
            [PreserveSig] int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
        }

        [ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IMMDevice
        {
            [PreserveSig] int Activate(ref Guid iid, int clsCtx, IntPtr activationParams,
                [MarshalAs(UnmanagedType.IUnknown)] out object instance);
            int OpenPropertyStore(int access, out IntPtr properties);
            int GetId(out IntPtr id);
            int GetState(out int state);
        }

        [ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
        private interface IAudioEndpointVolume
        {
            int RegisterControlChangeNotify(IntPtr notify);
            int UnregisterControlChangeNotify(IntPtr notify);
            int GetChannelCount(out uint count);
            int SetMasterVolumeLevel(float level, Guid context);
            [PreserveSig] int SetMasterVolumeLevelScalar(float level, Guid context);
            int GetMasterVolumeLevel(out float level);
            [PreserveSig] int GetMasterVolumeLevelScalar(out float level);
            int SetChannelVolumeLevel(uint channel, float level, Guid context);
            int SetChannelVolumeLevelScalar(uint channel, float level, Guid context);
            int GetChannelVolumeLevel(uint channel, out float level);
            int GetChannelVolumeLevelScalar(uint channel, out float level);
            [PreserveSig] int SetMute(int mute, Guid context);
            [PreserveSig] int GetMute(out int mute);
        }

        private static IAudioEndpointVolume Endpoint()
        {
            var enumerator = (IMMDeviceEnumerator)new MMDeviceEnumeratorComObject();
            IMMDevice device;
            enumerator.GetDefaultAudioEndpoint(0, 0, out device);

            Guid iid = typeof(IAudioEndpointVolume).GUID;
            object instance;
            device.Activate(ref iid, 1, IntPtr.Zero, out instance);
            return (IAudioEndpointVolume)instance;
        }

        public static int VolumePercent()
        {
            try
            {
                IAudioEndpointVolume volume = Endpoint();
                float level;
                if (volume.GetMasterVolumeLevelScalar(out level) != 0) return -1;
                return (int)Math.Round(level * 100f);
            }
            catch { return -1; }
        }

        public static bool IsMuted()
        {
            try
            {
                IAudioEndpointVolume volume = Endpoint();
                int mute;
                return volume.GetMute(out mute) == 0 && mute != 0;
            }
            catch { return false; }
        }

        public static void SetVolumePercent(int percent)
        {
            if (percent < 0) percent = 0;
            if (percent > 100) percent = 100;
            IAudioEndpointVolume volume = Endpoint();
            volume.SetMasterVolumeLevelScalar(percent / 100f, Guid.Empty);
        }

        public static void SetMuted(bool muted)
        {
            IAudioEndpointVolume volume = Endpoint();
            volume.SetMute(muted ? 1 : 0, Guid.Empty);
        }
    }

    /* ------------------------- яркость -------------------------- */

    internal static class Brightness
    {
        public static int Get()
        {
            try
            {
                using (var searcher = new ManagementObjectSearcher(
                    "root\\WMI", "SELECT CurrentBrightness FROM WmiMonitorBrightness"))
                {
                    foreach (ManagementObject item in searcher.Get())
                    {
                        object value = item["CurrentBrightness"];
                        if (value != null) return Convert.ToInt32(value);
                    }
                }
            }
            catch { }
            return -1;
        }

        public static void Set(int percent)
        {
            if (percent < 0) percent = 0;
            if (percent > 100) percent = 100;
            using (var searcher = new ManagementObjectSearcher(
                "root\\WMI", "SELECT * FROM WmiMonitorBrightnessMethods"))
            {
                foreach (ManagementObject item in searcher.Get())
                {
                    item.InvokeMethod("WmiSetBrightness", new object[] { 1, percent });
                    break;
                }
            }
        }
    }

    /* ------------------------- питание --------------------------- */

    internal static class Power
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct SYSTEM_POWER_STATUS
        {
            public byte ACLineStatus;
            public byte BatteryFlag;
            public byte BatteryLifePercent;
            public byte Reserved1;
            public int BatteryLifeTime;
            public int BatteryFullLifeTime;
        }

        [DllImport("kernel32.dll")]
        private static extern bool GetSystemPowerStatus(out SYSTEM_POWER_STATUS status);

        public static int Battery()
        {
            try
            {
                SYSTEM_POWER_STATUS status;
                if (!GetSystemPowerStatus(out status)) return -1;
                if (status.BatteryLifePercent == 255) return -1;
                return status.BatteryLifePercent;
            }
            catch { return -1; }
        }

        public static bool Charging()
        {
            try
            {
                SYSTEM_POWER_STATUS status;
                if (!GetSystemPowerStatus(out status)) return false;
                return (status.BatteryFlag & 8) != 0 || status.ACLineStatus == 1;
            }
            catch { return false; }
        }
    }

    /* ------------------------- сеть ------------------------------- */

    internal static class Network
    {
        public static string Kind()
        {
            try
            {
                bool wired = false;
                foreach (NetworkInterface adapter in NetworkInterface.GetAllNetworkInterfaces())
                {
                    if (adapter.OperationalStatus != OperationalStatus.Up) continue;
                    if (adapter.NetworkInterfaceType == NetworkInterfaceType.Loopback) continue;
                    if (adapter.NetworkInterfaceType == NetworkInterfaceType.Tunnel) continue;

                    if (adapter.NetworkInterfaceType == NetworkInterfaceType.Wireless80211) return "wifi";
                    if (adapter.NetworkInterfaceType == NetworkInterfaceType.Ethernet ||
                        adapter.NetworkInterfaceType == NetworkInterfaceType.GigabitEthernet)
                    {
                        wired = true;
                    }
                }
                return wired ? "ethernet" : "none";
            }
            catch { return "none"; }
        }

        public static bool Online()
        {
            try { return NetworkInterface.GetIsNetworkAvailable(); }
            catch { return false; }
        }
    }

    /* ------------------------- иконки ----------------------------- */

    internal static class ShellIcon
    {
        private const uint SHGFI_ICON = 0x000000100;
        private const uint SHGFI_LARGEICON = 0x000000000;
        private const uint SHGFI_PIDL = 0x000000008;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct SHFILEINFO
        {
            public IntPtr hIcon;
            public int iIcon;
            public uint dwAttributes;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 260)]
            public string szDisplayName;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 80)]
            public string szTypeName;
        }

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern int SHParseDisplayName(string name, IntPtr pbc, out IntPtr pidl,
            uint sfio, out uint psfio);

        [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr SHGetFileInfo(IntPtr pidl, uint attributes,
            ref SHFILEINFO info, uint size, uint flags);

        [DllImport("user32.dll")]
        private static extern int DestroyIcon(IntPtr icon);

        /* Возвращает PNG в base64. Для UWP/Win32 AppID Shell сам находит
         * элемент в shell:AppsFolder, поэтому одинаково работают
         * Microsoft.WindowsCalculator_...!App и {GUID}\notepad.exe. */
        public static string Extract(string spec)
        {
            if (string.IsNullOrWhiteSpace(spec)) return null;

            string name = File.Exists(spec) ? spec : "shell:AppsFolder\\" + spec;
            IntPtr pidl = IntPtr.Zero;
            uint psfio;

            if (SHParseDisplayName(name, IntPtr.Zero, out pidl, 0, out psfio) != 0 ||
                pidl == IntPtr.Zero)
            {
                return null;
            }

            try
            {
                var info = new SHFILEINFO();
                IntPtr result = SHGetFileInfo(pidl, 0, ref info,
                    (uint)Marshal.SizeOf(typeof(SHFILEINFO)),
                    SHGFI_ICON | SHGFI_LARGEICON | SHGFI_PIDL);

                if (result == IntPtr.Zero || info.hIcon == IntPtr.Zero) return null;

                try
                {
                    Icon icon = Icon.FromHandle(info.hIcon);
                    using (Bitmap bitmap = icon.ToBitmap())
                    using (MemoryStream stream = new MemoryStream())
                    {
                        bitmap.Save(stream, ImageFormat.Png);
                        return Convert.ToBase64String(stream.ToArray());
                    }
                }
                finally
                {
                    DestroyIcon(info.hIcon);
                }
            }
            finally
            {
                Marshal.FreeCoTaskMem(pidl);
            }
        }
    }

    /* ------------------------- оболочка ---------------------------- */

    /* Прячем панель задач и иконки рабочего стола, не перезапуская
     * Explorer. 0 — показать, 1 — скрыть, 2 — не трогать: так настройки
     * острова не возвращают то, что пользователь скрыл вручную. */
    internal static class ShellUi
    {
        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr param);

        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr param);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string className, string windowName);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after,
            string className, string windowName);
        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int command);
        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr hWnd, StringBuilder text, int max);

        private const int SW_HIDE = 0;
        private const int SW_SHOW = 5;

        private static string ClassNameOf(IntPtr hWnd)
        {
            var text = new StringBuilder(256);
            GetClassName(hWnd, text, text.Capacity);
            return text.ToString();
        }

        private static IntPtr[] Taskbars()
        {
            var list = new List<IntPtr>();

            EnumWindows((hWnd, param) =>
            {
                string name = ClassNameOf(hWnd);
                if (name == "Shell_TrayWnd" || name == "Shell_SecondaryTrayWnd")
                    list.Add(hWnd);
                return true;
            }, IntPtr.Zero);

            return list.ToArray();
        }

        /* На Windows 11 список иконок живёт то в Progman, то в WorkerW. */
        private static IntPtr DesktopList()
        {
            IntPtr view = IntPtr.Zero;
            IntPtr progman = FindWindow("Progman", null);
            if (progman != IntPtr.Zero)
                view = FindWindowEx(progman, IntPtr.Zero, "SHELLDLL_DefView", null);

            if (view == IntPtr.Zero)
            {
                IntPtr found = IntPtr.Zero;

                EnumWindows((hWnd, param) =>
                {
                    IntPtr candidate = FindWindowEx(hWnd, IntPtr.Zero, "SHELLDLL_DefView", null);
                    if (candidate != IntPtr.Zero)
                    {
                        found = candidate;
                        return false;
                    }
                    return true;
                }, IntPtr.Zero);

                view = found;
            }

            if (view == IntPtr.Zero) return IntPtr.Zero;
            return FindWindowEx(view, IntPtr.Zero, "SysListView32", null);
        }

        public static void Apply(int taskbar, int icons, string stateFile)
        {
            if (taskbar != 2)
            {
                IntPtr[] bars = Taskbars();

                if (taskbar == 1)
                {
                    // Сначала переводим панель в автоскрытие: Windows сама
                    // расширяет рабочую область на эти 40 px.
                    if (!string.IsNullOrEmpty(stateFile)) TaskbarState.Hide(stateFile);

                    foreach (IntPtr bar in bars)
                        ShowWindow(bar, SW_HIDE);
                }
                else
                {
                    foreach (IntPtr bar in bars)
                        ShowWindow(bar, SW_SHOW);

                    // Возвращаем прежний режим панели — рабочая область
                    // снова освобождает место под неё.
                    if (!string.IsNullOrEmpty(stateFile)) TaskbarState.Restore(stateFile);
                }
            }

            if (icons != 2)
            {
                IntPtr list = DesktopList();
                if (list != IntPtr.Zero)
                    ShowWindow(list, icons == 1 ? SW_HIDE : SW_SHOW);
            }
        }

        public static bool TaskbarHidden()
        {
            bool found = false;

            foreach (IntPtr bar in Taskbars())
            {
                found = true;
                if (IsWindowVisible(bar)) return false;
            }

            return found;
        }

        public static bool DesktopIconsHidden()
        {
            IntPtr list = DesktopList();
            if (list == IntPtr.Zero) return false;
            return !IsWindowVisible(list);
        }
    }

    /* ------------------------- режим панели задач ------------------ */

    /* Простое ShowWindow не меняет рабочую область: maximized-окна
     * по-прежнему упираются в полосу панели снизу. ABM_SETSTATE с
     * ABS_AUTOHIDE заставляет Windows освободить эту полосу, а
     * ShowWindow(SW_HIDE) не даёт панели выезжать при наведении.
     *
     * Исходный режим панели сохраняем в файл: при выключении тумблера
     * возвращаем его и рабочая область снова сужается. */
    internal static class TaskbarState
    {
        [StructLayout(LayoutKind.Sequential)]
        private struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [StructLayout(LayoutKind.Sequential)]
        private struct APPBARDATA
        {
            public uint cbSize;
            public IntPtr hWnd;
            public uint uCallbackMessage;
            public uint uEdge;
            public RECT rc;
            public int lParam;
        }

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string className, string windowName);
        [DllImport("shell32.dll")]
        private static extern UIntPtr SHAppBarMessage(uint message, ref APPBARDATA data);

        private const uint ABM_GETSTATE = 0x00000004;
        private const uint ABM_SETSTATE = 0x0000000A;
        private const int ABS_AUTOHIDE = 0x00000001;
        private const int ABS_ALWAYSONTOP = 0x00000002;

        private static APPBARDATA Bar(IntPtr hWnd)
        {
            var data = new APPBARDATA();
            data.cbSize = (uint)Marshal.SizeOf(typeof(APPBARDATA));
            data.hWnd = hWnd;
            return data;
        }

        private static int ReadState(IntPtr hWnd)
        {
            var data = Bar(hWnd);
            return (int)SHAppBarMessage(ABM_GETSTATE, ref data).ToUInt64();
        }

        private static void WriteState(IntPtr hWnd, int state)
        {
            var data = Bar(hWnd);
            data.lParam = state;
            SHAppBarMessage(ABM_SETSTATE, ref data);
        }

        public static void Hide(string file)
        {
            try
            {
                IntPtr bar = FindWindow("Shell_TrayWnd", null);
                if (bar == IntPtr.Zero) return;

                int current = ReadState(bar);

                // Исходный режим панели запоминаем один раз за сессию.
                if (!File.Exists(file))
                {
                    File.WriteAllText(file, current.ToString());
                }

                // Если автоскрытие уже включено — ничего не трогаем,
                // иначе панель мигала бы при каждом тике watchdog.
                if ((current & ABS_AUTOHIDE) != 0) return;

                WriteState(bar, current | ABS_AUTOHIDE | ABS_ALWAYSONTOP);

                // Explorer обновляет рабочую область асинхронно.
                System.Threading.Thread.Sleep(500);
            }
            catch
            {
                // Не критично: панель всё равно скроется через ShowWindow.
            }
        }

        public static void Restore(string file)
        {
            try
            {
                if (!File.Exists(file)) return;

                int state;
                if (!int.TryParse(File.ReadAllText(file).Trim(), out state)) return;

                IntPtr bar = FindWindow("Shell_TrayWnd", null);
                if (bar != IntPtr.Zero)
                {
                    WriteState(bar, state);
                    System.Threading.Thread.Sleep(120);
                }

                File.Delete(file);
            }
            catch
            {
                // Файл мог остаться от прошлого запуска — не мешаем выходу.
            }
        }
    }

    /* ------------- нативная панель: показ, автоскрытие, центр ------------- */

    /* Управляет настоящей панелью Windows: показывает её, включает штатное
     * автоскрытие (Windows сама плавно убирает/выезжает полосу при наведении
     * снизу), прячет лишние кнопки (поиск, Task View, новости) и центрирует
     * значки запущенных программ по ширине экрана (аналог TaskbarX).
     *
     * Центрирование: панель рисует кнопки внутри MSTaskListWClass, поэтому
     * ширину группы иконок читаем через MSAA (accessibility-дерево), а затем
     * сдвигаем это окно по X так, чтобы группа встала по центру монитора. */
    internal static class ShellCtl
    {
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string cls, string name);
        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumProc cb, IntPtr p);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetClassName(IntPtr h, StringBuilder s, int m);
        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr h);
        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr h, int cmd);
        [DllImport("user32.dll")]
        private static extern IntPtr GetParent(IntPtr h);
        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr h, out RECT r);
        [DllImport("user32.dll")]
        private static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
        [DllImport("user32.dll")]
        private static extern bool ClientToScreen(IntPtr h, ref POINT p);
        [DllImport("user32.dll")]
        private static extern bool EnumChildWindows(IntPtr parent, EnumProc cb, IntPtr p);
        [DllImport("shell32.dll")]
        private static extern UIntPtr SHAppBarMessage(uint msg, ref APPBARDATA data);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr SendMessageTimeout(IntPtr h, uint msg, IntPtr w, string l, uint flags, uint timeout, out IntPtr result);
        [DllImport("oleacc.dll")]
        private static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint id, ref Guid iid,
            [MarshalAs(UnmanagedType.Interface)] out object obj);

        private delegate bool EnumProc(IntPtr h, IntPtr p);

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT { public int Left, Top, Right, Bottom; }
        [StructLayout(LayoutKind.Sequential)]
        private struct POINT { public int X, Y; }
        [StructLayout(LayoutKind.Sequential)]
        private struct APPBARDATA
        {
            public uint cbSize; public IntPtr hWnd; public uint uCallbackMessage; public uint uEdge;
            public RECT rc; public int lParam;
        }

        private const int SW_SHOW = 5;
        private const uint ABM_GETSTATE = 4;
        private const uint ABM_SETSTATE = 10;
        private const int ABS_AUTOHIDE = 1;
        private const int ABS_ALWAYSONTOP = 2;
        private const uint SWP_NOSIZE = 0x0001;
        private const uint SWP_NOZORDER = 0x0004;
        private const uint SWP_NOACTIVATE = 0x0010;
        private const uint SWP_ASYNCWINDOWPOS = 0x4000;
        private static readonly Guid IID_IAccessible = new Guid("618736E0-3C3D-11CF-810C-00AA00389B71");

        private static string Cls(IntPtr h)
        {
            var sb = new StringBuilder(256);
            GetClassName(h, sb, 256);
            return sb.ToString();
        }

        private static List<IntPtr> Taskbars()
        {
            var list = new List<IntPtr>();
            EnumWindows((h, p) =>
            {
                string n = Cls(h);
                if (n == "Shell_TrayWnd" || n == "Shell_SecondaryTrayWnd") list.Add(h);
                return true;
            }, IntPtr.Zero);
            return list;
        }

        private static IntPtr FindDesc(IntPtr root, string cls)
        {
            IntPtr found = IntPtr.Zero;
            EnumChildWindows(root, (h, p) =>
            {
                if (found == IntPtr.Zero && Cls(h) == cls) { found = h; return false; }
                return true;
            }, IntPtr.Zero);
            return found;
        }

        public static void ShowAll()
        {
            foreach (IntPtr bar in Taskbars()) ShowWindow(bar, SW_SHOW);
        }

        private static APPBARDATA Bar(IntPtr h)
        {
            var d = new APPBARDATA();
            d.cbSize = (uint)Marshal.SizeOf(typeof(APPBARDATA));
            d.hWnd = h;
            return d;
        }

        public static void SetAutoHide(bool on, string file, bool force = false)
        {
            try
            {
                IntPtr bar = FindWindow("Shell_TrayWnd", null);
                if (bar == IntPtr.Zero) return;

                var data = Bar(bar);
                int current = (int)SHAppBarMessage(ABM_GETSTATE, ref data).ToUInt64();

                if (on)
                {
                    if (!string.IsNullOrEmpty(file) && !File.Exists(file))
                        File.WriteAllText(file, current.ToString());

                    bool already = (current & ABS_AUTOHIDE) != 0;

                    // Уже включено и не просили переподтвердить — не трогаем,
                    // иначе watchdog каждые 15 с мигал бы панелью.
                    if (already && !force) return;

                    // Windows иногда «считает» автоскрытие включённым, но
                    // панель продолжает висеть. Надёжно включает только
                    // явный переход выкл→вкл. Промежуточное состояние —
                    // ABS_ALWAYSONTOP (панель показана, без автоскрытия):
                    // именно переход 0x2→0x3 стабильно «прилипает» (переход
                    // через 0x0 иногда не срабатывает из-за маски GETSTATE).
                    var w0 = Bar(bar);
                    w0.lParam = ABS_ALWAYSONTOP;
                    SHAppBarMessage(ABM_SETSTATE, ref w0);
                    System.Threading.Thread.Sleep(250);

                    var w1 = Bar(bar);
                    w1.lParam = ABS_ALWAYSONTOP | ABS_AUTOHIDE;
                    SHAppBarMessage(ABM_SETSTATE, ref w1);
                    System.Threading.Thread.Sleep(250);
                }
                else
                {
                    if (string.IsNullOrEmpty(file) || !File.Exists(file)) return;
                    int orig;
                    if (!int.TryParse(File.ReadAllText(file).Trim(), out orig)) { File.Delete(file); return; }
                    var w = Bar(bar);
                    w.lParam = orig;
                    SHAppBarMessage(ABM_SETSTATE, ref w);
                    File.Delete(file);
                    System.Threading.Thread.Sleep(150);
                }
            }
            catch { }
        }

        public static void Config()
        {
            // Скрыть строку поиска, кнопку Task View и «Новости и интересы».
            SetDword(@"Software\Microsoft\Windows\CurrentVersion\Search", "SearchboxTaskbarMode", 0);
            SetDword(@"Software\Microsoft\Windows\CurrentVersion\Explorer\Advanced", "ShowTaskViewButton", 0);
            SetDword(@"Software\Microsoft\Windows\CurrentVersion\Feeds", "ShellFeedsTaskbarViewMode", 2);
            BroadcastTraySettings();
        }

        private static void SetDword(string path, string name, int value)
        {
            try
            {
                using (var key = Registry.CurrentUser.CreateSubKey(path))
                {
                    if (key == null) return;
                    object cur = key.GetValue(name);
                    if (cur is int && (int)cur == value) return;
                    key.SetValue(name, value, RegistryValueKind.DWord);
                }
            }
            catch { }
        }

        private static void BroadcastTraySettings()
        {
            try
            {
                IntPtr res;
                SendMessageTimeout((IntPtr)0xFFFF, 0x001A, IntPtr.Zero, "TraySettings", 0x0002, 1000, out res);
            }
            catch { }
        }

        private static IAccessible Acc(IntPtr hwnd)
        {
            try
            {
                object o;
                Guid iid = IID_IAccessible;
                int hr = AccessibleObjectFromWindow(hwnd, 0xFFFFFFFC, ref iid, out o);
                if (hr != 0) return null;
                return o as IAccessible;
            }
            catch { return null; }
        }

        public static void CenterOnce(string mode)
        {
            IntPtr tray = FindWindow("Shell_TrayWnd", null);
            if (tray == IntPtr.Zero || !IsWindowVisible(tray)) return;
            IntPtr tasklist = FindDesc(tray, "MSTaskListWClass");
            if (tasklist == IntPtr.Zero) return;

            /* «Слева»: возвращаем список кнопок к левому краю, без центрирования. */
            if (mode == "left") { ResetTasklist(tasklist); return; }

            var acc = Acc(tasklist);
            int minL = int.MaxValue, maxR = int.MinValue, buttons = 0;
            if (acc != null)
            {
                int n = 0;
                try { n = acc.accChildCount; } catch { }
                for (int i = 1; i <= n; i++)
                {
                    int x, y, w, h;
                    try { acc.accLocation(out x, out y, out w, out h, i); } catch { continue; }
                    if (w <= 0 || h <= 0) continue;
                    buttons++;
                    if (x < minL) minL = x;
                    if (x + w > maxR) maxR = x + w;
                }
            }

            if (buttons == 0 || minL == int.MaxValue) { ResetTasklist(tasklist); return; }

            RECT tb;
            if (!GetWindowRect(tray, out tb)) return;
            int center = (tb.Left + tb.Right) / 2;
            int iconsWidth = maxR - minL;
            int targetLeft = center - iconsWidth / 2;
            int delta = targetLeft - minL;
            if (delta > -1 && delta < 1) return;

            RECT tl;
            if (!GetWindowRect(tasklist, out tl)) return;
            IntPtr parent = GetParent(tasklist);
            POINT pt; pt.X = 0; pt.Y = 0;
            ClientToScreen(parent, ref pt);
            int newX = (tl.Left + delta) - pt.X;
            int curY = tl.Top - pt.Y;
            SetWindowPos(tasklist, IntPtr.Zero, newX, curY, 0, 0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
        }

        private static void ResetTasklist(IntPtr tasklist)
        {
            RECT tl;
            if (!GetWindowRect(tasklist, out tl)) return;
            IntPtr parent = GetParent(tasklist);
            POINT pt; pt.X = 0; pt.Y = 0;
            ClientToScreen(parent, ref pt);
            int curY = tl.Top - pt.Y;
            /* Уже прижат к левому краю — не дёргаем окно каждый тик. */
            if (tl.Left - pt.X == 0) return;
            SetWindowPos(tasklist, IntPtr.Zero, 0, curY, 0, 0,
                SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_ASYNCWINDOWPOS);
        }

        public static void CenterReset()
        {
            IntPtr tray = FindWindow("Shell_TrayWnd", null);
            if (tray == IntPtr.Zero) return;
            IntPtr tasklist = FindDesc(tray, "MSTaskListWClass");
            if (tasklist != IntPtr.Zero) ResetTasklist(tasklist);
        }

        public static void CenterLoop(string mode, int parentPid)
        {
            while (true)
            {
                try { CenterOnce(mode); } catch { }
                System.Threading.Thread.Sleep(200);

                /* Если процесс-родитель (Island) завершился или был обновлён,
                 * выходим сами — иначе помощник останется висеть в фоне и будет
                 * дёргать значки вместе с новым экземпляром. */
                if (parentPid > 0 && !IsProcessAlive(parentPid)) return;
            }
        }

        private static bool IsProcessAlive(int pid)
        {
            try
            {
                using (var p = System.Diagnostics.Process.GetProcessById(pid))
                    return !p.HasExited;
            }
            catch { return false; }
        }
    }

    /* ------------------------- окна ------------------------------- */

    internal static class Windows
    {
        private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr param);

        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")]
        private static extern bool EnumWindows(EnumWindowsProc callback, IntPtr param);
        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr hWnd);
        [DllImport("user32.dll")]
        private static extern bool IsIconic(IntPtr hWnd);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowTextLength(IntPtr hWnd);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr hWnd, StringBuilder text, int max);
        [DllImport("user32.dll")]
        private static extern int GetWindowThreadProcessId(IntPtr hWnd, out int pid);
        [DllImport("user32.dll")]
        private static extern int GetWindowLong(IntPtr hWnd, int index);
        [DllImport("user32.dll")]
        private static extern IntPtr GetWindow(IntPtr hWnd, uint command);
        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr hWnd, int command);
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hWnd);
        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hWnd, uint message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")]
        private static extern bool BringWindowToTop(IntPtr hWnd);
        [DllImport("user32.dll")]
        private static extern void keybd_event(byte virtualKey, byte scan, uint flags, UIntPtr extra);
        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();
        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint attach, uint attachTo, bool attachFlag);
        [DllImport("dwmapi.dll")]
        private static extern int DwmGetWindowAttribute(IntPtr hWnd, int attribute, out int value, int size);
        [DllImport("user32.dll")]
        private static extern bool PrintWindow(IntPtr hWnd, IntPtr hdc, uint flags);
        [DllImport("user32.dll")]
        private static extern bool GetWindowRect(IntPtr hWnd, out RECT rect);
        [DllImport("user32.dll")]
        private static extern IntPtr MonitorFromWindow(IntPtr hWnd, uint flags);
        [DllImport("user32.dll")]
        private static extern bool GetMonitorInfo(IntPtr monitor, ref MONITORINFO info);
        [DllImport("shell32.dll")]
        private static extern int SHQueryUserNotificationState(out int state);

        [StructLayout(LayoutKind.Sequential)]
        private struct RECT { public int Left; public int Top; public int Right; public int Bottom; }

        [StructLayout(LayoutKind.Sequential)]
        private struct MONITORINFO
        {
            public int cbSize;
            public RECT rcMonitor;
            public RECT rcWork;
            public uint dwFlags;
        }

        private const int GWL_EXSTYLE = -20;
        private const uint GW_OWNER = 4;
        private const int WS_EX_TOOLWINDOW = 0x00000080;
        private const int WS_EX_NOACTIVATE = 0x08000000;
        private const int DWMWA_CLOAKED = 14;

        private static readonly string[] SkipNames =
        {
            "textinputhost", "searchhost", "startmenuexperiencehost", "shellhost",
            "sihost", "runtimebroker", "dllhost", "conhost", "winws"
        };

        private static int excludePid = -1;

        public static long Foreground(int excludePid)
        {
            IntPtr handle = GetForegroundWindow();
            if (handle == IntPtr.Zero) return -1;

            // Наши окна (остров и панель) тоже могут получить фокус кликом.
            // Для панели задач это значит «приложение было активно до клика»,
            // поэтому такие окна не считаем настоящим foreground.
            if (excludePid > 0)
            {
                int pid;
                GetWindowThreadProcessId(handle, out pid);
                if (pid == excludePid) return -1;
            }

            return handle.ToInt64();
        }

        public static void Print(int exclude)
        {
            excludePid = exclude;
            EnumWindows(Visit, IntPtr.Zero);
        }

        private static bool Visit(IntPtr hWnd, IntPtr param)
        {
            try
            {
                if (!IsWindowVisible(hWnd)) return true;
                if (GetWindow(hWnd, GW_OWNER) != IntPtr.Zero) return true;

                int style = GetWindowLong(hWnd, GWL_EXSTYLE);
                if ((style & WS_EX_TOOLWINDOW) != 0) return true;
                if ((style & WS_EX_NOACTIVATE) != 0) return true;

                int cloaked;
                if (DwmGetWindowAttribute(hWnd, DWMWA_CLOAKED, out cloaked, 4) == 0 && cloaked != 0) return true;

                int length = GetWindowTextLength(hWnd);
                if (length <= 0) return true;

                var text = new StringBuilder(length + 1);
                GetWindowText(hWnd, text, text.Capacity);
                string title = text.ToString().Trim();
                if (title.Length == 0) return true;

                int pid;
                GetWindowThreadProcessId(hWnd, out pid);
                if (pid <= 0 || pid == excludePid) return true;

                string name = "";
                string exe = "";
                try
                {
                    Process process = Process.GetProcessById(pid);
                    name = process.ProcessName;
                    try { exe = process.MainModule.FileName; }
                    catch { exe = ""; }
                }
                catch { return true; }

                // Служебные окна Windows без процесса/заголовка не нужны.
                if (string.IsNullOrEmpty(name)) return true;

                // У повышенных процессов MainModule иногда недоступен;
                // для системных утилит путь можно восстановить по имени.
                if (string.IsNullOrEmpty(exe)) {
                    try
                    {
                        string candidate = Path.Combine(Environment.SystemDirectory, name + ".exe");
                        if (File.Exists(candidate)) exe = candidate;
                    }
                    catch { }
                }
                if (Array.IndexOf(SkipNames, name.ToLowerInvariant()) >= 0) return true;

                title = title.Replace('\r', ' ').Replace('\n', ' ').Replace('\u001f', ' ');
                exe = exe.Replace('\u001f', ' ');
                name = name.Replace('\u001f', ' ');

                Console.WriteLine(
                    hWnd.ToInt64() + "\u001f" + pid + "\u001f" + name + "\u001f" + exe + "\u001f" + title);
            }
            catch { }
            return true;
        }

        /* Поиск уже запущенного приложения по exe. Нужен кнопке панели:
         * если программа работает (даже свернулась в фон), второй экземпляр
         * не запускаем — иначе Steam пишет «игра уже запущена». */
        public static void Find(string pattern)
        {
            if (string.IsNullOrEmpty(pattern)) return;

            string needle = pattern.ToLowerInvariant();
            string baseName = "";
            try { baseName = Path.GetFileNameWithoutExtension(pattern).ToLowerInvariant(); } catch { }
            if (string.IsNullOrEmpty(baseName)) return;

            Process[] processes;
            try { processes = Process.GetProcesses(); }
            catch { return; }

            foreach (Process process in processes)
            {
                try
                {
                    string exe = "";
                    try { exe = process.MainModule.FileName; }
                    catch { exe = ""; }

                    string name = "";
                    try { name = process.ProcessName; }
                    catch { name = ""; }

                    bool matches =
                        (!string.IsNullOrEmpty(exe) && exe.ToLowerInvariant() == needle) ||
                        (!string.IsNullOrEmpty(name) && name.ToLowerInvariant() == baseName);
                    if (!matches) continue;

                    long hwnd = 0;
                    try { hwnd = process.MainWindowHandle.ToInt64(); }
                    catch { hwnd = 0; }

                    Console.WriteLine(
                        process.Id + "\u001f" + name + "\u001f" + hwnd + "\u001f" + exe);
                }
                catch { }
            }
        }

        /* Игра/видео на весь экран. QUNS ловит настоящий D3D-fullscreen,
         * геометрия — borderless-окно, не помеченное как maximized. */
        private static bool IsFullscreenWindow(IntPtr handle)
        {
            if (handle == IntPtr.Zero) return false;
            if (!IsWindowVisible(handle) || IsIconic(handle)) return false;

            int quns;
            try
            {
                if (SHQueryUserNotificationState(out quns) == 0 && (quns == 2 || quns == 3))
                    return true;
            }
            catch { }

            if ((GetWindowLong(handle, -16) & 0x01000000) != 0) return false;

            RECT rect;
            if (!GetWindowRect(handle, out rect)) return false;

            IntPtr monitor = MonitorFromWindow(handle, 2);
            if (monitor == IntPtr.Zero) return false;

            MONITORINFO info = new MONITORINFO();
            info.cbSize = Marshal.SizeOf(info);
            if (!GetMonitorInfo(monitor, ref info)) return false;

            return rect.Left <= info.rcMonitor.Left + 2 &&
                   rect.Top <= info.rcMonitor.Top + 2 &&
                   rect.Right >= info.rcMonitor.Right - 2 &&
                   rect.Bottom >= info.rcMonitor.Bottom - 2;
        }

        public static void Focus(long hwnd)
        {
            if (hwnd <= 0) return;
            IntPtr handle = new IntPtr(hwnd);
            // Спрятанное окно (не iconic, но невидимое) тоже возвращаем
            // через SW_RESTORE — SW_SHOW его не поднимает.
            if (IsIconic(handle) || !IsWindowVisible(handle)) ShowWindow(handle, 9); // SW_RESTORE
            else ShowWindow(handle, 5);                                              // SW_SHOW

            /* Windows не даёт чужому процессу просто так забрать foreground.
             * Подключаемся к очереди ввода переднего окна — тот же приём,
             * что и для контекстного меню трея. */
            int fgPid = 0;
            int targetPid = 0;
            uint fgThread = (uint)GetWindowThreadProcessId(GetForegroundWindow(), out fgPid);
            uint targetThread = (uint)GetWindowThreadProcessId(handle, out targetPid);
            uint current = GetCurrentThreadId();

            bool attachedFg = false;
            bool attachedTarget = false;

            if (fgThread != 0 && fgThread != current)
                attachedFg = AttachThreadInput(current, fgThread, true);
            if (targetThread != 0 && targetThread != current && targetThread != fgThread)
                attachedTarget = AttachThreadInput(current, targetThread, true);

            try
            {
                BringWindowToTop(handle);
                SetForegroundWindow(handle);
            }
            finally
            {
                if (attachedTarget) AttachThreadInput(current, targetThread, false);
                if (attachedFg) AttachThreadInput(current, fgThread, false);
            }
        }

        /* Кнопка на панели задач Windows: если приложение уже активно —
         * сворачиваем его окна, иначе восстанавливаем и поднимаем поверх.
         * Так повторный клик никогда не «закрывает» программу.
         *
         * previous — окно, которое было foreground до клика по нашей панели.
         * Клик передаёт фокус окну панели, поэтому без previous мы бы
         * считали приложение неактивным и не сворачивали его. */
        public static void Activate(long previous, List<long> handles)
        {
            if (handles == null || handles.Count == 0) return;

            IntPtr foreground = GetForegroundWindow();
            bool active = false;

            foreach (long value in handles)
            {
                IntPtr handle = new IntPtr(value);
                if (handle == foreground && IsWindowVisible(handle) && !IsIconic(handle))
                {
                    active = true;
                    break;
                }
            }

            // Фокус ушёл к нашей панели — смотрим на previous.
            if (!active && previous > 0)
            {
                foreach (long value in handles)
                {
                    IntPtr handle = new IntPtr(value);
                    if (value == previous && IsWindowVisible(handle) && !IsIconic(handle))
                    {
                        active = true;
                        break;
                    }
                }
            }

            if (active)
            {
                /* Полноэкранную игру/видео из панели не сворачиваем:
                 * SW_MINIMIZE у D3D-приложения часто оставляет процесс
                 * висеть в фоне (Steam считает игру запущенной). Вместо
                 * этого просто поднимаем окно на передний план. */
                bool fullscreen = false;
                foreach (long value in handles)
                {
                    if (IsFullscreenWindow(new IntPtr(value))) { fullscreen = true; break; }
                }

                if (fullscreen)
                {
                    long targetFullscreen = handles[0];
                    foreach (long value in handles)
                    {
                        IntPtr handle = new IntPtr(value);
                        if (IsWindowVisible(handle) && !IsIconic(handle)) { targetFullscreen = value; break; }
                    }
                    Focus(targetFullscreen);
                    return;
                }

                bool minimized = false;
                foreach (long value in handles)
                {
                    IntPtr handle = new IntPtr(value);
                    if (!IsWindowVisible(handle) || IsIconic(handle)) continue;

                    ShowWindow(handle, 6); // SW_MINIMIZE
                    minimized = true;
                }

                if (minimized)
                {
                    // Часть окон (например, «Блокнот») на SW_MINIMIZE не
                    // сворачивается, а прячется. Даём анимации завершиться и
                    // возвращаем такие окна на место: иначе кнопка пропадает
                    // с панели и кажется, что программа закрылась.
                    System.Threading.Thread.Sleep(150);

                    foreach (long value in handles)
                    {
                        IntPtr handle = new IntPtr(value);
                        if (!IsIconic(handle) && !IsWindowVisible(handle))
                            ShowWindow(handle, 9); // SW_RESTORE
                    }
                }
                return;
            }

            // Поднимаем первое видимое окно приложения; если все свёрнуты —
            // восстанавливаем главное.
            long target = 0;
            foreach (long value in handles)
            {
                IntPtr handle = new IntPtr(value);
                if (IsWindowVisible(handle) && !IsIconic(handle))
                {
                    target = value;
                    break;
                }
            }
            if (target == 0) target = handles[0];

            Focus(target);
        }

        /* WM_CLOSE — вежливое закрытие: приложение успевает сохранить данные
         * и может показать свой диалог подтверждения. */
        public static bool Close(long hwnd)
        {
            if (hwnd <= 0) return false;
            return PostMessage(new IntPtr(hwnd), 0x0010, IntPtr.Zero, IntPtr.Zero);
        }

        /* Миниатюра окна: PrintWindow рисует содержимое даже перекрытого
         * окна. PW_RENDERFULLCONTENT (2) нужен для UWP/DirectComposition —
         * без него часть окон отдаёт пустой кадр. Картинку уменьшаем до
         * maxW (ширина карточки превью), чтобы не таскать мегабайты base64. */
        public static string Capture(long hwnd, int maxW)
        {
            try
            {
                IntPtr handle = new IntPtr(hwnd);
                if (!IsWindowVisible(handle)) return null;

                /* PrintWindow по полноэкранному D3D-окну может подвесить
                 * игру. Для таких окон превью покажем без снимка. */
                if (IsFullscreenWindow(handle)) return null;

                RECT rect;
                if (!GetWindowRect(handle, out rect)) return null;

                int width = rect.Right - rect.Left;
                int height = rect.Bottom - rect.Top;
                if (width <= 0 || height <= 0) return null;
                if (width > 3840) width = 3840;
                if (height > 2160) height = 2160;

                if (maxW < 40) maxW = 40;
                if (maxW > 640) maxW = 640;

                using (Bitmap full = new Bitmap(width, height, PixelFormat.Format32bppArgb))
                {
                    using (Graphics graphics = Graphics.FromImage(full))
                    {
                        IntPtr hdc = graphics.GetHdc();
                        try { PrintWindow(handle, hdc, 2); }
                        finally { graphics.ReleaseHdc(hdc); }
                    }

                    int targetW = Math.Min(maxW, width);
                    int targetH = Math.Max(24, (int)Math.Round((double)height * targetW / width));

                    using (Bitmap small = new Bitmap(targetW, targetH, PixelFormat.Format32bppArgb))
                    {
                        using (Graphics graphics = Graphics.FromImage(small))
                        {
                            graphics.InterpolationMode = System.Drawing.Drawing2D.InterpolationMode.HighQualityBilinear;
                            graphics.DrawImage(full, 0, 0, targetW, targetH);
                        }

                        using (MemoryStream stream = new MemoryStream())
                        {
                            small.Save(stream, ImageFormat.Png);
                            return Convert.ToBase64String(stream.ToArray());
                        }
                    }
                }
            }
            catch { return null; }
        }
    }

    /* ---------------------- скрытые значки трея --------------------- */

    /* Windows 10 хранит значки переполнения в отдельном окне
     * NotifyIconOverflowWindow с дочерним ToolbarWindow32. Кнопки
     * принадлежат Explorer, поэтому TBBUTTON и TRAYDATA читаются
     * через ReadProcessMemory. Путь к exe нужен для настоящей иконки,
     * а hwnd/uID/uCallback — чтобы клик по плитке открывал тот же
     * flyout/приложение, что и клик по значку в системном трее. */
    internal static class Tray
    {
        private const uint WM_USER = 0x0400;
        private const uint TB_GETBUTTON = WM_USER + 23;
        private const uint TB_BUTTONCOUNT = WM_USER + 24;
        private const uint TB_GETBUTTONTEXT = WM_USER + 45;

        private const uint PROCESS_VM_OPERATION = 0x0008;
        private const uint PROCESS_VM_READ = 0x0010;
        private const uint PROCESS_VM_WRITE = 0x0020;
        private const uint PROCESS_QUERY_INFORMATION = 0x0400;

        private const uint MEM_COMMIT = 0x1000;
        private const uint MEM_RESERVE = 0x2000;
        private const uint MEM_RELEASE = 0x8000;
        private const uint PAGE_READWRITE = 0x0004;

        private const int WM_LBUTTONDOWN = 0x0201;
        private const int WM_LBUTTONUP = 0x0202;
        private const int WM_RBUTTONDOWN = 0x0204;
        private const int WM_RBUTTONUP = 0x0205;

        [StructLayout(LayoutKind.Sequential)]
        private struct POINT
        {
            public int X;
            public int Y;
        }

        [DllImport("user32.dll")]
        private static extern bool GetCursorPos(out POINT point);
        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr hwnd);
        [DllImport("user32.dll")]
        private static extern bool AttachThreadInput(uint attach, uint attachTo, bool attachFlag);
        [DllImport("kernel32.dll")]
        private static extern uint GetCurrentThreadId();

        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindow(string className, string windowName);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr FindWindowEx(IntPtr parent, IntPtr after, string className, string windowName);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern IntPtr SendMessage(IntPtr hwnd, uint message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")]
        private static extern bool PostMessage(IntPtr hwnd, uint message, IntPtr wParam, IntPtr lParam);
        [DllImport("user32.dll")]
        private static extern int GetWindowThreadProcessId(IntPtr hwnd, out int pid);

        [DllImport("kernel32.dll")]
        private static extern IntPtr OpenProcess(uint access, bool inherit, int pid);
        [DllImport("kernel32.dll")]
        private static extern bool CloseHandle(IntPtr handle);
        [DllImport("kernel32.dll")]
        private static extern IntPtr VirtualAllocEx(IntPtr process, IntPtr address, uint size, uint type, uint protect);
        [DllImport("kernel32.dll")]
        private static extern bool VirtualFreeEx(IntPtr process, IntPtr address, uint size, uint type);
        [DllImport("kernel32.dll")]
        private static extern bool ReadProcessMemory(IntPtr process, IntPtr address, byte[] buffer, uint size, out uint read);

        [DllImport("shell32.dll")]
        private static extern int SHGetKnownFolderPath(ref Guid folder, uint flags, IntPtr token, out IntPtr path);
        [DllImport("ole32.dll")]
        private static extern void CoTaskMemFree(IntPtr value);

        private static IntPtr Add(IntPtr pointer, int offset)
        {
            return new IntPtr(pointer.ToInt64() + offset);
        }

        private static string ReadUnicode(byte[] buffer, int offset, int max)
        {
            int end = offset;
            int limit = Math.Min(buffer.Length - 1, offset + max);
            while (end + 1 < limit && !(buffer[end] == 0 && buffer[end + 1] == 0)) end += 2;
            if (end <= offset) return "";
            return Encoding.Unicode.GetString(buffer, offset, end - offset);
        }

        private static string ReadAnsi(byte[] buffer)
        {
            int end = 0;
            while (end < buffer.Length && buffer[end] != 0) end++;
            if (end == 0) return "";
            return Encoding.GetEncoding(1251).GetString(buffer, 0, end);
        }

        private static string Clean(string text)
        {
            if (string.IsNullOrEmpty(text)) return "";
            text = text.Replace('\r', ' ').Replace('\n', ' ').Trim();
            while (text.IndexOf("  ", StringComparison.Ordinal) >= 0)
                text = text.Replace("  ", " ");
            return text;
        }

        private static string ResolvePath(string raw)
        {
            raw = (raw ?? "").Trim();
            if (raw.Length == 0) return "";

            if (raw[0] == '{')
            {
                int close = raw.IndexOf('}');
                if (close > 1)
                {
                    try
                    {
                        Guid guid = new Guid(raw.Substring(1, close - 1));
                        IntPtr path;
                        if (SHGetKnownFolderPath(ref guid, 0, IntPtr.Zero, out path) == 0)
                        {
                            string root = Marshal.PtrToStringUni(path);
                            CoTaskMemFree(path);
                            string rest = raw.Substring(close + 1).TrimStart('\\', '/');
                            if (!string.IsNullOrEmpty(root)) return Path.Combine(root, rest);
                        }
                    }
                    catch { }
                }
            }

            try { return Environment.ExpandEnvironmentVariables(raw); }
            catch { return raw; }
        }

        public static void Print()
        {
            IntPtr overflow = FindWindow("NotifyIconOverflowWindow", null);
            IntPtr toolbar = FindWindowEx(overflow, IntPtr.Zero, "ToolbarWindow32", null);
            if (toolbar == IntPtr.Zero) return;

            int explorerPid;
            GetWindowThreadProcessId(toolbar, out explorerPid);
            if (explorerPid <= 0) return;

            IntPtr process = OpenProcess(
                PROCESS_VM_OPERATION | PROCESS_VM_READ | PROCESS_VM_WRITE | PROCESS_QUERY_INFORMATION,
                false, explorerPid);
            if (process == IntPtr.Zero) return;

            IntPtr memory = VirtualAllocEx(process, IntPtr.Zero, 4096, MEM_COMMIT | MEM_RESERVE, PAGE_READWRITE);
            if (memory == IntPtr.Zero)
            {
                CloseHandle(process);
                return;
            }

            try
            {
                int count = (int)SendMessage(toolbar, TB_BUTTONCOUNT, IntPtr.Zero, IntPtr.Zero);
                if (count <= 0 || count > 200) return;

                for (int i = 0; i < count; i++)
                {
                    try
                    {
                        SendMessage(toolbar, TB_GETBUTTON, new IntPtr(i), memory);

                        byte[] button = new byte[32];
                        uint read;
                        if (!ReadProcessMemory(process, memory, button, 32, out read) || read < 32) continue;

                        int command = BitConverter.ToInt32(button, 4);
                        IntPtr data = new IntPtr(BitConverter.ToInt64(button, 16));

                        string title = "";
                        IntPtr textAddress = Add(memory, 64);
                        int length = (int)SendMessage(toolbar, TB_GETBUTTONTEXT, new IntPtr(command), textAddress);
                        if (length > 0)
                        {
                            byte[] text = new byte[520];
                            if (ReadProcessMemory(process, textAddress, text, 520, out read))
                                title = ReadAnsi(text);
                        }

                        long hwnd = 0;
                        uint uid = 0;
                        uint callback = 0;
                        string exe = "";

                        if (data != IntPtr.Zero)
                        {
                            byte[] raw = new byte[640];
                            if (ReadProcessMemory(process, data, raw, 640, out read))
                            {
                                hwnd = BitConverter.ToInt64(raw, 0);
                                uid = BitConverter.ToUInt32(raw, 8);
                                callback = BitConverter.ToUInt32(raw, 12);
                                exe = ResolvePath(ReadUnicode(raw, 48, 560));
                            }
                        }

                        int pid = 0;
                        string name = "";
                        if (hwnd > 0)
                        {
                            GetWindowThreadProcessId(new IntPtr(hwnd), out pid);
                            if (string.IsNullOrEmpty(exe) && pid > 0)
                            {
                                try
                                {
                                    Process owner = Process.GetProcessById(pid);
                                    if (string.IsNullOrEmpty(name)) name = owner.ProcessName;
                                    try { exe = owner.MainModule.FileName; }
                                    catch { }
                                }
                                catch { }
                            }
                        }

                        if (string.IsNullOrEmpty(name) && !string.IsNullOrEmpty(exe))
                        {
                            try { name = Path.GetFileNameWithoutExtension(exe); }
                            catch { }
                        }

                        if (string.IsNullOrEmpty(title)) title = name;
                        if (string.IsNullOrEmpty(title) && string.IsNullOrEmpty(exe)) continue;

                        title = Clean(title).Replace('\u001f', ' ');
                        exe = (exe ?? "").Replace('\u001f', ' ');
                        name = (name ?? "").Replace('\u001f', ' ');

                        Console.WriteLine(
                            hwnd + "\u001f" + pid + "\u001f" + uid + "\u001f" + callback +
                            "\u001f" + name + "\u001f" + exe + "\u001f" + title);
                    }
                    catch { }
                }
            }
            finally
            {
                VirtualFreeEx(process, memory, 0, MEM_RELEASE);
                CloseHandle(process);
            }
        }

        /* Левый клик по значку: приложение получает тот же callback,
         * что и от системного трея. */
        public static void Click(long hwnd, uint uid, uint callback)
        {
            if (hwnd <= 0 || callback == 0) return;

            IntPtr handle = new IntPtr(hwnd);
            PostMessage(handle, callback, new IntPtr(uid), new IntPtr(WM_LBUTTONDOWN));
            PostMessage(handle, callback, new IntPtr(uid), new IntPtr(WM_LBUTTONUP));
        }

        /* Правый клик: приложение показывает своё меню — то же, что и в
         * системном трее Windows («Открыть», «Настройки», «Выход»…).
         * Приложения с NOTIFYICON_VERSION_4 ждут сообщение в старшем
         * слове wParam, а координаты курсора — в lParam. */
        public static void RightClick(long hwnd, uint uid, uint callback, int version)
        {
            if (hwnd <= 0 || callback == 0) return;

            IntPtr handle = new IntPtr(hwnd);

            /* Electron-приложения (Discord, Slack…) показывают меню только
             * если их скрытое окно удалось сделать foreground. Настоящему
             * клику Windows это разрешает, синтетическому — нет, поэтому
             * временно подключаемся к очереди ввода переднего окна и
             * отпускаем её после того, как приложение обработает клик. */
            int fgPid = 0;
            int targetPid = 0;
            uint fgThread = (uint)GetWindowThreadProcessId(GetForegroundWindow(), out fgPid);
            uint targetThread = (uint)GetWindowThreadProcessId(handle, out targetPid);
            uint current = GetCurrentThreadId();

            bool attachedFg = false;
            bool attachedTarget = false;

            if (fgThread != 0 && fgThread != current)
                attachedFg = AttachThreadInput(current, fgThread, true);
            if (targetThread != 0 && targetThread != current && targetThread != fgThread)
                attachedTarget = AttachThreadInput(current, targetThread, true);

            try
            {
                SetForegroundWindow(handle);

                if (version >= 4)
                {
                    POINT point;
                    if (!GetCursorPos(out point)) point = default(POINT);

                    IntPtr coords = new IntPtr(((long)point.Y << 16) | ((long)point.X & 0xFFFFL));
                    PostMessage(handle, callback, Pack(uid, WM_RBUTTONDOWN), coords);
                    PostMessage(handle, callback, Pack(uid, WM_RBUTTONUP), coords);
                }
                else
                {
                    PostMessage(handle, callback, new IntPtr(uid), new IntPtr(WM_RBUTTONDOWN));
                    PostMessage(handle, callback, new IntPtr(uid), new IntPtr(WM_RBUTTONUP));
                }

                // Приложению нужно время, чтобы показать меню, пока
                // форграунд-цепочка ещё цела.
                System.Threading.Thread.Sleep(250);
            }
            finally
            {
                if (attachedTarget) AttachThreadInput(current, targetThread, false);
                if (attachedFg) AttachThreadInput(current, fgThread, false);
            }
        }

        private static IntPtr Pack(uint id, int message)
        {
            return new IntPtr(((long)message << 16) | ((long)id & 0xFFFFL));
        }
    }

    /* ------------------------- системные шорткаты ------------------- */

    /* Виртуальные рабочие столы и «показать рабочий стол» Windows не
     * выставляет в публичный API, зато реагирует на свои горячие клавиши.
     * Синтезируем их через keybd_event — так Task View и переключение
     * столов работают ровно как в системе. */
    internal static class Keys
    {
        [DllImport("user32.dll")]
        private static extern void keybd_event(byte virtualKey, byte scan, uint flags, UIntPtr extra);

        private const uint KEYEVENTF_KEYUP = 0x0002;
        private const byte VK_CONTROL = 0x11;
        private const byte VK_LWIN = 0x5B;
        private const byte VK_TAB = 0x09;
        private const byte VK_D = 0x44;
        private const byte VK_LEFT = 0x25;
        private const byte VK_RIGHT = 0x27;
        private const byte VK_F4 = 0x73;

        private static void Chord(params byte[] keys)
        {
            foreach (byte key in keys)
            {
                keybd_event(key, 0, 0, UIntPtr.Zero);
                System.Threading.Thread.Sleep(18);
            }

            for (int i = keys.Length - 1; i >= 0; i--)
            {
                keybd_event(keys[i], 0, KEYEVENTF_KEYUP, UIntPtr.Zero);
                System.Threading.Thread.Sleep(12);
            }
        }

        public static void Send(string name)
        {
            switch (name)
            {
                case "showdesktop":  Chord(VK_LWIN, VK_D); break;
                case "taskview":     Chord(VK_LWIN, VK_TAB); break;
                case "desktopleft":  Chord(VK_LWIN, VK_CONTROL, VK_LEFT); break;
                case "desktopright": Chord(VK_LWIN, VK_CONTROL, VK_RIGHT); break;
                case "desktopnew":   Chord(VK_LWIN, VK_CONTROL, VK_D); break;
                case "desktopclose": Chord(VK_LWIN, VK_CONTROL, VK_F4); break;
            }
        }
    }
}
