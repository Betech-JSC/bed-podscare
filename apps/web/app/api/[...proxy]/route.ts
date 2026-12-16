import { NextRequest, NextResponse } from 'next/server';

const HOP_BY_HOP_HEADERS = new Set([
  'host',
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-length',
]);

// Header phản hồi KHÔNG được chuyển tiếp nguyên trạng về client:
// - hop-by-hop headers (RFC 7230 §6.1)
// - content-encoding / content-length: Node fetch (undici) đã tự giải nén body,
//   nên giữ lại sẽ gây lệch nén / lệch độ dài (ERR_CONTENT_DECODING_FAILED).
// - set-cookie: được xử lý riêng qua getSetCookie() để giữ đủ nhiều cookie.
const RESPONSE_STRIP_HEADERS = new Set([
  'connection',
  'keep-alive',
  'proxy-authenticate',
  'proxy-authorization',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
  'content-encoding',
  'content-length',
  'set-cookie',
]);

// Status bắt buộc không có body (new Response(body, { status: 204 }) sẽ throw).
const NULL_BODY_STATUSES = new Set([101, 103, 204, 205, 304]);

function buildResponseHeaders(upstream: Headers): Headers {
  const out = new Headers();
  upstream.forEach((val, key) => {
    if (!RESPONSE_STRIP_HEADERS.has(key.toLowerCase())) {
      out.set(key, val);
    }
  });

  const getSetCookie = (upstream as Headers & { getSetCookie?: () => string[] }).getSetCookie;
  const setCookies =
    typeof getSetCookie === 'function'
      ? getSetCookie.call(upstream)
      : upstream.get('set-cookie')
        ? [upstream.get('set-cookie') as string]
        : [];
  for (const cookie of setCookies) {
    out.append('set-cookie', cookie);
  }
  return out;
}

// Body dạng văn bản thuần (HTML lỗi từ Nginx/PHP, text/plain) hoặc không khai báo
// Content-Type: giữ hành vi cũ — đọc buffer rồi chuẩn hoá về JSON để api-client
// luôn gọi được response.json(). Mọi loại khác (JSON, binary, file đính kèm, SSE)
// được stream pass-through nguyên trạng, không parse/serialize lại.
function shouldNormalizeTextBody(contentType: string, contentDisposition: string): boolean {
  if (/attachment/i.test(contentDisposition)) return false;
  const ct = contentType.toLowerCase();
  if (!ct) return true;
  return ct.startsWith('text/html') || ct.startsWith('text/plain');
}

