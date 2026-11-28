using System;
using System.Collections.Generic;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Drawing.Printing;
using System.IO;
using System.Linq;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using Windows.Data.Pdf;
using Windows.Foundation;
using Windows.Storage;
using Windows.Storage.Streams;

namespace PrintNestNative
{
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

        [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
        public static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);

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

        [DllImport("kernel32.dll")]
        public static extern IntPtr GlobalLock(IntPtr hMem);

        [DllImport("kernel32.dll")]
        public static extern bool GlobalUnlock(IntPtr hMem);

        [DllImport("kernel32.dll")]
        public static extern IntPtr GlobalFree(IntPtr hMem);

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
        public double ScalePercent = 100.0;
        public bool Collate = true;
        public int Dpi = 300;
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
                if (opts.Command == "print")
                {
                    return RunPrint(opts);
                }
                Console.Error.WriteLine("{\"ok\":false,\"error\":\"Usage: PrintNestPrinter.exe --self-test | --list-printers | --print --printer NAME --file PDF [options]\"}");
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
                    case "--print": opts.Command = "print"; break;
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
            Console.WriteLine("{\"ok\":" + (winrtPdf ? "true" : "false") + ",\"winrt_pdf\":" + (winrtPdf ? "true" : "false") + ",\"printers_count\":" + count + "}");
            return winrtPdf ? 0 : 1;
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
            bool wantLandscape = opts.Orientation == "landscape";
            bool wantColor = opts.Color == "color" || opts.Color == "colour";
            short targetDuplex = NativeWin32.DMDUP_SIMPLEX;
            if (opts.Sides == "double_short") targetDuplex = NativeWin32.DMDUP_HORIZONTAL;
            else if (opts.Sides == "double" || opts.Sides == "double_long") targetDuplex = NativeWin32.DMDUP_VERTICAL;

            // 1. Configure standard PrinterSettings + DefaultPageSettings
            ps.Copies = (short)Math.Max(1, Math.Min(ps.MaximumCopies > 0 ? ps.MaximumCopies : 999, driverCopies));
            ps.Collate = opts.Collate;
            if (ps.CanDuplex)
            {
                ps.Duplex = targetDuplex == NativeWin32.DMDUP_HORIZONTAL ? Duplex.Horizontal
                          : (targetDuplex == NativeWin32.DMDUP_VERTICAL ? Duplex.Vertical : Duplex.Simplex);
            }
            else if (targetDuplex != NativeWin32.DMDUP_SIMPLEX)
            {
                throw new InvalidOperationException("Selected printer \"" + opts.Printer + "\" does not support duplex printing.");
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
                    ps.DefaultPageSettings.PaperSource = matchedTray;
                }
                else
                {
                    warnings.Add("Requested tray \"" + trayQ + "\" not found on driver; using printer default tray.");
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
                        NativeWin32.DocumentProperties(
                            IntPtr.Zero,
                            hPrinter,
                            opts.Printer,
                            pDevMode,
                            pDevMode,
                            NativeWin32.DM_IN_BUFFER | NativeWin32.DM_OUT_BUFFER);
                    }
                }
                finally
                {
                    NativeWin32.GlobalUnlock(hDevMode);
                }
                ps.SetHdevmode(hDevMode);
                ps.DefaultPageSettings.SetHdevmode(hDevMode);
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

            for (int loopIdx = 0; loopIdx < loopCount; loopIdx++)
            {
                uint currentIndex = 0;
                var printDoc = new PrintDocument();
                printDoc.PrintController = new StandardPrintController();
                printDoc.DocumentName = Path.GetFileNameWithoutExtension(fullPath);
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
                    qe.PageSettings.Landscape = opts.Orientation == "landscape";
                    if (printDoc.DefaultPageSettings.PaperSize != null)
                        qe.PageSettings.PaperSize = printDoc.DefaultPageSettings.PaperSize;
                    if (printDoc.DefaultPageSettings.PaperSource != null)
                        qe.PageSettings.PaperSource = printDoc.DefaultPageSettings.PaperSource;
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
                + ",\"warnings\":[" + string.Join(",", allWarnings.Select(JsonHelper.Esc)) + "]"
                + "}");
            return 0;
        }
    }
}
