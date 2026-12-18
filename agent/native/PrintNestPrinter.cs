using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Printing;
using System.Printing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Windows.Automation;
using Windows.Data.Pdf;
using Windows.Foundation;
using Windows.Storage;
using Windows.Storage.Streams;

namespace PrintNestNative
{
    internal sealed class UIAutomationTimeoutException : Exception
    {
        public string ErrorCode { get; }
        public UIAutomationTimeoutException(string message, string errorCode = "UI_TIMEOUT") : base(message)
        {
            ErrorCode = errorCode;
        }
    }

    internal static class NativeWin32
    {
        public const int DM_OUT_BUFFER = 2;
        public const int DM_IN_BUFFER = 8;
        public const int DM_ORIENTATION = 0x00000001;
        public const int DM_PAPERSIZE = 0x00000002;
        public const int DM_COPIES = 0x00000100;
        public const int DM_DEFAULTSOURCE = 0x00000200;
        public const int DM_COLOR = 0x00000800;
        public const int DM_DUPLEX = 0x00001000;
        public const int DM_COLLATE = 0x00008000;

        public const short DMORIENT_PORTRAIT = 1;
        public const short DMORIENT_LANDSCAPE = 2;
        public const short DMCOLOR_MONOCHROME = 1;
        public const short DMCOLOR_COLOR = 2;
        public const short DMDUP_SIMPLEX = 1;
        public const short DMDUP_VERTICAL = 2;
        public const short DMDUP_HORIZONTAL = 3;
        public const short DMCOLLATE_FALSE = 0;
        public const short DMCOLLATE_TRUE = 1;
        public const int PRINTER_ACCESS_ADMINISTER = 0x00000004;
        public const int PRINTER_ACCESS_USE = 0x00000008;

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PRINTER_DEFAULTS
        {
            public IntPtr pDatatype;
            public IntPtr pDevMode;
            public int DesiredAccess;
        }

        [StructLayout(LayoutKind.Sequential)]
        public struct PRINTER_INFO_9
        {
            public IntPtr pDevMode;
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PRINTER_INFO_2
        {
            public string pServerName;
            public string pPrinterName;
            public string pShareName;
            public string pPortName;
            public string pDriverName;
            public string pComment;
            public string pLocation;
            public IntPtr pDevMode;
            public string pSepFile;
            public string pPrintProcessor;
            public string pDatatype;
            public string pParameters;
            public IntPtr pSecurityDescriptor;
            public uint Attributes;
            public uint Priority;
            public uint DefaultPriority;
            public uint StartTime;
            public uint UntilTime;
            public uint Status;
            public uint cJobs;
            public uint AveragePPM;
        }

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, ref PRINTER_DEFAULTS pDefault);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool GetPrinter(IntPtr hPrinter, int dwLevel, IntPtr pPrinter, int cbBuf, out int pcbNeeded);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool SetPrinter(IntPtr hPrinter, int dwLevel, IntPtr pPrinter, int dwCommand);

        [DllImport("winspool.drv", SetLastError = true)]
        public static extern bool ClosePrinter(IntPtr hPrinter);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern int DocumentProperties(
            IntPtr hwnd,
            IntPtr hPrinter,
            string pDeviceName,
            IntPtr pDevModeOutput,
            IntPtr pDevModeInput,
            int fMode);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool EnumJobs(IntPtr hPrinter, uint firstJob, uint noJobs, uint level, IntPtr jobs, uint bufferSize, out uint bytesNeeded, out uint jobsReturned);

        [DllImport("kernel32.dll")]
        public static extern IntPtr GlobalLock(IntPtr hMem);

        [DllImport("kernel32.dll")]
        public static extern bool GlobalUnlock(IntPtr hMem);

        [DllImport("kernel32.dll")]
        public static extern IntPtr GlobalFree(IntPtr hMem);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern IntPtr OpenInputDesktop(uint flags, bool inherit, uint desiredAccess);

        [DllImport("user32.dll", SetLastError = true)]
        public static extern bool CloseDesktop(IntPtr desktop);

        [DllImport("user32.dll")]
        public static extern bool SetForegroundWindow(IntPtr hwnd);

