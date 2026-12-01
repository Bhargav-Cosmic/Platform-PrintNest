export function normalizeExecutionMode(value) {
  const mode = String(value || '').trim().toLowerCase();
  if (mode === 'normal' || mode === 'method_b') return 'normal';
  if (mode === 'interactive' || mode === 'visual_agent') return 'interactive';
  return null;
}

export function assertExecutionModeMatch(jobMode, agentMode) {
  const requested = normalizeExecutionMode(jobMode || 'normal');
  const active = normalizeExecutionMode(agentMode || 'normal');
  if (!requested || requested !== active) {
    const error = new Error(`This job requests ${requested || 'an unknown'} mode, while this PC is set to ${active || 'an unknown'} mode.`);
    error.code = 'MODE_MISMATCH';
    error.error_code = 'MODE_MISMATCH';
    error.submitted = false;
    throw error;
  }
  return requested;
}

export function interactivePreflightFailures({ desktopUnlocked, sumatraHealthy, sumatraVersion, requiredSumatraVersion = '3.6.1' }) {
  const failures = [];
  if (!desktopUnlocked) failures.push('Sign in to Windows and unlock this PC.');
  if (!sumatraHealthy) failures.push('SumatraPDF is unavailable or failed its health check.');
  if (String(sumatraVersion || '') !== String(requiredSumatraVersion)) failures.push(`SumatraPDF v${requiredSumatraVersion} is required.`);
  return failures;
}
