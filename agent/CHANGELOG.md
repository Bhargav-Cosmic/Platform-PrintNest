# PrintNest Agent Changelog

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
