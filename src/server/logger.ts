import pino from 'pino';

export const logger = pino({
  level: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'production' ? 'info' : 'debug'),
  redact: {
    paths: [
      'password',
      'passwordHash',
      'tempPassword',
      'token',
      'cookie',
      'smtpPass',
      'patientName',
      'fullName',
      '*.password',
      '*.passwordHash',
      '*.tempPassword',
      '*.token',
      '*.smtpPass',
      '*.patientName',
      '*.fullName',
      'req.headers.cookie',
      'req.headers.authorization',
    ],
    censor: '[REDACTED]',
  },
  base: { service: 'dietdesk' },
});