        [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern IntPtr SendMessage(IntPtr hwnd, uint message, IntPtr wParam, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct DEVMODEW
        {
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string dmDeviceName;
            public ushort dmSpecVersion;
            public ushort dmDriverVersion;
            public ushort dmSize;
            public ushort dmDriverExtra;
            public uint dmFields;
            public short dmOrientation;
            public short dmPaperSize;
            public short dmPaperLength;
            public short dmPaperWidth;
            public short dmScale;
            public short dmCopies;
            public short dmDefaultSource;
            public short dmPrintQuality;
            public short dmColor;
            public short dmDuplex;
            public short dmYResolution;
            public short dmTTOption;
            public short dmCollate;
            [MarshalAs(UnmanagedType.ByValTStr, SizeConst = 32)]
            public string dmFormName;
            public ushort dmLogPixels;
            public uint dmBitsPerPel;
            public uint dmPelsWidth;
            public uint dmPelsHeight;
            public uint dmDisplayFlags;
            public uint dmDisplayFrequency;
            public uint dmICMMethod;
            public uint dmICMIntent;
            public uint dmMediaType;
            public uint dmDitherType;
            public uint dmReserved1;
            public uint dmReserved2;
            public uint dmPanningWidth;
            public uint dmPanningHeight;
        }
    }

    internal sealed class PrintOptions
    {
        public string Command = "";
        public string Printer = "";
        public string File = "";
        public string OutputFile = "";
        public int Copies = 1;
        public string Color = "bw";
        public string Sides = "single";
        public string Paper = "A4";
        public string Orientation = "portrait";
        public string Tray = "default";
        public string Scale = "fit";
        public string MutexName = "";
        public string Document = "";
        public int JobId;
        public double ScalePercent = 100.0;
        public bool Collate = true;
        public int Dpi = 300;
        public int TargetProcessId;
        public int TimeoutSeconds = 30;
        public string BackupFile = "";
    }

    internal static class JsonHelper
    {
        public static string Esc(string s)
        {
            if (s == null) return "null";
            var sb = new StringBuilder(s.Length + 8);
            sb.Append('"');
            foreach (char c in s)
            {
                switch (c)
                {
                    case '\\': sb.Append("\\\\"); break;
                    case '"': sb.Append("\\\""); break;
                    case '\r': sb.Append("\\r"); break;
                    case '\n': sb.Append("\\n"); break;
                    case '\t': sb.Append("\\t"); break;
                    default:
                        if (c < 32) sb.AppendFormat("\\u{0:x4}", (int)c);
                        else sb.Append(c);
                        break;
                }
            }
            sb.Append('"');
            return sb.ToString();
        }
    }

    internal static class Program
    {
        private static int Main(string[] args)
        {
            try
            {
                var opts = ParseArgs(args);
                if (opts.Command == "self-test")
                {
                    return RunSelfTest();
                }
                if (opts.Command == "list-printers")
                {
                    return RunListPrinters();
                }
                if (opts.Command == "capabilities")
                {
                    return RunCapabilities();
                }
                if (opts.Command == "poll-job")
                {
                    return RunPollJob(opts);
                }
                if (opts.Command == "find-job")
                {
                    return RunFindJob(opts);
                }
                if (opts.Command == "hold-mutex")
                {
                    return RunHoldMutex(opts);
                }
                if (opts.Command == "check-desktop")
                {
                    return RunCheckDesktop();
                }
                if (opts.Command == "automate-print-dialog")
                {
                    return RunAutomatePrintDialog(opts);
                }
                if (opts.Command == "apply-devmode")
                {
                    return RunApplyDevmode(opts);
                }
                if (opts.Command == "restore-devmode")
                {
                    return RunRestoreDevmode(opts);
                }
                if (opts.Command == "print")
                {
                    return RunPrint(opts);
                }
                Console.Error.WriteLine("{\"ok\":false,\"error\":\"Usage: PrintNestPrinter.exe --self-test | --list-printers | --capabilities | --poll-job --printer NAME --job-id ID | --find-job --printer NAME --document NAME | --apply-devmode --printer NAME --backup-file PATH | --restore-devmode --printer NAME --backup-file PATH | --hold-mutex [options] | --automate-print-dialog --pid PID --printer NAME | --print --printer NAME --file PDF [options]\"}");
                return 2;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("{\"ok\":false,\"error\":" + JsonHelper.Esc(ex.Message) + "}");
                return 1;
            }
        }

        private static string NextArg(string[] args, ref int i)
        {
            return (i + 1 < args.Length) ? args[++i] : "";
        }

        private static PrintOptions ParseArgs(string[] args)
        {
            var opts = new PrintOptions();
            for (int i = 0; i < args.Length; i++)
            {
                string a = args[i];
                switch (a)
                {
                    case "--self-test": opts.Command = "self-test"; break;
                    case "--list-printers": opts.Command = "list-printers"; break;
                    case "--capabilities": opts.Command = "capabilities"; break;
                    case "--check-desktop": opts.Command = "check-desktop"; break;
                    case "--poll-job": opts.Command = "poll-job"; break;
                    case "--find-job": opts.Command = "find-job"; break;
                    case "--hold-mutex": opts.Command = "hold-mutex"; break;
                    case "--print": opts.Command = "print"; break;
                    case "--automate-print-dialog": opts.Command = "automate-print-dialog"; break;
                    case "--apply-devmode": opts.Command = "apply-devmode"; break;
                    case "--restore-devmode": opts.Command = "restore-devmode"; break;
                    case "--backup-file": opts.BackupFile = NextArg(args, ref i); break;
                    case "--pid":
                        int pid;
                        if (int.TryParse(NextArg(args, ref i), out pid)) opts.TargetProcessId = pid;
                        break;
                    case "--timeout":
                        int timeout;
                        if (int.TryParse(NextArg(args, ref i), out timeout)) opts.TimeoutSeconds = Math.Max(5, Math.Min(300, timeout));
                        break;
                    case "--mutex-name": opts.MutexName = NextArg(args, ref i); break;
                    case "--document": opts.Document = NextArg(args, ref i); break;
                    case "--job-id":
                        int jobId;
                        if (int.TryParse(NextArg(args, ref i), out jobId)) opts.JobId = jobId;
                        break;
                    case "--printer": opts.Printer = NextArg(args, ref i); break;
                    case "--file": opts.File = NextArg(args, ref i); break;
                    case "--output-file": opts.OutputFile = NextArg(args, ref i); break;
                    case "--copies":
                        int c;
                        if (int.TryParse(NextArg(args, ref i), out c)) opts.Copies = Math.Max(1, Math.Min(999, c));
                        break;
                    case "--color": opts.Color = NextArg(args, ref i).ToLowerInvariant(); break;
                    case "--sides": opts.Sides = NextArg(args, ref i).ToLowerInvariant(); break;
                    case "--paper": opts.Paper = NextArg(args, ref i); break;
                    case "--orientation": opts.Orientation = NextArg(args, ref i).ToLowerInvariant(); break;
                    case "--tray": opts.Tray = NextArg(args, ref i); break;
                    case "--scale": opts.Scale = NextArg(args, ref i).ToLowerInvariant(); break;
                    case "--scale-percent":
                        double sp;
                        if (double.TryParse(NextArg(args, ref i), System.Globalization.NumberStyles.Float, System.Globalization.CultureInfo.InvariantCulture, out sp))
                            opts.ScalePercent = Math.Max(25.0, Math.Min(300.0, sp));
                        break;
                    case "--collate": opts.Collate = NextArg(args, ref i).ToLowerInvariant() != "false"; break;
                    case "--dpi":
                        int dpi;
                        if (int.TryParse(NextArg(args, ref i), out dpi)) opts.Dpi = Math.Max(150, Math.Min(600, dpi));
                        break;
                }
            }
            return opts;
        }

        private static int RunSelfTest()
        {
            int count = PrinterSettings.InstalledPrinters.Count;
            bool winrtPdf = false;
            try
            {
                // Confirm WinRT PdfDocument type loads cleanly on this Windows host
                Type t = typeof(PdfDocument);
                winrtPdf = t != null;
            }
            catch
            {
                winrtPdf = false;
            }
            Console.WriteLine("{\"ok\":" + (winrtPdf ? "true" : "false") + ",\"winrt_pdf\":" + (winrtPdf ? "true" : "false") + ",\"printers_count\":" + count + ",\"features\":[\"ui-automation\",\"desktop-capability\",\"named-mutex\"]}");
            return winrtPdf ? 0 : 1;
        }

        private static int RunCapabilities()
        {
            IntPtr desktop = NativeWin32.OpenInputDesktop(0, false, 0x0001);
            bool unlocked = desktop != IntPtr.Zero;
            if (unlocked) NativeWin32.CloseDesktop(desktop);
            Console.WriteLine("{\"ok\":true,\"desktop_unlocked\":" + (unlocked ? "true" : "false") + "}");
            return 0;
        }

        private static int RunHoldMutex(PrintOptions opts)
        {
            string name = string.IsNullOrWhiteSpace(opts.MutexName) ? @"Global\PrintNest_JobExec" : opts.MutexName;
            bool created;
            using (var mutex = new Mutex(false, name, out created))
            {
                bool acquired = false;
                try
                {
                    try { acquired = mutex.WaitOne(TimeSpan.FromSeconds(Math.Max(1, Math.Min(300, opts.TimeoutSeconds)))); }
                    catch (AbandonedMutexException) { acquired = true; }
                    if (!acquired)
                    {
                        Console.WriteLine("{\"ok\":false,\"acquired\":false,\"code\":\"MUTEX_TIMEOUT\"}");
                        return 10;
                    }
                    Console.WriteLine("{\"ok\":true,\"acquired\":true}");
                    Console.Out.Flush();
                    Console.ReadLine();
                    return 0;
                }
                finally
                {
                    if (acquired) mutex.ReleaseMutex();
                }
            }
        }

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        private struct JOB_INFO_1
        {
            [StructLayout(LayoutKind.Sequential)]
            public struct SYSTEMTIME
            {
                public ushort Year, Month, DayOfWeek, Day, Hour, Minute, Second, Milliseconds;
            }

            public int JobId;
            public IntPtr PrinterName;
            public IntPtr MachineName;
            public IntPtr UserName;
            public IntPtr Document;
            public IntPtr DataType;
            public IntPtr StatusText;
            public uint Status;
            public uint Priority;
            public uint Position;
            public uint TotalPages;
            public uint PagesPrinted;
            public SYSTEMTIME Submitted;
        }

        private sealed class SpoolJob
        {
            public int Id;
            public string Document;
            public uint Status;
        }

        private static List<SpoolJob> ReadSpoolJobs(string printerName)
        {
            IntPtr handle;
            if (!NativeWin32.OpenPrinter(printerName, out handle, IntPtr.Zero))
                throw new InvalidOperationException("Windows could not open printer queue " + printerName + ".");
            try
            {
                uint needed, returned;
                NativeWin32.EnumJobs(handle, 0, 256, 1, IntPtr.Zero, 0, out needed, out returned);
                if (needed == 0) return new List<SpoolJob>();
                IntPtr buffer = Marshal.AllocHGlobal((int)needed);
                try
                {
                    if (!NativeWin32.EnumJobs(handle, 0, 256, 1, buffer, needed, out needed, out returned))
                        throw new InvalidOperationException("Could not enumerate Windows printer queue jobs.");
                    var jobs = new List<SpoolJob>();
                    int size = Marshal.SizeOf(typeof(JOB_INFO_1));
                    for (int index = 0; index < returned; index++)
                    {
                        var item = (JOB_INFO_1)Marshal.PtrToStructure(IntPtr.Add(buffer, index * size), typeof(JOB_INFO_1));
                        jobs.Add(new SpoolJob {
                            Id = item.JobId,
                            Document = item.Document == IntPtr.Zero ? "" : Marshal.PtrToStringUni(item.Document),
                            Status = item.Status
                        });
                    }
                    return jobs;
                }
                finally { Marshal.FreeHGlobal(buffer); }
            }
            finally { NativeWin32.ClosePrinter(handle); }
        }

        private static string SpoolState(uint status)
        {
            const uint error = 0x00000002 | 0x00000020 | 0x00000040 | 0x00000200 | 0x00000400;
            if ((status & 0x00000080) != 0 || (status & 0x00001000) != 0) return "printed";
            if ((status & 0x00000100) != 0 || (status & 0x00000004) != 0) return "deleted";
            if ((status & error) != 0) return "error";
            if ((status & (0x00000008 | 0x00000010)) != 0) return "spooling";
            return "queued";
        }

        private static int RunPollJob(PrintOptions opts)
        {
            if (string.IsNullOrWhiteSpace(opts.Printer) || opts.JobId <= 0)
            {
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"INVALID_ARGUMENTS\",\"error\":\"--printer and a positive --job-id are required.\"}");
                return 2;
            }
            var job = ReadSpoolJobs(opts.Printer).FirstOrDefault(item => item.Id == opts.JobId);
            if (job == null)
            {
                Console.WriteLine("{\"ok\":true,\"job_id\":" + opts.JobId + ",\"state\":\"not_found\"}");
                return 0;
            }
            Console.WriteLine("{\"ok\":true,\"job_id\":" + job.Id + ",\"state\":" + JsonHelper.Esc(SpoolState(job.Status)) + ",\"raw_status\":" + job.Status + ",\"document\":" + JsonHelper.Esc(job.Document) + "}");
            return 0;
        }

        private static int RunFindJob(PrintOptions opts)
        {
            if (string.IsNullOrWhiteSpace(opts.Printer) || string.IsNullOrWhiteSpace(opts.Document))
            {
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"INVALID_ARGUMENTS\",\"error\":\"--printer and --document are required.\"}");
                return 2;
            }
            var job = ReadSpoolJobs(opts.Printer)
                .Where(item => string.Equals(item.Document, opts.Document, StringComparison.OrdinalIgnoreCase))
                .OrderByDescending(item => item.Id)
                .FirstOrDefault();
            Console.WriteLine(job == null
                ? "{\"ok\":true,\"job_id\":null,\"state\":\"not_found\"}"
                : "{\"ok\":true,\"job_id\":" + job.Id + ",\"state\":" + JsonHelper.Esc(SpoolState(job.Status)) + "}");
            return 0;
        }

