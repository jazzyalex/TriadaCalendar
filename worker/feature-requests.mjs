const MAX_IDEA_LENGTH = 500;
const MAX_BODY_BYTES = 2048;

export default {
  async fetch(request, env) {
    if (new URL(request.url).pathname !== '/feature-requests') {
      return new Response(null, { status: 404 });
    }
    if (request.headers.get('Origin') !== env.SUPPORT_SITE_ORIGIN) {
      return new Response(null, { status: 403 });
    }

    const headers = {
      'Access-Control-Allow-Origin': env.SUPPORT_SITE_ORIGIN,
      'Cache-Control': 'no-store',
      Vary: 'Origin',
    };
    if (request.method !== 'POST') {
      return new Response(null, { status: 405, headers: { ...headers, Allow: 'POST' } });
    }
    if (request.headers.get('Content-Type')?.split(';', 1)[0] !== 'text/plain') {
      return new Response(null, { status: 415, headers });
    }
    if (!request.body) return new Response(null, { status: 400, headers });

    const decoder = new TextDecoder('utf-8', { fatal: true });
    let bytesRead = 0;
    let idea = '';

    try {
      for await (const chunk of request.body) {
        bytesRead += chunk.byteLength;
        if (bytesRead > MAX_BODY_BYTES) return new Response(null, { status: 413, headers });
        idea += decoder.decode(chunk, { stream: true });
      }
      idea = (idea + decoder.decode()).trim();
    } catch {
      return new Response(null, { status: 400, headers });
    }

    if (!idea || idea.length > MAX_IDEA_LENGTH) {
      return new Response(null, { status: 400, headers });
    }

    try {
      const visitor = await env.VISITOR_REQUESTS.limit({
        key: request.headers.get('CF-Connecting-IP') || 'unknown',
      });
      const inbox = visitor.success && await env.INBOX_REQUESTS.limit({ key: 'feature-requests' });
      if (!inbox || !inbox.success) {
        return new Response(null, { status: 429, headers: { ...headers, 'Retry-After': '60' } });
      }

      await env.SUPPORT_MAIL.send({
        from: { email: env.FROM_EMAIL, name: 'Triada Support Form' },
        to: env.SUPPORT_EMAIL,
        subject: 'Triada Feature Request',
        text: idea,
      });

      return new Response(null, { status: 204, headers });
    } catch (error) {
      console.error('Feature request delivery failed', error?.code ?? 'unknown');
      return new Response(null, { status: 503, headers });
    }
  },
};
