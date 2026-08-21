import { RuntimeV2StartupConfigError } from './runtime-v2/http-config.js';

export interface SafeStartupFailure {
  code: 'SIGVORA_STARTUP_CONFIG_ERROR' | 'SIGVORA_STARTUP_INTERNAL_ERROR';
  message: string;
  subsystem?: 'runtime_v2_http';
}

export interface StartupFailureSink {
  write(line: string): void;
  setExitCode(code: number): void;
}

function isRuntimeV2ConfigFailure(error: unknown): boolean {
  if (error instanceof RuntimeV2StartupConfigError) return true;
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: unknown; subsystem?: unknown };
  return candidate.code === 'SIGVORA_STARTUP_CONFIG_ERROR' && candidate.subsystem === 'runtime_v2_http';
}

export function safeStartupFailure(error: unknown): SafeStartupFailure {
  if (isRuntimeV2ConfigFailure(error)) {
    return {
      code: 'SIGVORA_STARTUP_CONFIG_ERROR',
      message: 'Runtime V2 startup configuration is invalid.',
      subsystem: 'runtime_v2_http',
    };
  }
  return { code: 'SIGVORA_STARTUP_INTERNAL_ERROR', message: 'Sigvora failed to start.' };
}

const processSink: StartupFailureSink = {
  write: (line) => process.stderr.write(line),
  setExitCode: (code) => { process.exitCode = code; },
};

export function handleStartupFailure(error: unknown, sink: StartupFailureSink = processSink): void {
  sink.write(`${JSON.stringify(safeStartupFailure(error))}\n`);
  sink.setExitCode(1);
}
