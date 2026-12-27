import { createLogger, format, transports, type Logger as WinstonLogger } from 'winston';
import { RequestScopeLifeCycle } from '../requestScopeLifeCycle';

type Level = 'error' | 'warn' | 'info' | 'http' | 'verbose' | 'debug';

interface ErrorWithResponse extends Error {
  response?: {
    data?: unknown;
    status?: number;
    headers?: unknown;
  };
}

type LogMeta = Record<string, unknown>;

export type ErrorLogger = {
  (message: string): void;
  (message: string, err: unknown): void;
  (message: string, meta: LogMeta): void;
  (message: string, err: unknown, meta: LogMeta): void;
};

export type LoggerShape = {
  error: ErrorLogger;
  warn: (message: string, meta?: unknown) => void;
  info: (message: string, meta?: unknown) => void;
  http: (message: string, meta?: unknown) => void;
  verbose: (message: string, meta?: unknown) => void;
  debug: (message: string, meta?: unknown) => void;
};
export interface Logger extends LoggerShape {
  child: (meta: Record<string, unknown>) => Logger;
}
export interface ScopedLogger extends LoggerShape, RequestScopeLifeCycle {
  child: (meta: Record<string, unknown>) => ScopedLogger;
}

export type LoggerConfig = {
  logLevel: Level;
  logFormat: 'json' | 'human';
  logJsonFilePath?: string;
};
export type LoggerDeps = {
  config: LoggerConfig;
};

// Errors are excluded on purpose: name/message/stack are not enumerable, so an Error treated
// as a meta object copies to nothing and the log line loses the cause.
const isPlainObject = (value: unknown): value is Record<string, unknown> => {
  return (
    value != null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Error)
  );
};

const isErrorWithResponse = (err: unknown): err is ErrorWithResponse => {
  return (
    err instanceof Error &&
    'response' in err &&
    err.response != null &&
    typeof err.response === 'object'
  );
};

const extractErrorMeta = (err: Error): LogMeta => {
  const meta: LogMeta = {
    name: err.name,
    message: err.message,
  };

  if (isErrorWithResponse(err)) {
    meta.response = {
      status: err.response?.status,
      data: err.response?.data,
      headers: err.response?.headers,
    };
  }

  return meta;
};

// For the same reason an Error inside meta (`{ jobId, error: e }`) would print as `{}`, so
// spell it out. `err` is left alone: the formats below render that key themselves.
const expandErrors = (meta: LogMeta): LogMeta =>
  Object.fromEntries(
    Object.entries(meta).map(([key, value]) => [
      key,
      key !== 'err' && value instanceof Error
        ? { ...extractErrorMeta(value), stack: value.stack }
        : value,
    ]),
  );

const toError = (e: unknown): Error =>
  e instanceof Error ? e : new Error(typeof e === 'string' ? e : JSON.stringify(e));

const humanReadableFormat = format.printf((info) => {
  const { timestamp, level, message, err, requestId, ...rest } = info as {
    timestamp?: string;
    level: string;
    message: string;
    err?: Error;
    requestId?: string;
    [key: string]: unknown;
  };

  const rid = requestId ? ` ${requestId.slice(0, 8)}` : '';
  const header = `${timestamp ?? ''} ${level}${rid}: ${message}`.trim();

  const errorBlock = err instanceof Error ? `\n${err.stack ?? `${err.name}: ${err.message}`}` : '';

  const meta = Object.keys(rest).length > 0 ? `\n${JSON.stringify(rest, null, 2)}` : '';
  return `${header}${errorBlock}${meta}`;
});

const createConsoleFormat = () =>
  format.combine(
    format.errors({ stack: true }),
    format.timestamp({ format: 'YYYY-MM-DD HH:mm:ss.SSSS ZZ' }),
    humanReadableFormat,
  );

