import { FastifyInstance, FastifyPluginAsync } from 'fastify';
import { z } from 'zod';

import { attachmentDisposition } from '../../adapters/contracts/document-storage.provider.js';
import { LocalStorageRefusal } from '../../adapters/storage/local-document-storage.adapter.js';
import { localDocumentStorage } from '../../adapters/storage/index.js';
import { config } from '../../config/index.js';
import { parseParams } from '../../lib/validate.js';

const tokenParams = z.object({ token: z.string().min(20).max(4_000) });

/**
 * Stands in for S3 presigned URLs during local development. Registered only
 * when DOCUMENT_STORAGE_PROVIDER=local in stub mode outside production.
 */
export const devDocumentStorageRoutes: FastifyPluginAsync = async (app: FastifyInstance) => {
  // Document bytes are opaque here, including JSON files.
  app.removeAllContentTypeParsers();
  app.addContentTypeParser('*', { parseAs: 'buffer', bodyLimit: config.DOCUMENT_MAX_BYTES }, (_request, body, done) => {
    done(null, body);
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof LocalStorageRefusal) {
      return reply.status(error.status).send({ error: { code: 'document_storage_refused', message: error.message } });
    }
    const status = typeof (error as { statusCode?: unknown }).statusCode === 'number'
      ? (error as { statusCode: number }).statusCode
      : 500;
    if (status >= 400 && status < 500) {
      return reply.status(status).send({ error: { code: 'document_storage_refused', message: 'The storage request was refused' } });
    }
    request.log.error({ err: error }, 'local document storage failed');
    return reply.status(500).send({ error: { code: 'document_storage_failed', message: 'Document storage failed' } });
  });

  app.put('/:token', async (request, reply) => {
    const params = parseParams(tokenParams, request.params);
    const body = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
    await localDocumentStorage().acceptUpload(params.token, body);
    return reply.status(200).send({ stored: true });
  });

  app.get('/:token', async (request, reply) => {
    const params = parseParams(tokenParams, request.params);
    const opened = await localDocumentStorage().openDownload(params.token);
    return reply
      .header('content-type', opened.mediaType)
      .header('content-disposition', attachmentDisposition(opened.fileName))
      .header('x-content-type-options', 'nosniff')
      .send(opened.bytes);
  });
};
