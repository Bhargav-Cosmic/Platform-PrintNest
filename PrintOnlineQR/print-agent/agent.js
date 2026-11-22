const fs = require("fs");
const path = require("path");
const axios = require("axios");
require("dotenv").config();

const {
  printPdf,
  getPrinters,
} = require("./printer");

// ============================================================
// CONFIG
// ============================================================

const SERVER_URL =
  process.env.SERVER_URL ||
  "http://localhost:5000";

const SHOP_ID =
  process.env.SHOP_ID ||
  "SHOP001";

const AGENT_ID =
  process.env.AGENT_ID ||
  "SHOP001-PRINTER-PC";

const PRINT_AGENT_TOKEN =
  process.env.PRINT_AGENT_TOKEN ||
  "CHANGE_THIS_AGENT_TOKEN";

const PRINTER_NAME =
  process.env.PRINTER_NAME ||
  "";

const POLL_INTERVAL =
  Number(
    process.env.POLL_INTERVAL || 3000
  );

const DOWNLOAD_DIR =
  path.join(
    __dirname,
    "downloads"
  );

// ============================================================
// CREATE DOWNLOAD DIRECTORY
// ============================================================

if (!fs.existsSync(DOWNLOAD_DIR)) {
  fs.mkdirSync(
    DOWNLOAD_DIR,
    {
      recursive: true,
    }
  );
}

// ============================================================
// AXIOS
// ============================================================

const api = axios.create({
  baseURL: SERVER_URL,

  headers: {
    Authorization:
      `Bearer ${PRINT_AGENT_TOKEN}`,
  },

  timeout: 30000,
});

// ============================================================
// CHECK PRINTER
// ============================================================

async function checkPrinter() {

  console.log(
    "\nChecking Windows printers..."
  );

  try {

    const printers =
      await getPrinters();

    if (printers.length === 0) {

      console.log(
        "No Windows printers found."
      );

      return false;
    }

    printers.forEach(
      (printer) => {
        console.log(
          `  - ${printer}`
        );
      }
    );

    if (!PRINTER_NAME) {

      console.log(
        "\nPRINTER_NAME is not configured."
      );

      return false;
    }

    if (
      !printers.includes(
        PRINTER_NAME
      )
    ) {

      console.log(
        `\nConfigured printer "${PRINTER_NAME}" was not found.`
      );

      return false;
    }

    console.log(
      `\nPrinter ready: ${PRINTER_NAME}`
    );

    return true;

  } catch (error) {

    console.error(
      "Printer detection error:",
      error.message
    );

    return false;
  }
}

// ============================================================
// DOWNLOAD FILE
// ============================================================

async function downloadFile(
  jobId,
  file
) {

  const outputPath =
    path.join(
      DOWNLOAD_DIR,
      file.storedName
    );

  console.log(
    `Downloading: ${file.originalName}`
  );

  const response =
    await api.get(
      `/api/agent/jobs/${encodeURIComponent(
        jobId
      )}/files/${encodeURIComponent(
        file.storedName
      )}`,
      {
        responseType: "arraybuffer",
      }
    );

  fs.writeFileSync(
    outputPath,
    response.data
  );

  return outputPath;
}

// ============================================================
// BUILD PRINT SETTINGS
// ============================================================

function getFileSettings(file) {

  return {

    copies:
      Number(
        file.copies || 1
      ),

    color:
      file.color ||
      "bw",

    duplex:
      file.duplex === true,

    paperSize:
      file.paperSize ||
      "A4",

    orientation:
      file.orientation ||
      "portrait",

  };
}

// ============================================================
// PRINT ONE FILE
// ============================================================

async function printFile(
  job,
  file
) {

  const filePath =
    await downloadFile(
      job.jobId,
      file
    );

  const settings =
    getFileSettings(
      file
    );

  console.log(
    "\nPrinting file..."
  );

  console.log(
    "Original:",
    file.originalName
  );

  console.log(
    "Pages:",
    file.pages
  );

  console.log(
    "Settings:",
    settings
  );

  await printPdf({

    filePath,

    printerName:
      PRINTER_NAME,

    settings,

  });

  console.log(
    `Printed successfully: ${file.originalName}`
  );

  // ----------------------------------------------------------
  // Delete local downloaded file
  // ----------------------------------------------------------

  try {

    fs.unlinkSync(
      filePath
    );

  } catch (error) {

    console.log(
      "Could not delete downloaded file:",
      error.message
    );

  }
}