        private static int RunListPrinters()
        {
            var defaultName = new PrinterSettings().PrinterName;
            var entries = new List<string>();
            foreach (string printerName in PrinterSettings.InstalledPrinters)
            {
                try
                {
                    var ps = new PrinterSettings { PrinterName = printerName };
                    if (!ps.IsValid) continue;
                    var papers = new List<string>();
                    foreach (PaperSize sz in ps.PaperSizes)
                    {
                        papers.Add("{\"name\":" + JsonHelper.Esc(sz.PaperName) + ",\"raw_kind\":" + sz.RawKind + ",\"w_hundredths\":" + sz.Width + ",\"h_hundredths\":" + sz.Height + "}");
                    }
                    var trays = new List<string>();
                    foreach (PaperSource src in ps.PaperSources)
                    {
                        trays.Add("{\"name\":" + JsonHelper.Esc(src.SourceName) + ",\"raw_kind\":" + src.RawKind + "}");
                    }
                    entries.Add("{"
                        + "\"name\":" + JsonHelper.Esc(printerName)
                        + ",\"is_default\":" + (string.Equals(printerName, defaultName, StringComparison.OrdinalIgnoreCase) ? "true" : "false")
                        + ",\"supports_color\":" + (ps.SupportsColor ? "true" : "false")
                        + ",\"can_duplex\":" + (ps.CanDuplex ? "true" : "false")
                        + ",\"max_copies\":" + ps.MaximumCopies
                        + ",\"paper_sizes\":[" + string.Join(",", papers) + "]"
                        + ",\"trays\":[" + string.Join(",", trays) + "]"
                        + "}");
                }
                catch
                {
                    // Skip broken queue metadata safely without failing all printers
                }
            }
            Console.WriteLine("{\"ok\":true,\"printers\":[" + string.Join(",", entries) + "]}");
            return 0;
        }

        private static int RunCheckDesktop()
        {
            IntPtr desktop = NativeWin32.OpenInputDesktop(0, false, 0x0001);
            bool unlocked = desktop != IntPtr.Zero;
            if (unlocked) NativeWin32.CloseDesktop(desktop);
            if (!unlocked)
            {
                Console.WriteLine("{\"ok\":false,\"desktop_unlocked\":false,\"error_code\":\"DESKTOP_LOCKED\",\"reason\":\"Windows desktop is locked or non-interactive.\"}");
                return 3;
            }
            Console.WriteLine("{\"ok\":true,\"desktop_unlocked\":true}");
            return 0;
        }

        private static int RunAutomatePrintDialog(PrintOptions opts)
        {
            if (opts.TargetProcessId <= 0 || string.IsNullOrWhiteSpace(opts.Printer))
                return UiAutomationFailure("INVALID_ARGUMENTS", "A Sumatra process ID and selected printer are required.", 2);

            IntPtr desktop = NativeWin32.OpenInputDesktop(0, false, 0x0001);
            if (desktop == IntPtr.Zero)
                return UiAutomationFailure("DESKTOP_LOCKED", "Unlock and sign in to the Windows desktop to use Automated Print Agent.", 3);
            NativeWin32.CloseDesktop(desktop);

            Process target;
            try { target = Process.GetProcessById(opts.TargetProcessId); }
            catch { return UiAutomationFailure("TARGET_PROCESS_MISSING", "The Sumatra print process is no longer running.", 4); }
            if (!string.Equals(target.ProcessName, "SumatraPDF", StringComparison.OrdinalIgnoreCase))
            {
                ForceKillTargetProcess(opts.TargetProcessId);
                return UiAutomationFailure("UNEXPECTED_TARGET_PROCESS", "The print dialog process is not SumatraPDF.", 5);
            }

            bool installed = false;
            foreach (string installedPrinter in PrinterSettings.InstalledPrinters)
            {
                if (string.Equals(installedPrinter, opts.Printer, StringComparison.OrdinalIgnoreCase))
                {
                    installed = true;
                    break;
                }
            }
            if (!installed)
            {
                ForceKillTargetProcess(opts.TargetProcessId);
                return UiAutomationFailure("PRINTER_NOT_INSTALLED", "The selected printer is no longer installed on this PC.", 6);
            }

            bool printClicked = false;
            int timeoutSeconds = Math.Max(5, Math.Min(15, opts.TimeoutSeconds > 0 ? opts.TimeoutSeconds : 15));
            string[] printNames = { "print", "druck", "imprimir", "imprimer", "stampa", "печать", "印刷", "打印", "인쇄", "afdrukken", "skriv ut", "tisk" };
            string[] cancelNames = { "cancel", "abbrechen", "cancelar", "annuler", "anuluj", "отмена", "取消", "취소", "annuleren", "avbryt", "zrušit" };
            var processCondition = new PropertyCondition(AutomationElement.ProcessIdProperty, opts.TargetProcessId);
            var buttonCondition = new PropertyCondition(AutomationElement.ControlTypeProperty, ControlType.Button);
            DateTime deadline = DateTime.UtcNow.AddSeconds(timeoutSeconds);

            try
            {
                while (DateTime.UtcNow < deadline)
                {
                    try
                    {
                        AutomationElementCollection windows = AutomationElement.RootElement.FindAll(TreeScope.Children, processCondition);
                        foreach (AutomationElement window in windows)
                        {
                            if (DateTime.UtcNow >= deadline)
                                throw new UIAutomationTimeoutException("Timed out searching for Sumatra Print dialog.");

                            AutomationElementCollection buttons = window.FindAll(TreeScope.Descendants, buttonCondition);
                            AutomationElement printButton = null;
                            bool hasCancel = false;
                            var dialogText = new StringBuilder(window.Current.Name ?? string.Empty);
                            foreach (AutomationElement button in buttons)
                            {
                                string name = (button.Current.Name ?? string.Empty).Replace("&", string.Empty).Trim();
                                dialogText.Append(' ').Append(name);
                                if (printNames.Any(label => name.StartsWith(label, StringComparison.OrdinalIgnoreCase)))
                                    printButton = button;
                                if (cancelNames.Any(label => name.StartsWith(label, StringComparison.OrdinalIgnoreCase)))
                                    hasCancel = true;
                            }
                            AutomationElementCollection allControls = window.FindAll(TreeScope.Descendants, Condition.TrueCondition);
                            foreach (AutomationElement control in allControls)
                            {
                                if (DateTime.UtcNow >= deadline)
                                    throw new UIAutomationTimeoutException("Timed out inspecting Print dialog controls.");
                                try
                                {
                                    dialogText.Append(' ').Append(control.Current.Name ?? string.Empty);
                                    object valuePattern;
                                    if (control.TryGetCurrentPattern(ValuePattern.Pattern, out valuePattern))
                                        dialogText.Append(' ').Append(((ValuePattern)valuePattern).Current.Value ?? string.Empty);
                                }
                                catch (ElementNotAvailableException) { }
                                catch (InvalidOperationException) { }
                            }

                            bool targetQueueVisible = dialogText.ToString().IndexOf(opts.Printer, StringComparison.OrdinalIgnoreCase) >= 0;
                            if (printButton == null || !hasCancel || !targetQueueVisible) continue;
                            Console.WriteLine("{\"step\":\"dialog_opened\",\"ok\":true}");
                            Console.Out.Flush();
                            if (!printButton.Current.IsEnabled)
                                return UiAutomationFailure("PRINT_BUTTON_DISABLED", "The Sumatra Print control is disabled. No print was submitted.", 7);

                            NativeWin32.SetForegroundWindow(new IntPtr(window.Current.NativeWindowHandle));
                            object pattern;
                            if (!printButton.TryGetCurrentPattern(InvokePattern.Pattern, out pattern))
                                return UiAutomationFailure("PRINT_BUTTON_NOT_INVOKABLE", "Sumatra did not expose a safe Print action. No print was submitted.", 8);

                            ((InvokePattern)pattern).Invoke();
                            printClicked = true;
                            Console.WriteLine("{\"step\":\"print_clicked\",\"ok\":true}");
                            Console.WriteLine("{\"ok\":true,\"status\":\"submitted\",\"clicked_print\":true,\"code\":\"PRINT_BUTTON_INVOKED\"}");
                            Console.Out.Flush();
                            return 0;
                        }
                    }
                    catch (UIAutomationTimeoutException) { throw; }
                    catch (ElementNotAvailableException) { }
                    catch (InvalidOperationException) { }
                    catch (System.Runtime.InteropServices.COMException) { }

                    try
                    {
                        target.Refresh();
                        if (target.HasExited)
                            return UiAutomationFailure("TARGET_EXITED", "SumatraPDF exited before Print could be clicked.", 10);
                    }
                    catch { break; }
                    Thread.Sleep(250);
                }

                throw new UIAutomationTimeoutException("Print button or Print dialog not found within " + timeoutSeconds + " seconds.");
            }
            catch (UIAutomationTimeoutException ex)
            {
                return UiAutomationFailure(ex.ErrorCode, ex.Message, 9);
            }
            catch (Exception ex)
            {
                return UiAutomationFailure("UI_AUTOMATION_EXCEPTION", ex.Message, 11);
            }
            finally
            {
                if (!printClicked)
                {
                    CloseTargetWindows(opts.TargetProcessId);
                    ForceKillTargetProcess(opts.TargetProcessId);
                }
            }
        }

