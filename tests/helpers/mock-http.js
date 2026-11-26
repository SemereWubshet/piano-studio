/**
 * Mock HTTP request/response factory for testing Vercel serverless handlers in api/.
 */

export function createMockReq({ method = 'GET', query = {}, headers = {}, body = undefined } = {}) {
    const normalizedHeaders = {};
    for (const [k, v] of Object.entries(headers)) {
        normalizedHeaders[k.toLowerCase()] = v;
    }
    return {
        method,
        query,
        headers: normalizedHeaders,
        body
    };
}

export function createMockRes() {
    const resHeaders = {};
    return {
        statusCode: 200,
        headers: resHeaders,
        body: null,
        setHeader(name, value) {
            resHeaders[name.toLowerCase()] = value;
            return this;
        },
        getHeader(name) {
            return resHeaders[name.toLowerCase()];
        },
        status(code) {
            this.statusCode = code;
            return this;
        },
        json(payload) {
            this.body = payload;
            return this;
        }
    };
}
