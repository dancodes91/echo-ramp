import { describe, expect, it } from 'vitest';

import { awsUriEncode, presignUrl } from '../../src/lib/aws-sigv4.js';

// The example credentials and expected signature are AWS's published
// "Example: Presigned URL" for query-string authentication in the S3 docs.
const EXAMPLE = {
  accessKeyId: 'AKIAIOSFODNN7EXAMPLE',
  secretAccessKey: 'wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY',
};

describe('AWS SigV4 presigning', () => {
  it('matches the AWS presigned GET example', () => {
    const url = presignUrl({
      method: 'GET',
      host: 'examplebucket.s3.amazonaws.com',
      path: '/test.txt',
      region: 'us-east-1',
      service: 's3',
      credentials: EXAMPLE,
      now: new Date('2013-05-24T00:00:00Z'),
      expiresSecs: 86_400,
    });
    expect(url).toBe(
      'https://examplebucket.s3.amazonaws.com/test.txt'
        + '?X-Amz-Algorithm=AWS4-HMAC-SHA256'
        + '&X-Amz-Credential=AKIAIOSFODNN7EXAMPLE%2F20130524%2Fus-east-1%2Fs3%2Faws4_request'
        + '&X-Amz-Date=20130524T000000Z'
        + '&X-Amz-Expires=86400'
        + '&X-Amz-SignedHeaders=host'
        + '&X-Amz-Signature=aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404',
    );
  });

  it('signs extra headers so the uploader must send the same checksum', () => {
    const base = {
      method: 'PUT' as const,
      host: 'examplebucket.s3.us-east-1.amazonaws.com',
      path: '/trades/a/b',
      region: 'us-east-1',
      service: 's3',
      credentials: EXAMPLE,
      now: new Date('2026-01-01T00:00:00Z'),
      expiresSecs: 300,
    };
    const first = presignUrl({ ...base, signedHeaders: { 'x-amz-checksum-sha256': 'AAAA' } });
    const second = presignUrl({ ...base, signedHeaders: { 'x-amz-checksum-sha256': 'BBBB' } });
    expect(first).toContain('X-Amz-SignedHeaders=host%3Bx-amz-checksum-sha256');
    expect(first).not.toBe(second);
  });

  it('refuses a lifetime outside what S3 accepts', () => {
    expect(() => presignUrl({
      method: 'GET',
      host: 'h',
      path: '/k',
      region: 'us-east-1',
      service: 's3',
      credentials: EXAMPLE,
      now: new Date(),
      expiresSecs: 8 * 24 * 60 * 60,
    })).toThrow();
  });

  it('percent-encodes reserved characters the way AWS expects', () => {
    expect(awsUriEncode("a b/c!'()*~")).toBe('a%20b%2Fc%21%27%28%29%2A~');
  });
});