        private static void ForceKillTargetProcess(int processId)
        {
            if (processId <= 0) return;
            try
            {
                Process proc = Process.GetProcessById(processId);
                if (!proc.HasExited)
                {
                    proc.Kill();
                    proc.WaitForExit(2000);
                }
            }
            catch { /* Best-effort forced cleanup */ }
        }

        private static void CloseTargetWindows(int processId)
        {
            try
            {
                var condition = new PropertyCondition(AutomationElement.ProcessIdProperty, processId);
                var windows = AutomationElement.RootElement.FindAll(TreeScope.Children, condition);
                foreach (AutomationElement window in windows)
                {
                    int handle = window.Current.NativeWindowHandle;
                    if (handle != 0) NativeWin32.SendMessage(new IntPtr(handle), 0x0010, IntPtr.Zero, IntPtr.Zero);
                }
            }
            catch { /* Node parent also terminates its Sumatra child on failure. */ }
        }

        private static int UiAutomationFailure(string code, string message, int exitCode)
        {
            string payload = "{\"ok\":false,\"status\":\"failed\",\"clicked_print\":false,\"error_code\":" + JsonHelper.Esc(code) + ",\"reason\":" + JsonHelper.Esc(message) + ",\"code\":" + JsonHelper.Esc(code) + ",\"error\":" + JsonHelper.Esc(message) + "}";
            Console.Out.WriteLine(payload);
            Console.Out.Flush();
            Console.Error.WriteLine(payload);
            Console.Error.Flush();
            return exitCode;
        }

        private static string NormalizePaperToken(string raw)
        {
            if (string.IsNullOrWhiteSpace(raw)) return "A4";
            string lower = raw.Trim().ToLowerInvariant();
            if (lower.Contains("a3")) return "A3";
            if (lower.Contains("a5")) return "A5";
            if (lower.Contains("a4")) return "A4";
            if (lower.Contains("letter")) return "Letter";
            if (lower.Contains("legal")) return "Legal";
            if (lower.Contains("tabloid") || lower.Contains("ledger") || lower.Contains("11x17")) return "Tabloid";
            return raw.Trim();
        }

        private static short CanonicalPaperKind(string token)
        {
            switch (token.ToUpperInvariant())
            {
                case "LETTER": return 1;
                case "TABLOID": return 3;
                case "LEDGER": return 4;
                case "LEGAL": return 5;
                case "A3": return 8;
                case "A4": return 9;
                case "A5": return 11;
                default: return 0;
            }
        }

