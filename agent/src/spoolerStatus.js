const JOB_STATUS_ERROR = 0x00000002 | 0x00000020 | 0x00000040 | 0x00000200 | 0x00000400;

export function mapSpoolerStatus(rawStatus) {
  const status = Number(rawStatus) >>> 0;
  if ((status & 0x00000080) !== 0 || (status & 0x00001000) !== 0) return 'printed';
  if ((status & 0x00000100) !== 0 || (status & 0x00000004) !== 0) return 'deleted';
  if ((status & JOB_STATUS_ERROR) !== 0) return 'error';
  if ((status & (0x00000008 | 0x00000010)) !== 0) return 'spooling';
  return 'queued';
}

export function readSpoolerState(job = {}) {
  return Number.isFinite(Number(job.raw_status)) ? mapSpoolerStatus(job.raw_status) : String(job.state || 'unknown');
}
