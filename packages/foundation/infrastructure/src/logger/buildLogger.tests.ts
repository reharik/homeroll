import { describe, expect, it } from '@jest/globals';

import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { build__Logger, Logger } from './coreLogger';

describe('build__Logger', () => {
  describe('When built with log level only', () => {
    it('should return a logger with callable levels', () => {
      const logger = build__Logger({
        config: { logLevel: 'error', logFormat: 'human' },
      });

      expect(typeof logger.info).toBe('function');
      expect(typeof logger.error).toBe('function');
      expect(typeof logger.warn).toBe('function');
      expect(typeof logger.debug).toBe('function');
    });
  });

  describe('When logging an Error', () => {
    /** Runs `write` against a real logger and returns the JSON line it produced. */
    const logged = async (write: (logger: Logger) => void): Promise<Record<string, unknown>> => {
      const dir = await mkdtemp(path.join(tmpdir(), 'logger-'));
      const file = path.join(dir, 'log.json');
      try {
        write(
          build__Logger({
            config: { logLevel: 'debug', logFormat: 'json', logJsonFilePath: file },
          }),
        );
        for (let i = 0; i < 100; i++) {
          const text = await readFile(file, 'utf8').catch(() => '');
          if (text.endsWith('\n')) {
            return JSON.parse(text) as Record<string, unknown>;
          }
          await new Promise((resolve) => setTimeout(resolve, 10));
        }
        throw new Error('nothing was logged');
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    };
    const boom = new TypeError('boom');

    it('should keep the message and stack of error(message, err)', async () => {
      const line = await logged((logger) => logger.error('task threw', boom));

      expect(line).toMatchObject({
        message: 'task threw',
        err: { name: 'TypeError', message: 'boom' },
        stack: boom.stack,
      });
    });

    it('should keep both the error and the meta of error(message, err, meta)', async () => {
      const line = await logged((logger) => logger.error('task threw', boom, { eventId: 'e1' }));

      expect(line).toMatchObject({ eventId: 'e1', err: { message: 'boom' }, stack: boom.stack });
    });

    it('should keep the message and stack of an error inside meta', async () => {
      const line = await logged((logger) =>
        logger.error('job threw', { jobId: 'j1', error: boom }),
      );

      expect(line).toMatchObject({
        message: 'job threw',
        jobId: 'j1',
        error: { name: 'TypeError', message: 'boom', stack: boom.stack },
      });
    });

    it('should keep an error passed as the meta of a non-error level', async () => {
      const line = await logged((logger) => logger.warn('degraded', boom));

      expect(line).toMatchObject({ message: 'degraded', err: { message: 'boom' } });
    });
  });
});