        private static void ApplyPerJobDevmode(PrinterSettings ps, PrintOptions opts, int driverCopies, out List<string> warnings)
        {
            warnings = new List<string>();
            bool wantLandscape = !string.IsNullOrWhiteSpace(opts.OutputFile) && opts.Orientation == "landscape";
            bool wantColor = opts.Color == "color" || opts.Color == "colour";
            short targetDuplex = NativeWin32.DMDUP_SIMPLEX;
            if (opts.Sides == "double_short") targetDuplex = NativeWin32.DMDUP_HORIZONTAL;
            else if (opts.Sides == "double" || opts.Sides == "double_long") targetDuplex = NativeWin32.DMDUP_VERTICAL;

            // 1. Configure standard PrinterSettings + DefaultPageSettings
            ps.Copies = (short)Math.Max(1, Math.Min(ps.MaximumCopies > 0 ? ps.MaximumCopies : 999, driverCopies));
            ps.Collate = opts.Collate;
            if (ps.CanDuplex)
            {
                try
                {
                    ps.Duplex = targetDuplex == NativeWin32.DMDUP_HORIZONTAL ? Duplex.Horizontal
                              : (targetDuplex == NativeWin32.DMDUP_VERTICAL ? Duplex.Vertical : Duplex.Simplex);
                }
                catch (Exception ex)
                {
                    ps.Duplex = Duplex.Simplex;
                    targetDuplex = NativeWin32.DMDUP_SIMPLEX;
                    warnings.Add("Requested duplex mode was rejected by the driver; used simplex. " + ex.Message);
                }
            }
            else if (targetDuplex != NativeWin32.DMDUP_SIMPLEX)
            {
                warnings.Add("Requested duplex setting was not supported by the driver; using its simplex default.");
                targetDuplex = NativeWin32.DMDUP_SIMPLEX;
            }

            ps.DefaultPageSettings.Color = wantColor;
            ps.DefaultPageSettings.Landscape = wantLandscape;

            // Match PaperSize on driver queue
            string canonicalPaper = NormalizePaperToken(opts.Paper);
            short paperRawKind = CanonicalPaperKind(canonicalPaper);
            PaperSize matchedPaper = null;
            foreach (PaperSize p in ps.PaperSizes)
            {
                string norm = NormalizePaperToken(p.PaperName);
                if (string.Equals(norm, canonicalPaper, StringComparison.OrdinalIgnoreCase) ||
                    (paperRawKind > 0 && p.RawKind == paperRawKind))
                {
                    matchedPaper = p;
                    break;
                }
            }
            if (matchedPaper != null)
            {
                ps.DefaultPageSettings.PaperSize = matchedPaper;
            }
            else
            {
                warnings.Add("Paper size \"" + opts.Paper + "\" not listed explicitly by driver; using driver fallback.");
            }

            // Match PaperSource (tray / bypass) if specified
            PaperSource matchedTray = null;
            if (!string.IsNullOrWhiteSpace(opts.Tray) &&
                !string.Equals(opts.Tray, "default", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(opts.Tray, "auto", StringComparison.OrdinalIgnoreCase) &&
                !string.Equals(opts.Tray, "automatic", StringComparison.OrdinalIgnoreCase))
            {
                string trayQ = opts.Tray.Trim();
                foreach (PaperSource src in ps.PaperSources)
                {
                    if (string.Equals(src.SourceName, trayQ, StringComparison.OrdinalIgnoreCase) ||
                        src.SourceName.IndexOf(trayQ, StringComparison.OrdinalIgnoreCase) >= 0)
                    {
                        matchedTray = src;
                        break;
                    }
                }
                if (matchedTray != null)
                {
                    try { ps.DefaultPageSettings.PaperSource = matchedTray; }
                    catch (Exception ex) { warnings.Add("Requested paper tray was rejected by the driver; used its default tray. " + ex.Message); matchedTray = null; }
                }
                else
                {
                    warnings.Add("Requested paper tray \"" + trayQ + "\" was not supported by the driver; using its default tray.");
                }
            }

            // 2. Patch the per-job HDEVMODE directly via winspool.drv DocumentProperties
            // so even legacy v3 PCL/GDI drivers respect color, duplex, tray, copies, and orientation.
            IntPtr hDevMode = IntPtr.Zero;
            IntPtr hPrinter = IntPtr.Zero;
            try
            {
                hDevMode = ps.GetHdevmode(ps.DefaultPageSettings);
                if (hDevMode == IntPtr.Zero) return;
                IntPtr pDevMode = NativeWin32.GlobalLock(hDevMode);
                if (pDevMode == IntPtr.Zero) return;
                try
                {
                    var dm = (NativeWin32.DEVMODEW)Marshal.PtrToStructure(pDevMode, typeof(NativeWin32.DEVMODEW));
                    dm.dmOrientation = wantLandscape ? NativeWin32.DMORIENT_LANDSCAPE : NativeWin32.DMORIENT_PORTRAIT;
                    dm.dmFields |= NativeWin32.DM_ORIENTATION;

                    if (matchedPaper != null && matchedPaper.RawKind > 0)
                    {
                        dm.dmPaperSize = (short)matchedPaper.RawKind;
                        dm.dmFields |= NativeWin32.DM_PAPERSIZE;
                    }

                    dm.dmColor = wantColor ? NativeWin32.DMCOLOR_COLOR : NativeWin32.DMCOLOR_MONOCHROME;
                    dm.dmFields |= NativeWin32.DM_COLOR;

                    dm.dmDuplex = targetDuplex;
                    dm.dmFields |= NativeWin32.DM_DUPLEX;

                    dm.dmCopies = ps.Copies;
                    dm.dmFields |= NativeWin32.DM_COPIES;

                    dm.dmCollate = opts.Collate ? NativeWin32.DMCOLLATE_TRUE : NativeWin32.DMCOLLATE_FALSE;
                    dm.dmFields |= NativeWin32.DM_COLLATE;

                    if (matchedTray != null && matchedTray.RawKind > 0)
                    {
                        dm.dmDefaultSource = (short)matchedTray.RawKind;
                        dm.dmFields |= NativeWin32.DM_DEFAULTSOURCE;
                    }

                    Marshal.StructureToPtr(dm, pDevMode, false);

                    if (NativeWin32.OpenPrinter(opts.Printer, out hPrinter, IntPtr.Zero))
                    {
                        int driverApplyResult = NativeWin32.DocumentProperties(
                            IntPtr.Zero,
                            hPrinter,
                            opts.Printer,
                            pDevMode,
                            pDevMode,
                            NativeWin32.DM_IN_BUFFER | NativeWin32.DM_OUT_BUFFER);
                        if (driverApplyResult < 0)
                            warnings.Add("Windows printer driver rejected one or more requested DEVMODE settings; its defaults may be used.");
                    }
                }
                finally
                {
                    NativeWin32.GlobalUnlock(hDevMode);
                }
                ps.SetHdevmode(hDevMode);
                ps.DefaultPageSettings.SetHdevmode(hDevMode);
                if (ps.CanDuplex)
                {
                    ps.Duplex = targetDuplex == NativeWin32.DMDUP_HORIZONTAL ? Duplex.Horizontal
                              : (targetDuplex == NativeWin32.DMDUP_VERTICAL ? Duplex.Vertical : Duplex.Simplex);
                }
            }
            catch (InvalidOperationException)
            {
                throw;
            }
            catch (Exception ex)
            {
                warnings.Add("DEVMODE warning: " + ex.Message);
            }
            finally
            {
                if (hPrinter != IntPtr.Zero) NativeWin32.ClosePrinter(hPrinter);
                if (hDevMode != IntPtr.Zero) NativeWin32.GlobalFree(hDevMode);
            }
        }

        private static bool OpenPrinterWithAdminFallback(string printerName, out IntPtr hPrinter)
        {
            var defaults = new NativeWin32.PRINTER_DEFAULTS
            {
                pDatatype = IntPtr.Zero,
                pDevMode = IntPtr.Zero,
                DesiredAccess = NativeWin32.PRINTER_ACCESS_ADMINISTER | NativeWin32.PRINTER_ACCESS_USE
            };
            if (NativeWin32.OpenPrinter(printerName, out hPrinter, ref defaults))
                return true;
            return NativeWin32.OpenPrinter(printerName, out hPrinter, IntPtr.Zero);
        }

        private static int RunApplyDevmode(PrintOptions opts)
        {
            if (string.IsNullOrWhiteSpace(opts.Printer))
            {
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"INVALID_ARGUMENTS\",\"error\":\"--printer is required.\"}");
                return 2;
            }

            short targetPaperKind = CanonicalPaperKind(NormalizePaperToken(opts.Paper));
            if (targetPaperKind == 0) targetPaperKind = 9; // DMPAPER_A4 default
            short targetBinKind = 0;
            bool hasExplicitTray = !string.IsNullOrWhiteSpace(opts.Tray)
                && !string.Equals(opts.Tray, "default", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(opts.Tray, "auto", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(opts.Tray, "automatic", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(opts.Tray, "auto select", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(opts.Tray, "automatically select", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(opts.Tray, "any", StringComparison.OrdinalIgnoreCase)
                && !string.Equals(opts.Tray, "printer_auto", StringComparison.OrdinalIgnoreCase);

            try
            {
                var ps = new PrinterSettings { PrinterName = opts.Printer };
                if (ps.IsValid)
                {
                    string canonicalPaper = NormalizePaperToken(opts.Paper);
                    short canonicalKind = CanonicalPaperKind(canonicalPaper);
                    foreach (PaperSize p in ps.PaperSizes)
                    {
                        string norm = NormalizePaperToken(p.PaperName);
                        if (string.Equals(norm, canonicalPaper, StringComparison.OrdinalIgnoreCase) ||
                            (canonicalKind > 0 && p.RawKind == canonicalKind))
                        {
                            if (p.RawKind > 0) targetPaperKind = (short)p.RawKind;
                            break;
                        }
                    }

                    if (hasExplicitTray)
                    {
                        string trayQ = opts.Tray.Trim();
                        foreach (PaperSource src in ps.PaperSources)
                        {
                            if (string.Equals(src.SourceName, trayQ, StringComparison.OrdinalIgnoreCase) ||
                                src.SourceName.IndexOf(trayQ, StringComparison.OrdinalIgnoreCase) >= 0)
                            {
                                if (src.RawKind > 0) targetBinKind = (short)src.RawKind;
                                break;
                            }
                        }
                    }
                }
            }
            catch
            {
                // Best-effort driver lookup; Win32 DEVMODE still proceeds safely
            }

            IntPtr hPrinter;
            if (!OpenPrinterWithAdminFallback(opts.Printer, out hPrinter))
            {
                int err = Marshal.GetLastWin32Error();
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"PRINTER_UNAVAILABLE\",\"error\":" + JsonHelper.Esc("OpenPrinter failed with Win32 error " + err) + "}");
                return 4;
            }

            IntPtr pDevMode = IntPtr.Zero;
            try
            {
                // Fast Win32 WorkOffline / Offline check (< 2ms, replaces slow PowerShell CIM call)
                int statusNeeded = 0;
                NativeWin32.GetPrinter(hPrinter, 2, IntPtr.Zero, 0, out statusNeeded);
                if (statusNeeded > 0)
                {
                    IntPtr pStatusInfo = Marshal.AllocHGlobal(statusNeeded);
                    try
                    {
                        if (NativeWin32.GetPrinter(hPrinter, 2, pStatusInfo, statusNeeded, out statusNeeded))
                        {
                            var piStatus = (NativeWin32.PRINTER_INFO_2)Marshal.PtrToStructure(pStatusInfo, typeof(NativeWin32.PRINTER_INFO_2));
                            bool isOfflineStatus = (piStatus.Status & 0x00000080u) != 0;
                            bool isWorkOffline = (piStatus.Attributes & 0x00000400u) != 0;
                            if (isOfflineStatus || isWorkOffline)
                            {
                                Console.Error.WriteLine("{\"ok\":false,\"code\":\"PRINTER_WORK_OFFLINE\",\"blocked_offline\":true,\"error\":" + JsonHelper.Esc("Printer is set to Use Printer Offline or offline in Windows.") + "}");
                                return 4;
                            }
                        }
                    }
                    finally
                    {
                        Marshal.FreeHGlobal(pStatusInfo);
                    }
                }

                int devModeSize = NativeWin32.DocumentProperties(IntPtr.Zero, hPrinter, opts.Printer, IntPtr.Zero, IntPtr.Zero, 0);
                if (devModeSize <= 0)
                {
                    Console.Error.WriteLine("{\"ok\":false,\"code\":\"DEVMODE_SIZE_FAILED\",\"error\":\"DocumentProperties returned size " + devModeSize + "\"}");
                    return 1;
                }

                pDevMode = Marshal.AllocHGlobal(devModeSize);
                int fetchResult = NativeWin32.DocumentProperties(IntPtr.Zero, hPrinter, opts.Printer, pDevMode, IntPtr.Zero, NativeWin32.DM_OUT_BUFFER);
                if (fetchResult < 0)
                {
                    Console.Error.WriteLine("{\"ok\":false,\"code\":\"DEVMODE_FETCH_FAILED\",\"error\":\"DocumentProperties DM_OUT_BUFFER failed (" + fetchResult + ")\"}");
                    return 1;
                }

                if (!string.IsNullOrWhiteSpace(opts.BackupFile))
                {
                    byte[] originalBytes = new byte[devModeSize];
                    Marshal.Copy(pDevMode, originalBytes, 0, devModeSize);
                    File.WriteAllBytes(opts.BackupFile, originalBytes);
                }

                var dm = (NativeWin32.DEVMODEW)Marshal.PtrToStructure(pDevMode, typeof(NativeWin32.DEVMODEW));

                short targetColor = (opts.Color == "color" || opts.Color == "colour")
                    ? NativeWin32.DMCOLOR_COLOR
                    : NativeWin32.DMCOLOR_MONOCHROME;
                dm.dmColor = targetColor;
                dm.dmFields |= NativeWin32.DM_COLOR;

                short targetOrient = (opts.Orientation == "landscape")
                    ? NativeWin32.DMORIENT_LANDSCAPE
                    : NativeWin32.DMORIENT_PORTRAIT;
                dm.dmOrientation = targetOrient;
                dm.dmFields |= NativeWin32.DM_ORIENTATION;

                short targetDuplex;
                if (opts.Sides.Contains("short"))
                    targetDuplex = NativeWin32.DMDUP_HORIZONTAL;
                else if (opts.Sides.Contains("long") || opts.Sides.Contains("double") || opts.Sides.Contains("two"))
                    targetDuplex = NativeWin32.DMDUP_VERTICAL;
                else
                    targetDuplex = NativeWin32.DMDUP_SIMPLEX;
                dm.dmDuplex = targetDuplex;
                dm.dmFields |= NativeWin32.DM_DUPLEX;

                short targetCopies = (short)Math.Max(1, Math.Min(999, opts.Copies));
                dm.dmCopies = targetCopies;
                dm.dmFields |= NativeWin32.DM_COPIES;
                dm.dmCollate = opts.Collate ? NativeWin32.DMCOLLATE_TRUE : NativeWin32.DMCOLLATE_FALSE;
                dm.dmFields |= NativeWin32.DM_COLLATE;

                if (targetPaperKind > 0)
                {
                    dm.dmPaperSize = targetPaperKind;
                    dm.dmFields |= NativeWin32.DM_PAPERSIZE;
                }
                if (hasExplicitTray && targetBinKind > 0)
                {
                    dm.dmDefaultSource = targetBinKind;
                    dm.dmFields |= NativeWin32.DM_DEFAULTSOURCE;
                }

                Marshal.StructureToPtr(dm, pDevMode, false);

                // Merge through driver so proprietary Xerox/PCL/PS private DEVMODE stays synchronized.
                NativeWin32.DocumentProperties(IntPtr.Zero, hPrinter, opts.Printer, pDevMode, pDevMode, NativeWin32.DM_IN_BUFFER | NativeWin32.DM_OUT_BUFFER);

                // Re-assert key public DEVMODE fields in case a driver's merge reverted duplex/color/orientation.
                var dmFinal = (NativeWin32.DEVMODEW)Marshal.PtrToStructure(pDevMode, typeof(NativeWin32.DEVMODEW));
                bool patched = false;
                if (dmFinal.dmDuplex != targetDuplex) { dmFinal.dmDuplex = targetDuplex; dmFinal.dmFields |= NativeWin32.DM_DUPLEX; patched = true; }
                if (dmFinal.dmColor != targetColor) { dmFinal.dmColor = targetColor; dmFinal.dmFields |= NativeWin32.DM_COLOR; patched = true; }
                if (dmFinal.dmOrientation != targetOrient) { dmFinal.dmOrientation = targetOrient; dmFinal.dmFields |= NativeWin32.DM_ORIENTATION; patched = true; }
                if (patched) Marshal.StructureToPtr(dmFinal, pDevMode, false);

                var pi9 = new NativeWin32.PRINTER_INFO_9 { pDevMode = pDevMode };
                IntPtr pPi9 = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(NativeWin32.PRINTER_INFO_9)));
                bool ok9;
                try
                {
                    Marshal.StructureToPtr(pi9, pPi9, false);
                    ok9 = NativeWin32.SetPrinter(hPrinter, 9, pPi9, 0);
                }
                finally
                {
                    Marshal.FreeHGlobal(pPi9);
                }

                bool ok2 = false;
                int needed = 0;
                NativeWin32.GetPrinter(hPrinter, 2, IntPtr.Zero, 0, out needed);
                if (needed > 0)
                {
                    IntPtr pPi2 = Marshal.AllocHGlobal(needed);
                    try
                    {
                        if (NativeWin32.GetPrinter(hPrinter, 2, pPi2, needed, out needed))
                        {
                            var pi2 = (NativeWin32.PRINTER_INFO_2)Marshal.PtrToStructure(pPi2, typeof(NativeWin32.PRINTER_INFO_2));
                            pi2.pDevMode = pDevMode;
                            pi2.pSecurityDescriptor = IntPtr.Zero;
                            Marshal.StructureToPtr(pi2, pPi2, false);
                            ok2 = NativeWin32.SetPrinter(hPrinter, 2, pPi2, 0);
                        }
                    }
                    finally
                    {
                        Marshal.FreeHGlobal(pPi2);
                    }
                }

                Console.WriteLine("{"
                    + "\"ok\":" + ((ok9 || ok2) ? "true" : "false")
                    + ",\"per_user\":" + (ok9 ? "true" : "false")
                    + ",\"global\":" + (ok2 ? "true" : "false")
                    + ",\"duplex\":" + dmFinal.dmDuplex
                    + ",\"color\":" + dmFinal.dmColor
                    + ",\"orientation\":" + dmFinal.dmOrientation
                    + ",\"copies\":" + dmFinal.dmCopies
                    + ",\"paper_kind\":" + dmFinal.dmPaperSize
                    + ",\"bin\":" + dmFinal.dmDefaultSource
                    + "}");

                // Fast in-process PrintTicket sync for v4 / IPP Class / Xerox GPD drivers (~20ms)
                try
                {
                    using (var psServer = new LocalPrintServer())
                    using (var pq = psServer.GetPrintQueue(opts.Printer))
                    {
                        if (!string.IsNullOrWhiteSpace(opts.BackupFile) && pq.UserPrintTicket != null)
                        {
                            try { File.WriteAllBytes(opts.BackupFile + ".ticket.xml", pq.UserPrintTicket.GetXmlStream().ToArray()); } catch { }
                        }
                        var ticket = pq.UserPrintTicket ?? new PrintTicket();
                        ticket.Duplexing = targetDuplex == NativeWin32.DMDUP_HORIZONTAL
                            ? System.Printing.Duplexing.TwoSidedShortEdge
                            : (targetDuplex == NativeWin32.DMDUP_VERTICAL ? System.Printing.Duplexing.TwoSidedLongEdge : System.Printing.Duplexing.OneSided);
                        ticket.OutputColor = targetColor == NativeWin32.DMCOLOR_COLOR
                            ? OutputColor.Color
                            : OutputColor.Monochrome;
                        ticket.PageOrientation = targetOrient == NativeWin32.DMORIENT_LANDSCAPE
                            ? PageOrientation.Landscape
                            : PageOrientation.Portrait;
                        pq.UserPrintTicket = ticket;
                        pq.Commit();
                    }
                }
                catch
                {
                    // Non-fatal: Win32 DEVMODE Level 9/2 + SumatraPDF settings already cover v3/locked queues
                }

                return (ok9 || ok2) ? 0 : 1;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"DEVMODE_APPLY_EXCEPTION\",\"error\":" + JsonHelper.Esc(ex.Message) + "}");
                return 1;
            }
            finally
            {
                if (pDevMode != IntPtr.Zero) Marshal.FreeHGlobal(pDevMode);
                if (hPrinter != IntPtr.Zero) NativeWin32.ClosePrinter(hPrinter);
            }
        }

        private static int RunRestoreDevmode(PrintOptions opts)
        {
            if (string.IsNullOrWhiteSpace(opts.Printer) || string.IsNullOrWhiteSpace(opts.BackupFile) || !File.Exists(opts.BackupFile))
            {
                Console.WriteLine("{\"ok\":true,\"restored\":false,\"skipped\":true}");
                return 0;
            }

            IntPtr hPrinter;
            if (!OpenPrinterWithAdminFallback(opts.Printer, out hPrinter))
            {
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"PRINTER_UNAVAILABLE\",\"error\":\"OpenPrinter failed during DEVMODE restore.\"}");
                return 1;
            }

            IntPtr pDevMode = IntPtr.Zero;
            try
            {
                byte[] bytes = File.ReadAllBytes(opts.BackupFile);
                pDevMode = Marshal.AllocHGlobal(bytes.Length);
                Marshal.Copy(bytes, 0, pDevMode, bytes.Length);

                NativeWin32.DocumentProperties(IntPtr.Zero, hPrinter, opts.Printer, pDevMode, pDevMode, NativeWin32.DM_IN_BUFFER | NativeWin32.DM_OUT_BUFFER);

                var pi9 = new NativeWin32.PRINTER_INFO_9 { pDevMode = pDevMode };
                IntPtr pPi9 = Marshal.AllocHGlobal(Marshal.SizeOf(typeof(NativeWin32.PRINTER_INFO_9)));
                bool ok9;
                try
                {
                    Marshal.StructureToPtr(pi9, pPi9, false);
                    ok9 = NativeWin32.SetPrinter(hPrinter, 9, pPi9, 0);
                }
                finally
                {
                    Marshal.FreeHGlobal(pPi9);
                }

                bool ok2 = false;
                int needed = 0;
                NativeWin32.GetPrinter(hPrinter, 2, IntPtr.Zero, 0, out needed);
                if (needed > 0)
                {
                    IntPtr pPi2 = Marshal.AllocHGlobal(needed);
                    try
                    {
                        if (NativeWin32.GetPrinter(hPrinter, 2, pPi2, needed, out needed))
                        {
                            var pi2 = (NativeWin32.PRINTER_INFO_2)Marshal.PtrToStructure(pPi2, typeof(NativeWin32.PRINTER_INFO_2));
                            pi2.pDevMode = pDevMode;
                            pi2.pSecurityDescriptor = IntPtr.Zero;
                            Marshal.StructureToPtr(pi2, pPi2, false);
                            ok2 = NativeWin32.SetPrinter(hPrinter, 2, pPi2, 0);
                        }
                    }
                    finally
                    {
                        Marshal.FreeHGlobal(pPi2);
                    }
                }

                Console.WriteLine("{\"ok\":true,\"restored\":true,\"per_user\":" + (ok9 ? "true" : "false") + ",\"global\":" + (ok2 ? "true" : "false") + "}");
                string ticketBackupPath = opts.BackupFile + ".ticket.xml";
                if (File.Exists(ticketBackupPath))
                {
                    try
                    {
                        using (var ms = new MemoryStream(File.ReadAllBytes(ticketBackupPath)))
                        using (var psServer = new LocalPrintServer())
                        using (var pq = psServer.GetPrintQueue(opts.Printer))
                        {
                            pq.UserPrintTicket = new PrintTicket(ms);
                            pq.Commit();
                        }
                    }
                    catch { }
                    finally { try { File.Delete(ticketBackupPath); } catch { } }
                }
                return 0;
            }
            catch (Exception ex)
            {
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"DEVMODE_RESTORE_EXCEPTION\",\"error\":" + JsonHelper.Esc(ex.Message) + "}");
                return 1;
            }
            finally
            {
                try { if (File.Exists(opts.BackupFile)) File.Delete(opts.BackupFile); } catch { }
                if (pDevMode != IntPtr.Zero) Marshal.FreeHGlobal(pDevMode);
                if (hPrinter != IntPtr.Zero) NativeWin32.ClosePrinter(hPrinter);
            }
        }