async function handleProxy(req: NextRequest, { params }: { params: { proxy: string[] } }) {
  const backendBase = (
    process.env.BACKEND_INTERNAL_URL ||
    process.env.BACKEND_API_URL ||
    process.env.NEXT_PUBLIC_API_URL ||
    'http://127.0.0.1:8000'
  ).replace(/\/$/, '');
  const path = (params?.proxy || []).join('/');

  // Loại bỏ /api hoặc /api/v1/ khỏi backendBase nếu có
  const normalizedBase = backendBase.replace(/\/api(\/v\d+)?\/?$/, '');
  const cleanPath = path.startsWith('api/') ? path : `api/${path}`;
  const url = `${normalizedBase}/${cleanPath}${req.nextUrl.search}`;

  const forwardHeaders: Record<string, string> = {
    Accept: 'application/json',
  };

  req.headers.forEach((val, key) => {
    const lowerKey = key.toLowerCase();
    if (!HOP_BY_HOP_HEADERS.has(lowerKey)) {
      forwardHeaders[key] = val;
    }
  });

  // Dual-Token Resolution: Ưu tiên header Authorization, fallback tự động đọc từ Cookie 'podscare_session_token'
  let authHeader = req.headers.get('authorization');
  if (!authHeader) {
    const cookieToken = req.cookies.get('podscare_session_token')?.value;
    if (cookieToken) {
      const cleanToken = decodeURIComponent(cookieToken).trim();
      authHeader = cleanToken.startsWith('Bearer ') ? cleanToken : `Bearer ${cleanToken}`;
    }
  }

  if (authHeader) {
    // Xoá biến thể chữ thường đã copy từ req.headers để tránh undici gộp thành
    // "Bearer x, Bearer x" khi gửi lên backend.
    for (const key of Object.keys(forwardHeaders)) {
      if (key.toLowerCase() === 'authorization') delete forwardHeaders[key];
    }
    forwardHeaders['Authorization'] = authHeader;
  }

  let body: Buffer | undefined = undefined;
  if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method)) {
    try {
      const arrayBuf = await req.arrayBuffer();
      if (arrayBuf && arrayBuf.byteLength > 0) {
        body = Buffer.from(arrayBuf);
        const hasContentType = Object.keys(forwardHeaders).some(
          (k) => k.toLowerCase() === 'content-type'
        );
        if (!hasContentType) {
          forwardHeaders['Content-Type'] = 'application/json';
        }
      }
    } catch (readErr: any) {
      return NextResponse.json(
        {
          success: false,
          message: `Failed to read request body: ${readErr.message}`,
          error: readErr.message,
        },
        { status: 400 }
      );
    }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);

  try {
    const res = await fetch(url, {
      method: req.method,
      headers: forwardHeaders,
      body: body as any,
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const resContentType = res.headers.get('content-type') || '';
    const resContentDisposition = res.headers.get('content-disposition') || '';
    const responseHeaders = buildResponseHeaders(res.headers);
    const declaredLength = res.headers.get('content-length');

    // 1) Status / method không được phép có body, hoặc upstream khai báo body rỗng.
    if (
      NULL_BODY_STATUSES.has(res.status) ||
      req.method === 'HEAD' ||
      !res.body ||
      declaredLength === '0'
    ) {
      if (res.body) {
        res.body.cancel().catch(() => {});
      }
      return new NextResponse(null, {
        status: res.status,
        statusText: res.statusText,
        headers: responseHeaders,
      });
    }

    // 2) Văn bản thuần / không có Content-Type: giữ nguyên logic chuẩn hoá JSON cũ.
    if (shouldNormalizeTextBody(resContentType, resContentDisposition)) {
      const resText = await res.text();

      if (resText.length === 0) {
        return new NextResponse(null, {
          status: res.status,
          statusText: res.statusText,
          headers: responseHeaders,
        });
      }

      let data: unknown;
      try {
        data = JSON.parse(resText);
      } catch {
        data = {
          success: res.ok,
          message: resText,
          raw: resText,
        };
      }

      // Body đã được chuẩn hoá sang JSON nên Content-Type/ETag gốc không còn đúng.
      responseHeaders.delete('content-type');
      responseHeaders.delete('etag');
      return NextResponse.json(data, {
        status: res.status,
        statusText: res.statusText,
        headers: responseHeaders,
      });
    }

    // 3) JSON / binary / file tải về / stream: pass-through raw body, không buffer.
    return new NextResponse(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers: responseHeaders,
    });
  } catch (err: any) {
    clearTimeout(timeoutId);
    const cause = err?.cause as any;
    const errorCode = cause?.code || err?.code || 'FETCH_FAILED';
    const errorDetail = cause?.message || err?.message || 'Unknown network error';
    const causeInfo = cause
      ? {
          code: cause.code,
          syscall: cause.syscall,
          errno: cause.errno,
          message: cause.message || String(cause),
        }
      : undefined;

    console.error(`[FIXO Proxy Error] ${req.method} ${url}:`, {
      message: err.message,
      code: errorCode,
      cause: causeInfo,
    });

    const isProduction = process.env.NODE_ENV === 'production';

    return NextResponse.json(
      {
        success: false,
        message: 'Không thể kết nối đến máy chủ FIXO. Vui lòng thử lại sau ít phút.',
        error: err.message,
        error_code: errorCode,
        error_detail: errorDetail,
        ...(!isProduction ? { target_url: url, cause: causeInfo } : {}),
      },
      { status: 502 }
    );
  }
}

export async function GET(req: NextRequest, ctx: { params: { proxy: string[] } }) {
  return handleProxy(req, ctx);
}

export async function POST(req: NextRequest, ctx: { params: { proxy: string[] } }) {
  return handleProxy(req, ctx);
}

export async function PUT(req: NextRequest, ctx: { params: { proxy: string[] } }) {
  return handleProxy(req, ctx);
}

export async function PATCH(req: NextRequest, ctx: { params: { proxy: string[] } }) {
  return handleProxy(req, ctx);
}

export async function DELETE(req: NextRequest, ctx: { params: { proxy: string[] } }) {
  return handleProxy(req, ctx);
}
