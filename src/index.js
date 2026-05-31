const http = require('http');
const { EventEmitter } = require('events');

class MicroServe extends EventEmitter {
  constructor(config = {}) {
    super();
    this.config = {
      port: config.port || 3000,
      host: config.host || '0.0.0.0',
      ...config
    };

    this.routes = new Map();
    this.middleware = [];
    this.server = null;
  }

  use(fn) {
    this.middleware.push(fn);
    return this;
  }

  get(path, handler) {
    return this.route('GET', path, handler);
  }

  post(path, handler) {
    return this.route('POST', path, handler);
  }

  put(path, handler) {
    return this.route('PUT', path, handler);
  }

  delete(path, handler) {
    return this.route('DELETE', path, handler);
  }

  route(method, path, handler) {
    const key = `${method}:${path}`;
    this.routes.set(key, handler);
    return this;
  }

  async start() {
    this.server = http.createServer(async (req, res) => {
      const ctx = {
        req,
        res,
        method: req.method,
        url: req.url,
        headers: req.headers,
        body: null,
        params: {},
        query: {},
        status: 200,
        responseBody: null
      };

      try {
        await this._parseBody(ctx);
        await this._executeMiddleware(ctx);
        await this._executeRoute(ctx);
        this._sendResponse(ctx);
      } catch (error) {
        this._handleError(ctx, error);
      }
    });

    return new Promise((resolve, reject) => {
      this.server.listen(this.config.port, this.config.host, (err) => {
        if (err) {
          reject(err);
        } else {
          this.emit('started', { port: this.config.port });
          resolve();
        }
      });
    });
  }

  async stop() {
    if (!this.server) {
      return;
    }

    return new Promise((resolve, reject) => {
      this.server.close((err) => {
        if (err) {
          reject(err);
        } else {
          this.server = null;
          this.emit('stopped');
          resolve();
        }
      });
    });
  }

  async _parseBody(ctx) {
    return new Promise((resolve, reject) => {
      let body = '';

      ctx.req.on('data', (chunk) => {
        body += chunk.toString();
      });

      ctx.req.on('end', () => {
        if (body && ctx.headers['content-type']?.includes('application/json')) {
          try {
            ctx.body = JSON.parse(body);
          } catch (e) {
            ctx.body = body;
          }
        } else {
          ctx.body = body;
        }
        resolve();
      });

      ctx.req.on('error', reject);
    });
  }

  async _executeMiddleware(ctx) {
    for (const fn of this.middleware) {
      await fn(ctx);
    }
  }

  async _executeRoute(ctx) {
    const key = `${ctx.method}:${ctx.url}`;
    const handler = this.routes.get(key);

    if (handler) {
      await handler(ctx);
    } else {
      ctx.status = 404;
      ctx.responseBody = { error: 'Not Found' };
    }
  }

  _sendResponse(ctx) {
    ctx.res.statusCode = ctx.status;

    if (ctx.responseBody !== null) {
      if (typeof ctx.responseBody === 'object') {
        ctx.res.setHeader('Content-Type', 'application/json');
        ctx.res.end(JSON.stringify(ctx.responseBody));
      } else {
        ctx.res.end(String(ctx.responseBody));
      }
    } else {
      ctx.res.end();
    }
  }

  _handleError(ctx, error) {
    this.emit('error', error);
    ctx.res.statusCode = 500;
    ctx.res.setHeader('Content-Type', 'application/json');
    ctx.res.end(JSON.stringify({
      error: 'Internal Server Error',
      message: error.message
    }));
  }
}

function jsonParser() {
  return async (ctx) => {
    if (ctx.body && typeof ctx.body === 'string') {
      try {
        ctx.body = JSON.parse(ctx.body);
      } catch (e) {
        // Keep as string
      }
    }
  };
}

function cors(options = {}) {
  const origin = options.origin || '*';
  const methods = options.methods || ['GET', 'POST', 'PUT', 'DELETE'];

  return async (ctx) => {
    ctx.res.setHeader('Access-Control-Allow-Origin', origin);
    ctx.res.setHeader('Access-Control-Allow-Methods', methods.join(', '));

    if (ctx.method === 'OPTIONS') {
      ctx.status = 204;
      ctx.responseBody = '';
    }
  };
}

function logger() {
  return async (ctx) => {
    const start = Date.now();

    ctx.res.on('finish', () => {
      const duration = Date.now() - start;
      console.log(`${ctx.method} ${ctx.url} ${ctx.res.statusCode} ${duration}ms`);
    });
  };
}

function errorHandler() {
  return async (ctx, next) => {
    try {
      await next();
    } catch (error) {
      ctx.status = error.status || 500;
      ctx.responseBody = {
        error: error.message
      };
    }
  };
}

module.exports = MicroServe;
module.exports.jsonParser = jsonParser;
module.exports.cors = cors;
module.exports.logger = logger;
module.exports.errorHandler = errorHandler;