        private static Bitmap ConvertToGrayscaleBitmap(Bitmap source)
        {
            var gray = new Bitmap(source.Width, source.Height, PixelFormat.Format24bppRgb);
            var cm = new ColorMatrix(new float[][]
            {
                new float[] {0.299f, 0.299f, 0.299f, 0, 0},
                new float[] {0.587f, 0.587f, 0.587f, 0, 0},
                new float[] {0.114f, 0.114f, 0.114f, 0, 0},
                new float[] {0,      0,      0,      1, 0},
                new float[] {0,      0,      0,      0, 1}
            });
            using (var g = Graphics.FromImage(gray))
            using (var attr = new ImageAttributes())
            {
                attr.SetColorMatrix(cm);
                g.DrawImage(source, new Rectangle(0, 0, source.Width, source.Height), 0, 0, source.Width, source.Height, GraphicsUnit.Pixel, attr);
            }
            return gray;
        }

        private static T WaitWinRtOp<T>(IAsyncOperation<T> op)
        {
            using (var ev = new ManualResetEventSlim(false))
            {
                Exception err = null;
                op.Completed = (info, status) =>
                {
                    if (status == AsyncStatus.Error) err = info.ErrorCode;
                    ev.Set();
                };
                ev.Wait();
                if (err != null) throw err;
                return op.GetResults();
            }
        }

