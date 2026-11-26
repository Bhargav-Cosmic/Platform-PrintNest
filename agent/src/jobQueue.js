import fs from 'fs';
import path from 'path';

const ACTIVE_STATUSES = new Set(['pending', 'queued', 'downloading', 'validating', 'printing', 'processing', 'submitted', 'waiting_approval']);
const TERMINAL_STATUSES = new Set(['completed', 'failed']);
const VALID_STATUSES = new Set([...ACTIVE_STATUSES, ...TERMINAL_STATUSES, 'uncertain', 'needs_attention']);

/** Durable queue with explicit uncertainty recovery to avoid automatic duplicate output after a crash. */
export class DurableJobQueue {
  constructor(options = {}) {
    this.storagePath = options.storagePath || path.join(process.cwd(), 'cache', 'job-queue.json');
    this.maxHistory = options.maxHistory || 200;
    this.maxRetries = options.maxRetries ?? 3;
    this.jobs = new Map();
    this.loadFromDisk();
  }

  loadFromDisk() {
    try {
      if (!fs.existsSync(this.storagePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.storagePath, 'utf8'));
      if (!Array.isArray(parsed)) return;
      let recovered = false;
      for (const item of parsed) {
        if (!item?.job_id) continue;
        const job = { ...item };
        if (['processing', 'printing', 'submitted'].includes(job.status)) {
          job.status = 'uncertain';
          job.error_message ||= 'Agent restarted while this job may have reached the printer. Confirm output before retrying.';
          job.recovered_at = new Date().toISOString();
          recovered = true;
        } else if (['downloading', 'validating', 'preparing'].includes(job.status)) {
          // Interrupted prior to SumatraPDF execution: mark needs_attention so operator/agent refreshes grants safely without blind assumptions.
          job.status = 'needs_attention';
          job.error_message ||= 'Agent restarted during document download/validation before printing.';
          job.recovered_at = new Date().toISOString();
          recovered = true;
        } else if (['ready', 'completed'].includes(job.status)) {
          // Older agents marked jobs ready after Sumatra exited, which does not prove output.
          job.status = 'uncertain';
          job.error_message ||= 'A previous agent recorded submission without confirming spooler completion. Review output before retrying.';
          recovered = true;
        } else if (job.status === 'received') {
          job.status = 'pending';
          recovered = true;
        } else if (!VALID_STATUSES.has(job.status)) {
          job.status = 'pending';
          recovered = true;
        }
        job.retry_count = Number(job.retry_count) || 0;
        job.attempt_count = Number(job.attempt_count) || 0;
        this.jobs.set(job.job_id, job);
      }
      if (recovered) this.saveToDisk();
    } catch (err) {
      console.warn('[JobQueue] Could not load persisted job queue:', err.message);
    }
  }

  saveToDisk() {
    try {
      const dir = path.dirname(this.storagePath);
      fs.mkdirSync(dir, { recursive: true });
      const tempPath = `${this.storagePath}.tmp`;
      fs.writeFileSync(tempPath, JSON.stringify([...this.jobs.values()], null, 2), 'utf8');
      fs.renameSync(tempPath, this.storagePath);
    } catch (err) {
      console.error('[JobQueue] Failed to persist job queue:', err.message);
    }
  }

  hasJob(jobId) { return Boolean(jobId && this.jobs.has(jobId)); }

  enqueue(job) {
    if (!job || typeof job.job_id !== 'string' || !job.job_id.trim()) throw new Error('Cannot enqueue job without a valid job_id.');
    if (this.jobs.has(job.job_id)) return false;
    this.jobs.set(job.job_id, {
      ...job,
      enqueued_at: new Date().toISOString(),
      status: 'pending',
      retry_count: 0,
      attempt_count: 0
    });
    this.trimHistory();
    this.saveToDisk();
    return true;
  }

  updateStatus(jobId, status, details = {}) {
    const job = this.jobs.get(jobId);
    if (!job) return false;
    if (!VALID_STATUSES.has(status)) throw new Error(`Invalid local print job status "${status}".`);
    job.status = status;
    job.updated_at = new Date().toISOString();
    Object.assign(job, details);
    this.trimHistory();
    this.saveToDisk();
    return true;
  }

  claim(jobId) {
    const job = this.jobs.get(jobId);
    if (!job || job.status !== 'pending') return false;
    job.status = 'processing';
    job.attempt_count = (Number(job.attempt_count) || 0) + 1;
    job.updated_at = new Date().toISOString();
    this.saveToDisk();
    return true;
  }

  retry(jobId, { confirmUncertainOutput = false } = {}) {
    const job = this.jobs.get(jobId);
    if (!job) return { success: false, message: 'Job not found.' };
    if (job.status === 'uncertain' && !confirmUncertainOutput) {
      return { success: false, message: 'Confirm that the printer did not produce this job before retrying.' };
    }
    if (!['failed', 'uncertain', 'needs_attention'].includes(job.status)) {
      return { success: false, message: `Only failed, uncertain, or needs_attention jobs can be retried (current: ${job.status}).` };
    }
    if (job.retry_count >= this.maxRetries) return { success: false, message: `Retry limit (${this.maxRetries}) reached.` };
    job.retry_count += 1;
    job.status = 'pending';
    job.error_message = null;
    job.retry_authorized_at = new Date().toISOString();
    job.retry_authorized_after_uncertain_output = Boolean(confirmUncertainOutput);
    job.updated_at = job.retry_authorized_at;
    this.saveToDisk();
    return { success: true, job };
  }

  getNextPending() { return [...this.jobs.values()].find(job => job.status === 'pending') || null; }
  getPendingCount() { return [...this.jobs.values()].filter(job => ACTIVE_STATUSES.has(job.status) || job.status === 'uncertain').length; }
  getAllJobs() { return [...this.jobs.values()]; }

  trimHistory() {
    if (this.jobs.size <= this.maxHistory) return;
    const removable = [...this.jobs.values()]
      .filter(job => TERMINAL_STATUSES.has(job.status))
      .sort((a, b) => new Date(a.enqueued_at || 0) - new Date(b.enqueued_at || 0));
    while (this.jobs.size > this.maxHistory && removable.length) this.jobs.delete(removable.shift().job_id);
  }

  clear() { this.jobs.clear(); this.saveToDisk(); }
}
