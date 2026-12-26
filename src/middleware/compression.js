import zlib from 'node:zlib';

const COMPRESSIBLE_RE = /^(text\/|application\/json|application\/javascript|image\/svg\+xml)/i;

export function brotliCompression() {
  return (req, res, next) => {
    const acceptEncoding = String(req.headers['accept-encoding'] || '');
    const supportsBrotli = acceptEncoding.includes('br');
    const supportsGzip = acceptEncoding.includes('gzip');

    if (!supportsBrotli && !supportsGzip) {
      return next();
    }

    const origWrite = res.write.bind(res);
    const origEnd = res.end.bind(res);
    const chunks = [];

    res.write = (chunk, encoding, cb) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }
      if (typeof encoding === 'function') encoding();
      else if (typeof cb === 'function') cb();
      return true;
    };

    res.end = (chunk, encoding, cb) => {
      if (chunk) {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk, encoding));
      }

      const contentType = String(res.getHeader('Content-Type') || '');
      const body = Buffer.concat(chunks);

      if (
        res.headersSent ||
        body.length < 512 ||
        !COMPRESSIBLE_RE.test(contentType) ||
        res.getHeader('Content-Encoding')
      ) {
        res.write = origWrite;
        res.end = origEnd;
        return origEnd(body, cb);
      }

      const finish = (err, compressed, alg) => {
        res.write = origWrite;
        res.end = origEnd;
        if (err || !compressed) {
          return origEnd(body, cb);
        }
        res.setHeader('Content-Encoding', alg);
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader('Content-Length', compressed.length);
        return origEnd(compressed, cb);
      };

      if (supportsBrotli) {
        zlib.brotliCompress(
          body,
          { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } },
          (err, buf) => finish(err, buf, 'br')
        );
      } else {
        zlib.gzip(body, (err, buf) => finish(err, buf, 'gzip'));
      }
      return true;
    };

    next();
  };
}