        private static void WaitWinRtAction(IAsyncAction op)
        {
            using (var ev = new ManualResetEventSlim(false))
            {
                Exception err = null;
                op.Completed = (info, status) =>
                {
                    if (status == AsyncStatus.Error) err = info.ErrorCode;
                    ev.Set();
                };
                ev.Wait();
                if (err != null) throw err;
                op.GetResults();
            }
        }

        private static int RunPrint(PrintOptions opts)
        {
            if (string.IsNullOrWhiteSpace(opts.Printer)) throw new ArgumentException("--printer is required.");
            if (string.IsNullOrWhiteSpace(opts.File) || !File.Exists(opts.File)) throw new FileNotFoundException("PDF file not found.", opts.File);

            var psCheck = new PrinterSettings { PrinterName = opts.Printer };
            if (!psCheck.IsValid) throw new InvalidOperationException("Printer \"" + opts.Printer + "\" is not installed.");

            string fullPath = Path.GetFullPath(opts.File);
            StorageFile storageFile = WaitWinRtOp(StorageFile.GetFileFromPathAsync(fullPath));
            PdfDocument pdfDoc = WaitWinRtOp(PdfDocument.LoadFromFileAsync(storageFile));
            uint pageCount = pdfDoc.PageCount;
            if (pageCount == 0) throw new InvalidOperationException("PDF contains 0 pages.");

            // Determine driver copy vs software loop count
            int maxDriverCopies = psCheck.MaximumCopies > 0 ? psCheck.MaximumCopies : 1;
            int driverCopies = (opts.Copies <= maxDriverCopies) ? opts.Copies : 1;
            int loopCount = (opts.Copies <= maxDriverCopies) ? 1 : opts.Copies;
            bool forceGrayscalePixels = opts.Color != "color" && opts.Color != "colour";
            List<string> allWarnings = new List<string>();
            var submittedSpoolJobIds = new List<int>();

            for (int loopIdx = 0; loopIdx < loopCount; loopIdx++)
            {
                uint currentIndex = 0;
                var printDoc = new PrintDocument();
                printDoc.PrintController = new StandardPrintController();
                printDoc.DocumentName = Path.GetFileNameWithoutExtension(fullPath) + " [PrintNest " + (loopIdx + 1) + "]";
                printDoc.PrinterSettings = new PrinterSettings { PrinterName = opts.Printer };

                List<string> iterWarnings;
                ApplyPerJobDevmode(printDoc.PrinterSettings, opts, driverCopies, out iterWarnings);
                if (loopIdx == 0) allWarnings.AddRange(iterWarnings);

                if (!string.IsNullOrWhiteSpace(opts.OutputFile))
                {
                    printDoc.PrinterSettings.PrintToFile = true;
                    printDoc.PrinterSettings.PrintFileName = Path.GetFullPath(opts.OutputFile);
                }

                printDoc.QueryPageSettings += (sender, qe) =>
                {
                    qe.PageSettings.Color = opts.Color == "color" || opts.Color == "colour";
                    if (printDoc.DefaultPageSettings.PaperSize != null)
                        qe.PageSettings.PaperSize = printDoc.DefaultPageSettings.PaperSize;
                    if (printDoc.DefaultPageSettings.PaperSource != null)
                        qe.PageSettings.PaperSource = printDoc.DefaultPageSettings.PaperSource;
                    qe.PageSettings.Landscape = !string.IsNullOrWhiteSpace(opts.OutputFile) && opts.Orientation == "landscape";
                };

                printDoc.PrintPage += (sender, pe) =>
                {
                    if (currentIndex >= pageCount)
                    {
                        pe.HasMorePages = false;
                        return;
                    }

                    using (PdfPage page = pdfDoc.GetPage(currentIndex))
                    {
                        // PdfPage.Size is in DIPs (96 DPI). Convert to points (72 DPI) for exact physical math.
                        double pdfWidthPt = page.Size.Width * 72.0 / 96.0;
                        double pdfHeightPt = page.Size.Height * 72.0 / 96.0;

                        uint renderW = Math.Max(1u, (uint)Math.Round(pdfWidthPt * opts.Dpi / 72.0));
                        uint renderH = Math.Max(1u, (uint)Math.Round(pdfHeightPt * opts.Dpi / 72.0));

                        Bitmap rawBmp = null;
                        Bitmap finalBmp = null;
                        try
                        {
                            using (var memStream = new InMemoryRandomAccessStream())
                            {
                                var renderOpts = new PdfPageRenderOptions
                                {
                                    DestinationWidth = renderW,
                                    DestinationHeight = renderH
                                };
                                WaitWinRtAction(page.RenderToStreamAsync(memStream, renderOpts));
                                uint len = (uint)memStream.Size;
                                memStream.Seek(0);
                                byte[] imgBytes = new byte[len];
                                using (var reader = new DataReader(memStream))
                                {
                                    WaitWinRtOp(reader.LoadAsync(len));
                                    reader.ReadBytes(imgBytes);
                                }
                                using (var ms = new MemoryStream(imgBytes))
                                {
                                    rawBmp = new Bitmap(ms);
                                }
                            }

                            finalBmp = forceGrayscalePixels ? ConvertToGrayscaleBitmap(rawBmp) : rawBmp;

                            // Draw in PDF points (72/in) relative to true physical paper top-left
                            Graphics g = pe.Graphics;
                            g.PageUnit = GraphicsUnit.Point;
                            g.InterpolationMode = InterpolationMode.HighQualityBicubic;
                            g.SmoothingMode = SmoothingMode.HighQuality;
                            g.PixelOffsetMode = PixelOffsetMode.HighQuality;

                            // Bounds are in 1/100 inch; convert to points (72/100 = 0.72)
                            float hardMarginXPt = pe.PageSettings.HardMarginX * 0.72f;
                            float hardMarginYPt = pe.PageSettings.HardMarginY * 0.72f;
                            float pageWidthPt = pe.PageBounds.Width * 0.72f;
                            float pageHeightPt = pe.PageBounds.Height * 0.72f;
                            float printableXPt = pe.PageSettings.PrintableArea.Left * 0.72f;
                            float printableYPt = pe.PageSettings.PrintableArea.Top * 0.72f;
                            float printableWPt = pe.PageSettings.PrintableArea.Width * 0.72f;
                            float printableHPt = pe.PageSettings.PrintableArea.Height * 0.72f;

                            // If the driver kept physical PageBounds in Portrait while the PDF is Landscape
                            // (or vice-versa), rotate the rendered sheet bitmap 90 degrees so it fills the paper
                            // cleanly instead of shrinking into the center of a mismatched sheet.
                            bool pdfIsLandscape = pdfWidthPt > pdfHeightPt + 1.0;
                            bool paperIsLandscape = pageWidthPt > pageHeightPt + 1.0f;
                            if (pdfIsLandscape != paperIsLandscape)
                            {
                                finalBmp.RotateFlip(RotateFlipType.Rotate270FlipNone);
                                double tmpDim = pdfWidthPt;
                                pdfWidthPt = pdfHeightPt;
                                pdfHeightPt = tmpDim;
                            }

                            // Translate origin so (0,0) aligns with physical top-left paper corner
                            g.TranslateTransform(-hardMarginXPt, -hardMarginYPt);

                            float drawW;
                            float drawH;
                            float drawX;
                            float drawY;

                            if (opts.Scale == "actual")
                            {
                                // Real-world 100% 1:1 physical dimensions (72 pt = 1 inch)
                                drawW = (float)pdfWidthPt;
                                drawH = (float)pdfHeightPt;
                                drawX = (pageWidthPt - drawW) / 2f;
                                drawY = (pageHeightPt - drawH) / 2f;
                            }
                            else if (opts.Scale == "fill")
                            {
                                double ratio = Math.Max(pageWidthPt / pdfWidthPt, pageHeightPt / pdfHeightPt);
                                drawW = (float)(pdfWidthPt * ratio);
                                drawH = (float)(pdfHeightPt * ratio);
                                drawX = (pageWidthPt - drawW) / 2f;
                                drawY = (pageHeightPt - drawH) / 2f;
                            }
                            else if (opts.Scale == "custom")
                            {
                                double pct = opts.ScalePercent / 100.0;
                                drawW = (float)(pdfWidthPt * pct);
                                drawH = (float)(pdfHeightPt * pct);
                                drawX = (pageWidthPt - drawW) / 2f;
                                drawY = (pageHeightPt - drawH) / 2f;
                            }
                            else
                            {
                                // Default 'fit': fit proportionally within driver's printable region
                                double ratio = Math.Min(printableWPt / pdfWidthPt, printableHPt / pdfHeightPt);
                                drawW = (float)(pdfWidthPt * ratio);
                                drawH = (float)(pdfHeightPt * ratio);
                                drawX = printableXPt + (printableWPt - drawW) / 2f;
                                drawY = printableYPt + (printableHPt - drawH) / 2f;
                            }

                            g.DrawImage(finalBmp, drawX, drawY, drawW, drawH);
                        }
                        finally
                        {
                            if (finalBmp != null && !ReferenceEquals(finalBmp, rawBmp)) finalBmp.Dispose();
                            if (rawBmp != null) rawBmp.Dispose();
                        }
                    }

                    currentIndex++;
                    pe.HasMorePages = currentIndex < pageCount;
                };

                printDoc.Print();
                int? spoolJobId = FindSpoolerJobId(opts.Printer, printDoc.DocumentName, 1500);
                if (spoolJobId.HasValue) submittedSpoolJobIds.Add(spoolJobId.Value);
                printDoc.Dispose();
            }

            Console.WriteLine("{"
                + "\"ok\":true"
                + ",\"printer\":" + JsonHelper.Esc(opts.Printer)
                + ",\"pages\":" + pageCount
                + ",\"copies\":" + opts.Copies
                + ",\"color\":" + JsonHelper.Esc(forceGrayscalePixels ? "bw" : "color")
                + ",\"sides\":" + JsonHelper.Esc(opts.Sides)
                + ",\"orientation\":" + JsonHelper.Esc(opts.Orientation)
                + ",\"scale\":" + JsonHelper.Esc(opts.Scale)
                + ",\"spooler_job_ids\":[" + string.Join(",", submittedSpoolJobIds) + "]"
                + ",\"settings_fallback\":" + (allWarnings.Count > 0 ? "true" : "false")
                + ",\"warnings\":[" + string.Join(",", allWarnings.Select(JsonHelper.Esc)) + "]"
                + "}");
            return 0;
        }

        private static int? FindSpoolerJobId(string printerName, string documentName, int timeoutMs)
        {
            DateTime deadline = DateTime.UtcNow.AddMilliseconds(timeoutMs);
            while (DateTime.UtcNow < deadline)
            {
                try
                {
                    var job = ReadSpoolJobs(printerName)
                        .Where(item => string.Equals(item.Document, documentName, StringComparison.OrdinalIgnoreCase))
                        .OrderByDescending(item => item.Id)
                        .FirstOrDefault();
                    if (job != null) return job.Id;
                }
                catch { return null; }
                Thread.Sleep(200);
            }
            return null;
        }
    }
}
