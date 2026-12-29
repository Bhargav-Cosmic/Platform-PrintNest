# PrintNest Agent Changelog

## 1.3.22

- Kept exact `1.3.21` print settings, `/DeviceGray` conversion, orientation, duplex, and Xerox routing logic while speeding up execution:
- Added in-process Win32 `DocumentProperties`/`SetPrinter(Level 9)` `dmColor` switching and WMI `MSFT_PrinterConfiguration` (`SetByPrinterName` / `GetByPrinterName`) color configuration + unified single-call restoration inside `PrintNestPrinter.exe`, eliminating duplicate slow `powershell.exe Set-PrintConfiguration` child-process launches per job.
- Skipped no-op `--restore-driver-config` child invocations when driver configuration already matched the target job settings.
- Cached Ghostscript binary path lookup across print jobs in `printEngine.js`.
- Parallelized multi-device print dispatch across distinct physical printers (e.g., Printer + High-Speed Xerox simultaneously) while preserving strict sequential file order per device.
- Fixed stuck "Processing & Printing..." and blocked subsequent jobs: prevented duplicate 180s `--pdf-to-gray` retries, isolated normal-mode `SumatraPDF` runs with per-job `-appdata`, capped mutex release wait (`3s`), cleared stale `printer.is_busy` snapshots when queues finish/have 0 active jobs, serialized `agent:job_update` on the server, and added reconnect completion re-sync.

## 1.3.21

- Fixed `RunApplyDriverConfig` in `PrintNestPrinter.cs` to report `dm_color_matches` / `dm_color_known` / `dm_actual_color` alongside PrintTicket `color_applied`, so `applyDriverConfig()` enforces `Set-PrintConfiguration -Color` whenever `DEVMODE` (`Config.Color`) disagrees in either B&W or Color direction (for V4 drivers like Epson ESC/P-R and Xerox universal drivers that decouple PrintTicket from DEVMODE).
- Updated `RunPrint` in `PrintNestPrinter.cs` to use stream-based `FileStream` + `InMemoryRandomAccessStream` + `PdfDocument.LoadFromStreamAsync` instead of `StorageFile.GetFileFromPathAsync`, fixing fallback native B&W printing on paths with spaces or hidden sessions.
- Raised `convertPdfToGrayscaleNative` default timeout to 180s to prevent multi-page PDFs from timing out back to RGB, and removed `savedDriverConfig.colorApplied !== true` skip in `executeSumatraPrint` so V4 drivers always receive `/DeviceGray` PDF bytes for B&W and Xerox jobs.
- Normalized per-file Xerox settings on the server (`/api/orders`, `/api/jobs`) to enforce `color: 'bw'` and `color_mode: 'bw'` consistently on both `order.files[].settings` and `order.print_config`.

## 1.3.20

- Rolled `PrintNestPrinter.cs` and `PrintNestPrinter.csproj` back to the `032b90d` baseline (removing `System.Management` and extra Win32 P/Invoke dependencies) while keeping `https://printtme.in` URL migration and HTTP `301/302` download redirect support.
- Replaced `StorageFile.GetFileFromPathAsync` in `RunPdfToGray` with `FileStream(..., FileShare.ReadWrite)` + `InMemoryRandomAccessStream` + `DataWriter` + `PdfDocument.LoadFromStreamAsync` and added finite `WaitWinRtOp` timeouts to prevent silent 45s hangs on paths with spaces or hidden launcher sessions.
- Kept `Set-PrintConfiguration -Color` fallback in `applyDriverConfig()` when `PrintTicket.OutputColor` is not supported (e.g., Epson V4 / Xerox), added `killed`/`signal`/`exitCode` diagnostics to `runPrinterHelperJson`, restored `spoolerTimeoutMs` default to `1200` ms, and removed the blocking `GRAYSCALE_FAILED` abort so B&W falls back cleanly to driver monochrome settings.

## 1.3.19

- Enforced strict B&W `/DeviceGray` conversion in `printPdfWithSettings`: tries Ghostscript first in its own `try/catch`, falls back to native `PrintNestPrinter.exe --pdf-to-gray`, logs converter status/errors, and throws `GRAYSCALE_FAILED` (`submitted: false`) on Windows colour-capable non-virtual printers rather than sending the original colour PDF.
- Added B&W native CIM/DEVMODE color switching (`MSFT_PrinterConfiguration`) so hardware color/monochrome settings switch accurately between Color and B&W jobs.

## 1.3.0

- Added mutually exclusive normal and interactive Sumatra UI Automation print modes to the paired Node.js agent.
- Added server-driven shop execution-mode selection and agent capability/status reporting.
- Hardened the interactive print flow with desktop, target process, printer, dialog, and Print-control verification.
- Added cross-process print execution exclusion and single-instance coordination.
- Improved job progress and Windows spooler status reporting.