// ============================================================
// GET NEXT JOB
// ============================================================

async function getNextJob() {

  try {

    const response =
      await api.get(
        "/api/agent/jobs/next",
        {
          params: {
            shopId:
              SHOP_ID,

            agentId:
              AGENT_ID,
          },
        }
      );

    if (
      !response.data.success
    ) {

      console.log(
        "Agent API error:",
        response.data
      );

      return null;
    }

    return response.data.job;

  } catch (error) {

    if (
      error.response
    ) {

      console.error(
        "Agent next-job ERROR:",
        error.response.status,
        error.response.data
      );

    } else {

      console.error(
        "Agent next-job ERROR:",
        error.message
      );

    }

    return null;
  }
}

// ============================================================
// COMPLETE JOB
// ============================================================

async function completeJob(
  jobId
) {

  try {

    const response =
      await api.post(
        `/api/agent/jobs/${encodeURIComponent(
          jobId
        )}/complete`,
        {
          agentId:
            AGENT_ID,
        }
      );

    console.log(
      response.data.message
    );

  } catch (error) {

    console.error(
      "Unable to complete job:",
      error.response?.data ||
      error.message
    );

  }
}

// ============================================================
// FAIL JOB
// ============================================================

async function failJob(
  jobId,
  errorMessage
) {

  try {

    await api.post(
      `/api/agent/jobs/${encodeURIComponent(
        jobId
      )}/failed`,
      {
        agentId:
          AGENT_ID,

        error:
          errorMessage,
      }
    );

    console.log(
      "Failure reported to server."
    );

  } catch (error) {

    console.error(
      "Unable to report failed job:",
      error.response?.data ||
      error.message
    );

  }
}

// ============================================================
// PROCESS JOB
// ============================================================

async function processJob(
  job
) {

  console.log(
    "\n======================================"
  );

  console.log(
    `JOB: ${job.jobId}`
  );

  console.log(
    `QUEUE: #${job.queueNumber}`
  );

  console.log(
    `FILES: ${job.files.length}`
  );

  console.log(
    "======================================"
  );

  try {

    for (
      const file of job.files
    ) {

      await printFile(
        job,
        file
      );

    }

    await completeJob(
      job.jobId
    );

    console.log(
      `JOB ${job.jobId} COMPLETED`
    );

  } catch (error) {

    console.error(
      `JOB ${job.jobId} FAILED:`,
      error.message
    );

    await failJob(
      job.jobId,
      error.message
    );

  }
}

// ============================================================
// MAIN LOOP
// ============================================================

let processing = false;

async function poll() {

  if (processing) {
    return;
  }

  processing = true;

  try {

    const job =
      await getNextJob();

    if (!job) {

      console.log(
        `[${new Date().toLocaleTimeString()}] Queue empty.`
      );

      return;
    }

    await processJob(
      job
    );

  } finally {

    processing = false;

  }
}

// ============================================================
// START
// ============================================================

async function start() {

  console.log(
    "======================================"
  );

  console.log(
    "PRINTQR LOCAL PRINT AGENT"
  );

  console.log(
    "======================================"
  );

  console.log(
    `Server: ${SERVER_URL}`
  );

  console.log(
    `Shop: ${SHOP_ID}`
  );

  console.log(
    `Agent: ${AGENT_ID}`
  );

  console.log(
    `Printer: ${
      PRINTER_NAME ||
      "NOT CONFIGURED"
    }`
  );

  console.log(
    `Poll interval: ${POLL_INTERVAL} ms`
  );

  console.log(
    "======================================"
  );

  const printerReady =
    await checkPrinter();

  if (!printerReady) {

    console.log(
      "\nAgent will continue running, but printing cannot start until the printer is configured."
    );

  }

  console.log(
    "\nAgent started."
  );

  await poll();

  setInterval(
    poll,
    POLL_INTERVAL
  );
}

start();