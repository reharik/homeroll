import { config as loadDotEnv, type DotenvConfigOutput } from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const nodeEnvs = ['development', 'test', 'production', 'prod'] as const;
type NodeEnv = (typeof nodeEnvs)[number];

const DEFAULT_UPLOAD_URL_TTL_SECONDS = 15 * 60;
const DEFAULT_DOWNLOAD_URL_TTL_SECONDS = 15 * 60;
const DEFAULT_DOWNLOAD_URL_SIGNING_BUCKET_SECONDS = 5 * 60;

export type Config = {
  nodeEnv: NodeEnv;
  mediaStorageRoot: string;
  postgresHost: string;
  postgresPort: number;
  postgresUser: string;
  postgresPassword: string;
  postgresDatabase: string;
  logLevel: 'error' | 'warn' | 'info' | 'http' | 'verbose' | 'debug';
  logFormat: 'json' | 'human';
  logJsonFilePath?: string;
  awsRegion: string;
  awsEndpoint?: string;
  awsAccessKeyId?: string;
  awsSecretAccessKey?: string;
  fromEmail: string;
  fromName: string;
  s3Bucket: string;
  s3UploadUrlTtlSeconds: number;
  s3DownloadUrlTtlSeconds: number;
  s3DownloadUrlSigningBucketSeconds: number;
  mediaWorkerPollIntervalMs: number;
  slowSweepIntervalMS: number;
  fastSweepIntervalMS: number;
  digestQuietSeconds: number;
  digestMaxWaitSeconds: number;
  clientUrl: string;
  isProduction: boolean;
  isDevelopment: boolean;
  sesEventQueueUrl: string;
  sesEventQueueMaxNumberOfMessages: number;
  sesEventQueueWaitTimeSeconds: number;
  sesEventQueueVisibilityTimeout: number;
};

const getValidValue = <T extends string>(value: string, allowedValues: readonly T[]): T => {
  if (allowedValues.includes(value as T)) {
    return value as T;
  }

  throw new Error(`Invalid value: ${value}. Allowed values: ${allowedValues.join(', ')}`);
};

const ensureEnvLoaded = (): DotenvConfigOutput | undefined => {
  if (process.env.POSTGRES_HOST) {
    return undefined;
  }

  return loadDotEnv({
    path: path.resolve(__dirname, '../.env'),
  });
};

export const createConfigFromEnv = (): Config => {
  const nodeEnv = getValidValue<NodeEnv>(process.env.NODE_ENV || 'development', nodeEnvs);

  const isProduction = nodeEnv === 'production' || nodeEnv === 'prod';
  const isDevelopment = nodeEnv === 'development';

  return {
    nodeEnv,
    mediaStorageRoot: process.env.MEDIA_STORAGE_ROOT || path.resolve(__dirname, '../media'),
    postgresHost: process.env.POSTGRES_HOST || '127.0.0.1',
    postgresPort: Number(process.env.POSTGRES_PORT || 5432),
    postgresUser: process.env.POSTGRES_USER || 'postgres',
    postgresPassword: process.env.POSTGRES_PASSWORD || '',
    postgresDatabase: process.env.POSTGRES_DB || 'photo_app',
    logLevel:
      (process.env.LOG_LEVEL as Config['logLevel'] | undefined) ||
      (isProduction ? 'info' : 'debug'),
    logFormat:
      (process.env.LOG_FORMAT as 'json' | 'human' | undefined) || (isProduction ? 'json' : 'human'),
    logJsonFilePath: process.env.LOG_JSON_FILE_PATH || undefined,
    awsRegion: process.env.AWS_REGION || 'us-east-1',
    awsEndpoint: process.env.AWS_ENDPOINT?.trim() || undefined,
    awsAccessKeyId: process.env.AWS_ACCESS_KEY_ID || undefined,
    awsSecretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || undefined,
    fromEmail: process.env.FROM_EMAIL || '',
    fromName: process.env.FROM_NAME || '',
    s3Bucket: process.env.S3_BUCKET || 'photoshare-dev-media',
    s3UploadUrlTtlSeconds: process.env.S3_UPLOAD_URL_TTL_SECONDS
      ? Number(process.env.S3_UPLOAD_URL_TTL_SECONDS)
      : DEFAULT_UPLOAD_URL_TTL_SECONDS,
    s3DownloadUrlTtlSeconds: process.env.S3_DOWNLOAD_URL_TTL_SECONDS
      ? Number(process.env.S3_DOWNLOAD_URL_TTL_SECONDS)
      : DEFAULT_DOWNLOAD_URL_TTL_SECONDS,
    s3DownloadUrlSigningBucketSeconds: process.env.S3_DOWNLOAD_URL_SIGNING_BUCKET_SECONDS
      ? Number(process.env.S3_DOWNLOAD_URL_SIGNING_BUCKET_SECONDS)
      : DEFAULT_DOWNLOAD_URL_SIGNING_BUCKET_SECONDS,
    mediaWorkerPollIntervalMs: process.env.MEDIA_WORKER_POLL_MS
      ? Number(process.env.MEDIA_WORKER_POLL_MS)
      : 2000,
    slowSweepIntervalMS: process.env.SLOW_SWEEP_INTERVAL_MS
      ? Number(process.env.SLOW_SWEEP_INTERVAL_MS)
      : 600000, //  1 hour
    fastSweepIntervalMS: process.env.FAST_SWEEP_INTERVAL_MS
      ? Number(process.env.FAST_SWEEP_INTERVAL_MS)
      : 60000, // 1 minutes
    digestQuietSeconds: process.env.DIGEST_QUIET_SECONDS
      ? Number(process.env.DIGEST_QUIET_SECONDS)
      : 1800,
    digestMaxWaitSeconds: process.env.DIGEST_MAX_WAIT_SECONDS
      ? Number(process.env.DIGEST_MAX_WAIT_SECONDS)
      : 7200,
    sesEventQueueUrl: process.env.SES_EVENT_QUEUE_URL || '',
    sesEventQueueMaxNumberOfMessages: process.env.SES_EVENT_QUEUE_MAX_NUMBER_OF_MESSAGES
      ? Number(process.env.SES_EVENT_QUEUE_MAX_NUMBER_OF_MESSAGES)
      : 10,
    sesEventQueueWaitTimeSeconds: process.env.SES_EVENT_QUEUE_WAIT_TIME_SECONDS
      ? Number(process.env.SES_EVENT_QUEUE_WAIT_TIME_SECONDS)
      : 0,
    sesEventQueueVisibilityTimeout: process.env.SES_EVENT_QUEUE_VISIBILITY_TIMEOUT
      ? Number(process.env.SES_EVENT_QUEUE_VISIBILITY_TIMEOUT)
      : 60,
    clientUrl: process.env.CLIENT_URL || 'http://localhost:5173',
    isProduction,
    isDevelopment,
  };
};

export const build__Config = (): Config => {
  ensureEnvLoaded();
  return createConfigFromEnv();
};