const jsonErrorFormatter = format((info) => {
  const typed = info as typeof info & { err?: unknown; stack?: unknown };

  if (typed.err instanceof Error) {
    const err = typed.err;
    const meta = extractErrorMeta(err);

    typed.err = meta;
    typed.stack = typed.stack ?? err.stack ?? undefined;
  }

  return typed;
});

const createJsonFormat = () =>
  format.combine(format.errors({ stack: true }), jsonErrorFormatter(), format.json());

// Fields reach a log line in two layers:
//   - per-call meta: the `meta` argument of info()/warn()/..., copied into `payload` below.
//   - bound fields: from `child(fields)` (e.g. `scopedLogger` = `logger.child(logContext)`).
//     These live only on the winston child. Winston's `child()` is
//     `Object.create(parent, { write })`, and that `write` runs
//     `Object.assign({}, boundFields, info)` on every entry. This happens INSIDE `w.log(...)`,
//     after `logMessage` returns control to winston.
// So `meta` / `payload` here never contain bound fields: printing them shows only the per-call
// fields. The two layers first meet on winston's `info` object, which every format and transport
// receives (humanReadableFormat prints them in its `rest` block). When the same key is in both,
// the per-call value wins.
const wrap = (w: WinstonLogger): Logger => {
  const logMessage = (level: Level, message: string, meta?: unknown, err?: Error) => {
    const payload: Record<string, unknown> = {};

    if (isPlainObject(meta)) {
      Object.assign(payload, expandErrors(meta));
    } else if (meta instanceof Error) {
      payload.err = meta;
    } else if (meta !== undefined) {
      payload.data = meta;
    }

    if (err) {
      payload.err = err;
    }
    w.log(level, message, payload);
  };

  const error: ErrorLogger = (message: string, errorOrMeta?: unknown, meta?: LogMeta) => {
    if (meta === undefined && isPlainObject(errorOrMeta)) {
      logMessage('error', message, errorOrMeta);
      return;
    }
    if (errorOrMeta === undefined) {
      logMessage('error', message);
      return;
    }
    logMessage('error', message, meta, toError(errorOrMeta));
  };

  const warn = (message: string, meta?: unknown) => {
    logMessage('warn', message, meta);
  };

  const info = (message: string, meta?: unknown) => {
    logMessage('info', message, meta);
  };

  const http = (message: string, meta?: unknown) => {
    logMessage('http', message, meta);
  };

  const verbose = (message: string, meta?: unknown) => {
    logMessage('verbose', message, meta);
  };

  const debug = (message: string, meta?: unknown) => {
    logMessage('debug', message, meta);
  };

  // `child` binds `meta` on a winston child (merged at write time, see the comment above `wrap`)
  // and wraps that child again. The returned Logger's own logMessage still sees only per-call meta.
  return { error, warn, info, http, verbose, debug, child: (meta) => wrap(w.child(meta)) };
};

export const build__Logger = ({ config }: LoggerDeps): Logger =>
  coreLogger({
    logJsonFilePath: config.logJsonFilePath,
    logLevel: config.logLevel,
    logFormat: config.logFormat,
  });

export const coreLogger = ({
  logJsonFilePath,
  logLevel,
  logFormat,
}: {
  logJsonFilePath?: string;
  logLevel: string;
  logFormat: string;
}): Logger => {
  const loggerTransports: WinstonLogger['transports'] = [
    new transports.Console({
      stderrLevels: ['error'],
      handleExceptions: false,
      format: logFormat === 'json' ? createJsonFormat() : createConsoleFormat(),
    }),
  ];

  if (logJsonFilePath) {
    loggerTransports.push(
      new transports.File({
        filename: logJsonFilePath,
        level: logLevel,
        handleExceptions: false,
        format: createJsonFormat(),
      }),
    );
  }

  const appLogger = createLogger({
    level: logLevel,
    levels: {
      error: 0,
      warn: 1,
      info: 2,
      http: 3,
      verbose: 4,
      debug: 5,
    },
    transports: loggerTransports,
  });

  return wrap(appLogger);
};
