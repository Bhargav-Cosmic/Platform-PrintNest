using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Printing;
using System.Globalization;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Management;
using System.Printing;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Diagnostics;
using System.Windows.Automation;
using System.Xml;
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

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PRINTER_DEFAULTS
        {
            public IntPtr pDatatype;
            public IntPtr pDevMode;
            public uint DesiredAccess;
        }

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, ref PRINTER_DEFAULTS pDefault);

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool SetPrinter(IntPtr hPrinter, uint level, IntPtr pPrinter, uint command);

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

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool GetPrinter(IntPtr hPrinter, uint level, IntPtr pPrinter, uint cbBuf, out uint pcbNeeded);

        [StructLayout(LayoutKind.Sequential, CharSet = CharSet.Unicode)]
        public struct PRINTER_INFO_2
        {
            public IntPtr pServerName;
            public IntPtr pPrinterName;
            public IntPtr pShareName;
            public IntPtr pPortName;
            public IntPtr pDriverName;
            public IntPtr pComment;
            public IntPtr pLocation;
            public IntPtr pDevMode;
            public IntPtr pSepFile;
            public IntPtr pPrintProcessor;
            public IntPtr pDatatype;
            public IntPtr pParameters;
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
        public int GrayDpi = 0;
        public int TargetProcessId;
        public int TimeoutSeconds = 30;
        public int TimeoutMs = 1200;
        public string OrigXmlB64 = "";
        public short OrigDmColor = 0;
        public string OrigWmiColor = "";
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
                if (opts.Command == "find-and-poll-job")
                {
                    return RunFindAndPollJob(opts);
                }
                if (opts.Command == "apply-driver-config")
                {
                    return RunApplyDriverConfig(opts);
                }
                if (opts.Command == "restore-driver-config")
                {
                    return RunRestoreDriverConfig(opts);
                }
                if (opts.Command == "pdf-to-gray")
                {
                    return RunPdfToGray(opts);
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
                if (opts.Command == "print")
                {
                    return RunPrint(opts);
                }
                Console.Error.WriteLine("{\"ok\":false,\"error\":\"Usage: PrintNestPrinter.exe --self-test | --list-printers | --capabilities | --poll-job --printer NAME --job-id ID | --find-job --printer NAME --document NAME | --hold-mutex [options] | --automate-print-dialog --pid PID --printer NAME | --print --printer NAME --file PDF [options]\"}");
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
                    case "--find-and-poll-job": opts.Command = "find-and-poll-job"; break;
                    case "--apply-driver-config": opts.Command = "apply-driver-config"; break;
                    case "--restore-driver-config": opts.Command = "restore-driver-config"; break;
                    case "--pdf-to-gray": opts.Command = "pdf-to-gray"; break;
                    case "--hold-mutex": opts.Command = "hold-mutex"; break;
                    case "--print": opts.Command = "print"; break;
                    case "--automate-print-dialog": opts.Command = "automate-print-dialog"; break;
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
                        if (int.TryParse(NextArg(args, ref i), out dpi))
                        {
                            opts.Dpi = Math.Max(120, Math.Min(600, dpi));
                            opts.GrayDpi = opts.Dpi;
                        }
                        break;
                    case "--timeout-ms":
                        int tms;
                        if (int.TryParse(NextArg(args, ref i), out tms)) opts.TimeoutMs = Math.Max(200, Math.Min(60000, tms));
                        break;
                    case "--orig-xml-b64": opts.OrigXmlB64 = NextArg(args, ref i); break;
                    case "--orig-dm-color":
                        short odc;
                        if (short.TryParse(NextArg(args, ref i), out odc)) opts.OrigDmColor = odc;
                        break;
                    case "--orig-wmi-color": opts.OrigWmiColor = NextArg(args, ref i).ToLowerInvariant(); break;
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

        private static T WaitWinRtOp<T>(IAsyncOperation<T> op, int timeoutMs = 25000)
        {
            using (var ev = new ManualResetEventSlim(false))
            {
                Exception err = null;
                op.Completed = (info, status) =>
                {
                    if (status == AsyncStatus.Error) err = info.ErrorCode;
                    ev.Set();
                };
                if (op.Status == AsyncStatus.Completed || op.Status == AsyncStatus.Error || op.Status == AsyncStatus.Canceled)
                {
                    if (op.Status == AsyncStatus.Error) err = op.ErrorCode;
                    ev.Set();
                }
                if (!ev.Wait(timeoutMs))
                {
                    try { op.Cancel(); } catch { }
                    throw new TimeoutException("Windows PDF operation timed out after " + timeoutMs + " ms.");
                }
                if (err != null) throw err;
                return op.GetResults();
            }
        }

        private static void WaitWinRtAction(IAsyncAction op, int timeoutMs = 25000)
        {
            using (var ev = new ManualResetEventSlim(false))
            {
                Exception err = null;
                op.Completed = (info, status) =>
                {
                    if (status == AsyncStatus.Error) err = info.ErrorCode;
                    ev.Set();
                };
                if (op.Status == AsyncStatus.Completed || op.Status == AsyncStatus.Error || op.Status == AsyncStatus.Canceled)
                {
                    if (op.Status == AsyncStatus.Error) err = op.ErrorCode;
                    ev.Set();
                }
                if (!ev.Wait(timeoutMs))
                {
                    try { op.Cancel(); } catch { }
                    throw new TimeoutException("Windows PDF render action timed out after " + timeoutMs + " ms.");
                }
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
            byte[] pdfBytes;
            using (var fs = new FileStream(fullPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            using (var ms = new MemoryStream())
            {
                fs.CopyTo(ms);
                pdfBytes = ms.ToArray();
            }
            PdfDocument pdfDoc;
            using (var memStream = new InMemoryRandomAccessStream())
            using (var writer = new DataWriter(memStream.GetOutputStreamAt(0)))
            {
                writer.WriteBytes(pdfBytes);
                WaitWinRtOp(writer.StoreAsync(), 10000);
                WaitWinRtOp(writer.FlushAsync(), 10000);
                writer.DetachStream();
                memStream.Seek(0);
                pdfDoc = WaitWinRtOp(PdfDocument.LoadFromStreamAsync(memStream), 15000);
            }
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

        private static byte[] ReadAllStreamBytes(Stream s)
        {
            s.Position = 0;
            using (var ms = new MemoryStream())
            {
                s.CopyTo(ms);
                return ms.ToArray();
            }
        }

        private static bool IsPrinterWorkOffline(string printerName)
        {
            IntPtr handle;
            if (!NativeWin32.OpenPrinter(printerName, out handle, IntPtr.Zero))
                return false;
            try
            {
                uint needed = 0;
                NativeWin32.GetPrinter(handle, 2, IntPtr.Zero, 0, out needed);
                if (needed == 0) return false;
                IntPtr buf = Marshal.AllocHGlobal((int)needed);
                try
                {
                    if (!NativeWin32.GetPrinter(handle, 2, buf, needed, out needed)) return false;
                    var info = (NativeWin32.PRINTER_INFO_2)Marshal.PtrToStructure(buf, typeof(NativeWin32.PRINTER_INFO_2));
                    const uint WORK_OFFLINE = 0x00000400;
                    const uint STATUS_OFFLINE = 0x00000080;
                    return (info.Attributes & WORK_OFFLINE) != 0 || (info.Status & STATUS_OFFLINE) != 0;
                }
                finally { Marshal.FreeHGlobal(buf); }
            }
            catch { return false; }
            finally { NativeWin32.ClosePrinter(handle); }
        }

        private static bool SetPrinterDevModeColor(string printerName, short targetDmColor, out short origDmColor, out bool dmColorChanged)
        {
            origDmColor = 0;
            dmColorChanged = false;
            var pd = new NativeWin32.PRINTER_DEFAULTS { DesiredAccess = 0x0000000C };
            IntPtr h;
            if (!NativeWin32.OpenPrinter(printerName, out h, ref pd)) return false;
            try
            {
                int sz = NativeWin32.DocumentProperties(IntPtr.Zero, h, printerName, IntPtr.Zero, IntPtr.Zero, 0);
                if (sz < 94) return false;
                IntPtr pDm = Marshal.AllocHGlobal(sz);
                IntPtr pPi9 = Marshal.AllocHGlobal(IntPtr.Size);
                try
                {
                    int r1 = NativeWin32.DocumentProperties(IntPtr.Zero, h, printerName, pDm, IntPtr.Zero, NativeWin32.DM_OUT_BUFFER);
                    if (r1 <= 0) return false;
                    int dmFields = Marshal.ReadInt32(pDm, 72);
                    origDmColor = Marshal.ReadInt16(pDm, 92);
                    if (origDmColor == targetDmColor) return true;
                    Marshal.WriteInt32(pDm, 72, dmFields | NativeWin32.DM_COLOR);
                    Marshal.WriteInt16(pDm, 92, targetDmColor);
                    NativeWin32.DocumentProperties(IntPtr.Zero, h, printerName, pDm, pDm, NativeWin32.DM_IN_BUFFER | NativeWin32.DM_OUT_BUFFER);
                    Marshal.WriteIntPtr(pPi9, pDm);
                    if (NativeWin32.SetPrinter(h, 9, pPi9, 0))
                    {
                        dmColorChanged = true;
                        return true;
                    }
                    return false;
                }
                finally
                {
                    Marshal.FreeHGlobal(pDm);
                    Marshal.FreeHGlobal(pPi9);
                }
            }
            catch { return false; }
            finally { NativeWin32.ClosePrinter(h); }
        }

        private static bool TryGetSetWmiPrinterColor(string printerName, bool wantColor, out bool origWmiColor, out bool wmiColorChanged, out bool knownOrig)
        {
            origWmiColor = false;
            wmiColorChanged = false;
            knownOrig = false;
            try
            {
                using (var mc = new ManagementClass("root/StandardCimv2", "MSFT_PrinterConfiguration", null))
                {
                    using (var getIn = mc.GetMethodParameters("GetByPrinterName"))
                    {
                        getIn["PrinterName"] = printerName;
                        using (var getOut = mc.InvokeMethod("GetByPrinterName", getIn, null))
                        {
                            var cfgObj = getOut?["cmdletOutput"] as ManagementBaseObject;
                            if (cfgObj != null && cfgObj["Color"] != null)
                            {
                                origWmiColor = Convert.ToBoolean(cfgObj["Color"]);
                                knownOrig = true;
                            }
                        }
                    }

                    if (!knownOrig || origWmiColor != wantColor)
                    {
                        using (var setIn = mc.GetMethodParameters("SetByPrinterName"))
                        {
                            setIn["PrinterName"] = printerName;
                            setIn["Color"] = wantColor;
                            mc.InvokeMethod("SetByPrinterName", setIn, null);
                        }
                        if (knownOrig) wmiColorChanged = (origWmiColor != wantColor);
                    }

                    using (var verifyIn = mc.GetMethodParameters("GetByPrinterName"))
                    {
                        verifyIn["PrinterName"] = printerName;
                        using (var verifyOut = mc.InvokeMethod("GetByPrinterName", verifyIn, null))
                        {
                            var afterObj = verifyOut?["cmdletOutput"] as ManagementBaseObject;
                            if (afterObj != null && afterObj["Color"] != null)
                            {
                                return Convert.ToBoolean(afterObj["Color"]) == wantColor;
                            }
                        }
                    }
                }
            }
            catch { }
            return false;
        }

        private static bool TrySetWmiPrinterColorOnly(string printerName, bool targetColor)
        {
            try
            {
                using (var mc = new ManagementClass("root/StandardCimv2", "MSFT_PrinterConfiguration", null))
                using (var setIn = mc.GetMethodParameters("SetByPrinterName"))
                {
                    setIn["PrinterName"] = printerName;
                    setIn["Color"] = targetColor;
                    mc.InvokeMethod("SetByPrinterName", setIn, null);
                    return true;
                }
            }
            catch { return false; }
        }

        private static int RunApplyDriverConfig(PrintOptions opts)
        {
            if (string.IsNullOrWhiteSpace(opts.Printer))
            {
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"INVALID_ARGUMENTS\",\"error\":\"--printer is required.\"}");
                return 2;
            }
            if (IsPrinterWorkOffline(opts.Printer))
            {
                Console.WriteLine("{\"ok\":true,\"blockedOffline\":true,\"changed\":false,\"existingJobs\":[],\"warnings\":[]}");
                return 0;
            }

            var existingIds = new List<int>();
            try { existingIds = ReadSpoolJobs(opts.Printer).Select(j => j.Id).ToList(); } catch { }

            var warnings = new List<string>();
            bool changed = false;
            bool ptColorApplied = false;
            string origXmlB64 = "";

            try
            {
                using (var srv = new LocalPrintServer())
                using (var queue = srv.GetPrintQueue(opts.Printer))
                {
                    var cap = queue.GetPrintCapabilities();
                    var ticket = queue.UserPrintTicket ?? queue.DefaultPrintTicket;
                    if (ticket != null)
                    {
                        using (var xmlStream = ticket.GetXmlStream())
                        {
                            origXmlB64 = Convert.ToBase64String(ReadAllStreamBytes(xmlStream));
                        }

                        var delta = new PrintTicket();

                        // 1. Duplexing (TwoSidedShortEdge / TwoSidedLongEdge / OneSided)
                        var targetDup = opts.Sides == "double_short" ? Duplexing.TwoSidedShortEdge
                            : ((opts.Sides == "double" || opts.Sides == "double_long") ? Duplexing.TwoSidedLongEdge : Duplexing.OneSided);
                        if (cap.DuplexingCapability.Contains(targetDup) && ticket.Duplexing != targetDup)
                        {
                            delta.Duplexing = targetDup;
                            changed = true;
                        }

                        // 2. Color / Monochrome (explicitly set both directions so Color <-> B&W always switches)
                        bool wantColor = opts.Color == "color" || opts.Color == "colour";
                        OutputColor? targetCol = null;
                        if (wantColor)
                        {
                            if (cap.OutputColorCapability.Contains(OutputColor.Color)) targetCol = OutputColor.Color;
                        }
                        else
                        {
                            if (cap.OutputColorCapability.Contains(OutputColor.Monochrome)) targetCol = OutputColor.Monochrome;
                            else if (cap.OutputColorCapability.Contains(OutputColor.Grayscale)) targetCol = OutputColor.Grayscale;
                        }
                        if (targetCol.HasValue)
                        {
                            if (ticket.OutputColor != targetCol.Value)
                            {
                                delta.OutputColor = targetCol.Value;
                                changed = true;
                            }
                            ptColorApplied = true;
                        }

                        // 3. Collation
                        var targetColl = opts.Collate ? Collation.Collated : Collation.Uncollated;
                        if (cap.CollationCapability.Contains(targetColl) && ticket.Collation != targetColl)
                        {
                            delta.Collation = targetColl;
                            changed = true;
                        }

                        // 4. PaperSize
                        string canonPaper = NormalizePaperToken(opts.Paper);
                        PageMediaSizeName? wantMediaName = canonPaper == "A3" ? PageMediaSizeName.ISOA3
                            : (canonPaper == "A4" ? PageMediaSizeName.ISOA4
                            : (canonPaper == "A5" ? PageMediaSizeName.ISOA5
                            : (canonPaper == "Letter" ? PageMediaSizeName.NorthAmericaLetter
                            : (canonPaper == "Legal" ? PageMediaSizeName.NorthAmericaLegal
                            : (canonPaper == "Tabloid" || canonPaper == "Ledger" ? PageMediaSizeName.NorthAmericaTabloid : (PageMediaSizeName?)null)))));
                        if (wantMediaName.HasValue)
                        {
                            var matchedMedia = cap.PageMediaSizeCapability.FirstOrDefault(m => m.PageMediaSizeName == wantMediaName.Value);
                            if (matchedMedia != null && ticket.PageMediaSize?.PageMediaSizeName != matchedMedia.PageMediaSizeName)
                            {
                                delta.PageMediaSize = matchedMedia;
                                changed = true;
                            }
                        }

                        // 5. Input Tray (if explicit non-auto tray specified)
                        string rawTray = (opts.Tray ?? "").Trim();
                        string rawTrayLow = rawTray.ToLowerInvariant();
                        if (!string.IsNullOrEmpty(rawTray) &&
                            rawTrayLow != "default" && rawTrayLow != "auto" && rawTrayLow != "automatic" &&
                            rawTrayLow != "auto select" && rawTrayLow != "automatically select" &&
                            rawTrayLow != "any" && rawTrayLow != "printer_auto")
                        {
                            foreach (InputBin bin in cap.InputBinCapability)
                            {
                                string bStr = bin.ToString();
                                if (bStr.Equals(rawTray, StringComparison.OrdinalIgnoreCase) ||
                                    rawTray.IndexOf(bStr, StringComparison.OrdinalIgnoreCase) >= 0)
                                {
                                    if (ticket.InputBin != bin)
                                    {
                                        delta.InputBin = bin;
                                        changed = true;
                                    }
                                    break;
                                }
                            }
                        }

                        if (changed)
                        {
                            var validated = queue.MergeAndValidatePrintTicket(ticket, delta);
                            queue.UserPrintTicket = validated.ValidatedPrintTicket;
                            queue.Commit();
                        }
                    }
                }
            }
            catch (Exception ex)
            {
                warnings.Add("Fast driver config note: " + ex.Message);
            }

            bool dmColorMatches = false;
            bool dmColorKnown = false;
            bool dmActualColor = false;
            bool dmColorChanged = false;
            short origDmColor = 0;
            bool wmiColorApplied = false;
            bool wmiColorChanged = false;
            bool origWmiColor = false;
            bool wmiColorKnown = false;
            bool wantColorFlag = opts.Color == "color" || opts.Color == "colour";

            try
            {
                var dmPsCheck = new PrinterSettings { PrinterName = opts.Printer };
                if (dmPsCheck.IsValid)
                {
                    dmActualColor = dmPsCheck.DefaultPageSettings.Color;
                    dmColorMatches = (dmActualColor == wantColorFlag);
                    dmColorKnown = true;
                }
            }
            catch { }

            if (!ptColorApplied || !dmColorMatches)
            {
                short targetDmColor = wantColorFlag ? NativeWin32.DMCOLOR_COLOR : NativeWin32.DMCOLOR_MONOCHROME;
                SetPrinterDevModeColor(opts.Printer, targetDmColor, out origDmColor, out dmColorChanged);
                wmiColorApplied = TryGetSetWmiPrinterColor(opts.Printer, wantColorFlag, out origWmiColor, out wmiColorChanged, out wmiColorKnown);
                try
                {
                    var dmPsAfter = new PrinterSettings { PrinterName = opts.Printer };
                    if (dmPsAfter.IsValid)
                    {
                        dmActualColor = dmPsAfter.DefaultPageSettings.Color;
                        dmColorMatches = (dmActualColor == wantColorFlag);
                        dmColorKnown = true;
                    }
                }
                catch { }
            }

            bool effectiveColorApplied = ptColorApplied || wmiColorApplied;

            Console.WriteLine("{"
                + "\"ok\":true"
                + ",\"blockedOffline\":false"
                + ",\"changed\":" + (changed ? "true" : "false")
                + ",\"color_applied\":" + (effectiveColorApplied ? "true" : "false")
                + ",\"wmi_color_applied\":" + (wmiColorApplied ? "true" : "false")
                + ",\"wmi_color_changed\":" + (wmiColorChanged ? "true" : "false")
                + ",\"orig_wmi_color\":" + (wmiColorKnown ? (origWmiColor ? "true" : "false") : "null")
                + ",\"dm_color_changed\":" + (dmColorChanged ? "true" : "false")
                + ",\"orig_dm_color\":" + origDmColor
                + ",\"dm_color_matches\":" + (dmColorMatches ? "true" : "false")
                + ",\"dm_color_known\":" + (dmColorKnown ? "true" : "false")
                + ",\"dm_actual_color\":" + (dmActualColor ? "true" : "false")
                + ",\"origXmlB64\":" + JsonHelper.Esc(origXmlB64)
                + ",\"existingJobs\":[" + string.Join(",", existingIds) + "]"
                + ",\"warnings\":[" + string.Join(",", warnings.Select(JsonHelper.Esc)) + "]"
                + "}");
            return 0;
        }

        private static int RunRestoreDriverConfig(PrintOptions opts)
        {
            bool hasXml = !string.IsNullOrWhiteSpace(opts.OrigXmlB64);
            bool hasDm = opts.OrigDmColor == NativeWin32.DMCOLOR_MONOCHROME || opts.OrigDmColor == NativeWin32.DMCOLOR_COLOR;
            bool hasWmi = opts.OrigWmiColor == "true" || opts.OrigWmiColor == "false";
            if (string.IsNullOrWhiteSpace(opts.Printer) || (!hasXml && !hasDm && !hasWmi))
            {
                Console.WriteLine("{\"ok\":true,\"restored\":false}");
                return 0;
            }
            bool restoredAny = false;
            try
            {
                if (hasXml)
                {
                    byte[] origBytes = Convert.FromBase64String(opts.OrigXmlB64);
                    using (var srv = new LocalPrintServer())
                    using (var queue = srv.GetPrintQueue(opts.Printer))
                    using (var ms = new MemoryStream(origBytes))
                    {
                        queue.UserPrintTicket = new PrintTicket(ms);
                        queue.Commit();
                    }
                    restoredAny = true;
                }
                if (hasDm)
                {
                    short dummyOrig;
                    bool dummyChanged;
                    if (SetPrinterDevModeColor(opts.Printer, opts.OrigDmColor, out dummyOrig, out dummyChanged))
                    {
                        restoredAny = true;
                    }
                }
                if (hasWmi)
                {
                    if (TrySetWmiPrinterColorOnly(opts.Printer, opts.OrigWmiColor == "true"))
                    {
                        restoredAny = true;
                    }
                }
                Console.WriteLine("{\"ok\":true,\"restored\":" + (restoredAny ? "true" : "false") + "}");
            }
            catch (Exception ex)
            {
                Console.WriteLine("{\"ok\":false,\"restored\":false,\"error\":" + JsonHelper.Esc(ex.Message) + "}");
            }
            return 0;
        }

        private static int RunFindAndPollJob(PrintOptions opts)
        {
            if (string.IsNullOrWhiteSpace(opts.Printer) || string.IsNullOrWhiteSpace(opts.Document))
            {
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"INVALID_ARGUMENTS\",\"error\":\"--printer and --document are required.\"}");
                return 2;
            }
            int totalMs = Math.Max(200, Math.Min(60000, opts.TimeoutMs));
            DateTime deadline = DateTime.UtcNow.AddMilliseconds(totalMs);
            DateTime findDeadline = DateTime.UtcNow.AddMilliseconds(Math.Min(totalMs, 600));
            int? jobId = null;

            while (DateTime.UtcNow < findDeadline)
            {
                try
                {
                    var found = ReadSpoolJobs(opts.Printer)
                        .Where(item => string.Equals(item.Document, opts.Document, StringComparison.OrdinalIgnoreCase))
                        .OrderByDescending(item => item.Id)
                        .FirstOrDefault();
                    if (found != null)
                    {
                        jobId = found.Id;
                        string s = SpoolState(found.Status);
                        if (s == "printed" || s == "error" || s == "deleted")
                        {
                            Console.WriteLine("{\"ok\":true,\"job_id\":" + found.Id + ",\"state\":" + JsonHelper.Esc(s) + "}");
                            return 0;
                        }
                        break;
                    }
                }
                catch { break; }
                Thread.Sleep(120);
            }

            if (!jobId.HasValue)
            {
                Console.WriteLine("{\"ok\":true,\"job_id\":null,\"state\":\"not_found\"}");
                return 0;
            }

            string lastState = "spooling";
            while (DateTime.UtcNow < deadline)
            {
                try
                {
                    var job = ReadSpoolJobs(opts.Printer).FirstOrDefault(item => item.Id == jobId.Value);
                    if (job == null)
                    {
                        Console.WriteLine("{\"ok\":true,\"job_id\":" + jobId.Value + ",\"state\":\"not_found\"}");
                        return 0;
                    }
                    lastState = SpoolState(job.Status);
                    if (lastState == "printed" || lastState == "error" || lastState == "deleted")
                    {
                        Console.WriteLine("{\"ok\":true,\"job_id\":" + jobId.Value + ",\"state\":" + JsonHelper.Esc(lastState) + "}");
                        return 0;
                    }
                }
                catch { break; }
                Thread.Sleep(150);
            }

            Console.WriteLine("{\"ok\":true,\"job_id\":" + jobId.Value + ",\"state\":" + JsonHelper.Esc(lastState) + "}");
            return 0;
        }

        private static byte[] ZlibCompress(byte[] raw)
        {
            uint s1 = 1, s2 = 0;
            for (int i = 0; i < raw.Length; i++)
            {
                s1 += raw[i];
                if (s1 >= 65521) s1 %= 65521;
                s2 += s1;
                if (s2 >= 65521) s2 %= 65521;
            }
            uint adler = (s2 << 16) | s1;

            using (var ms = new MemoryStream(raw.Length / 4 + 64))
            {
                ms.WriteByte(0x78);
                ms.WriteByte(0x9C);
                using (var ds = new DeflateStream(ms, CompressionLevel.Fastest, true))
                {
                    ds.Write(raw, 0, raw.Length);
                }
                ms.WriteByte((byte)((adler >> 24) & 0xFF));
                ms.WriteByte((byte)((adler >> 16) & 0xFF));
                ms.WriteByte((byte)((adler >> 8) & 0xFF));
                ms.WriteByte((byte)(adler & 0xFF));
                return ms.ToArray();
            }
        }

        private static int RunPdfToGray(PrintOptions opts)
        {
            if (string.IsNullOrWhiteSpace(opts.File) || !File.Exists(opts.File) || string.IsNullOrWhiteSpace(opts.OutputFile))
            {
                Console.Error.WriteLine("{\"ok\":false,\"code\":\"INVALID_ARGUMENTS\",\"error\":\"--file and --output-file are required.\"}");
                return 2;
            }

            string fullIn = Path.GetFullPath(opts.File);
            string fullOut = Path.GetFullPath(opts.OutputFile);
            byte[] pdfBytes;
            using (var inputFs = new FileStream(fullIn, FileMode.Open, FileAccess.Read, FileShare.ReadWrite))
            using (var copyMs = new MemoryStream())
            {
                inputFs.CopyTo(copyMs);
                pdfBytes = copyMs.ToArray();
            }
            PdfDocument pdfDoc;
            using (var memRas = new InMemoryRandomAccessStream())
            {
                using (var writer = new DataWriter(memRas.GetOutputStreamAt(0)))
                {
                    writer.WriteBytes(pdfBytes);
                    WaitWinRtOp(writer.StoreAsync());
                    WaitWinRtOp(writer.FlushAsync());
                    writer.DetachStream();
                }
                memRas.Seek(0);
                pdfDoc = WaitWinRtOp(PdfDocument.LoadFromStreamAsync(memRas));
            }
            uint pageCount = pdfDoc.PageCount;
            if (pageCount == 0) throw new InvalidOperationException("PDF contains 0 pages.");

            int targetDpi = opts.GrayDpi > 0 ? opts.GrayDpi : (pageCount > 25 ? 120 : (pageCount > 10 ? 150 : 200));
            var outMs = new MemoryStream(1024 * 64);
            var offsets = new List<long>();

            Action<string> writeAscii = s =>
            {
                byte[] b = Encoding.ASCII.GetBytes(s);
                outMs.Write(b, 0, b.Length);
            };
            Func<int> startObj = () =>
            {
                offsets.Add(outMs.Position);
                int id = offsets.Count;
                writeAscii(id.ToString(CultureInfo.InvariantCulture) + " 0 obj\n");
                return id;
            };
            Action endObj = () => writeAscii("\nendobj\n");

            writeAscii("%PDF-1.4\n");
            outMs.Write(new byte[] { 0x25, 0xE2, 0xE3, 0xCF, 0xD3, 0x0A }, 0, 6);
            // Reserve IDs: 1 = Catalog, 2 = Pages; will append placeholders and rebuild or lay out page IDs cleanly
            // Even cleaner: render pages into (imgId, contentId, pageId) after precomputing page object IDs 3,6,9...
            var pageObjIds = new List<int>();
            for (int idx = 0; idx < (int)pageCount; idx++)
                pageObjIds.Add(3 + idx * 3);

            // Object 1: Catalog
            startObj();
            writeAscii("<< /Type /Catalog /Pages 2 0 R >>");
            endObj();

            // Object 2: Pages
            startObj();
            writeAscii("<< /Type /Pages /Count " + pageCount.ToString(CultureInfo.InvariantCulture) + " /Kids [");
            for (int i = 0; i < pageObjIds.Count; i++)
            {
                if (i > 0) writeAscii(" ");
                writeAscii(pageObjIds[i].ToString(CultureInfo.InvariantCulture) + " 0 R");
            }
            writeAscii("] >>");
            endObj();

            for (uint pageIdx = 0; pageIdx < pageCount; pageIdx++)
            {
                using (PdfPage page = pdfDoc.GetPage(pageIdx))
                {
                    double wPt = page.Size.Width * 72.0 / 96.0;
                    double hPt = page.Size.Height * 72.0 / 96.0;
                    uint renderW = Math.Max(1u, (uint)Math.Round(wPt * targetDpi / 72.0));
                    uint renderH = Math.Max(1u, (uint)Math.Round(hPt * targetDpi / 72.0));

                    byte[] compressedGray;
                    int imgW, imgH;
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
                        using (var msImg = new MemoryStream(imgBytes))
                        using (var rawBmp = new Bitmap(msImg))
                        {
                            Bitmap bmp24 = rawBmp.PixelFormat == PixelFormat.Format24bppRgb
                                ? rawBmp
                                : rawBmp.Clone(new Rectangle(0, 0, rawBmp.Width, rawBmp.Height), PixelFormat.Format24bppRgb);
                            try
                            {
                                imgW = bmp24.Width;
                                imgH = bmp24.Height;
                                var bmpData = bmp24.LockBits(new Rectangle(0, 0, imgW, imgH), ImageLockMode.ReadOnly, PixelFormat.Format24bppRgb);
                                try
                                {
                                    int stride = Math.Abs(bmpData.Stride);
                                    byte[] rgbBuf = new byte[stride * imgH];
                                    Marshal.Copy(bmpData.Scan0, rgbBuf, 0, rgbBuf.Length);
                                    byte[] grayBuf = new byte[imgW * imgH];
                                    int dst = 0;
                                    for (int y = 0; y < imgH; y++)
                                    {
                                        int row = y * stride;
                                        for (int x = 0; x < imgW; x++)
                                        {
                                            int p = row + x * 3;
                                            int b = rgbBuf[p];
                                            int g = rgbBuf[p + 1];
                                            int r = rgbBuf[p + 2];
                                            grayBuf[dst++] = (byte)((77 * r + 150 * g + 29 * b) >> 8);
                                        }
                                    }
                                    compressedGray = ZlibCompress(grayBuf);
                                }
                                finally { bmp24.UnlockBits(bmpData); }
                            }
                            finally
                            {
                                if (!ReferenceEquals(bmp24, rawBmp)) bmp24.Dispose();
                            }
                        }
                    }

                    int pId = startObj(); // Page = 3 + pageIdx*3
                    int imId = pId + 1;
                    int csId = pId + 2;
                    string wStr = wPt.ToString("0.###", CultureInfo.InvariantCulture);
                    string hStr = hPt.ToString("0.###", CultureInfo.InvariantCulture);

                    writeAscii("<< /Type /Page /Parent 2 0 R /MediaBox [0 0 " + wStr + " " + hStr + "] /Resources << /XObject << /Im0 " + imId.ToString(CultureInfo.InvariantCulture) + " 0 R >> >> /Contents " + csId.ToString(CultureInfo.InvariantCulture) + " 0 R >>");
                    endObj();

                    startObj(); // Image XObject
                    writeAscii("<< /Type /XObject /Subtype /Image /Width " + imgW.ToString(CultureInfo.InvariantCulture) + " /Height " + imgH.ToString(CultureInfo.InvariantCulture) + " /ColorSpace /DeviceGray /BitsPerComponent 8 /Filter /FlateDecode /Length " + compressedGray.Length.ToString(CultureInfo.InvariantCulture) + " >>\nstream\n");
                    outMs.Write(compressedGray, 0, compressedGray.Length);
                    writeAscii("\nendstream");
                    endObj();

                    string contentStr = "q\n" + wStr + " 0 0 " + hStr + " 0 0 cm\n/Im0 Do\nQ\n";
                    byte[] contentBytes = Encoding.ASCII.GetBytes(contentStr);
                    startObj(); // Page contents
                    writeAscii("<< /Length " + contentBytes.Length.ToString(CultureInfo.InvariantCulture) + " >>\nstream\n");
                    outMs.Write(contentBytes, 0, contentBytes.Length);
                    writeAscii("endstream");
                    endObj();
                }
            }

            long xrefPos = outMs.Position;
            writeAscii("xref\n0 " + (offsets.Count + 1).ToString(CultureInfo.InvariantCulture) + "\n");
            writeAscii("0000000000 65535 f \n");
            for (int i = 0; i < offsets.Count; i++)
            {
                writeAscii(offsets[i].ToString("0000000000", CultureInfo.InvariantCulture) + " 00000 n \n");
            }
            writeAscii("trailer\n<< /Size " + (offsets.Count + 1).ToString(CultureInfo.InvariantCulture) + " /Root 1 0 R >>\nstartxref\n" + xrefPos.ToString(CultureInfo.InvariantCulture) + "\n%%EOF\n");

            File.WriteAllBytes(fullOut, outMs.ToArray());
            Console.WriteLine("{\"ok\":true,\"pages\":" + pageCount + ",\"dpi\":" + targetDpi + ",\"output_file\":" + JsonHelper.Esc(fullOut) + "}");
            return 0;
        }
    }
}
