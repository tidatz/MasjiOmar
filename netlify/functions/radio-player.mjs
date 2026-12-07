const publicSite = 'https://masjidomar.online';
const netlifySite = 'https://masjidomari.netlify.app';
const uuid = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;

export default function radioPlayer(request) {
  const url = new URL(request.url);
  const parent = url.origin === netlifySite ? publicSite : url.origin === publicSite ? netlifySite : '';
  // The vendor script runs only on the opposite host, inside the listener page.
  if (request.method !== 'GET' || !parent || request.headers.get('sec-fetch-dest') !== 'iframe') {
    return new Response('Not found', { status: 404 });
  }

  const token = url.searchParams.get('token') || '';
  const channel = url.searchParams.get('channelId') || '';
  if (!uuid.test(token) || (channel && !uuid.test(channel))) {
    return new Response('Anwani ya player haijakamilika.', { status: 400 });
  }
  const theme = url.searchParams.get('theme') === 'dark' ? 'dark' : 'light';
  const requestedColor = url.searchParams.get('color') || '';
  const color = /^[\da-f]{6}$/i.test(requestedColor) ? requestedColor : '9b773b';
  return new Response(`<!doctype html>
<html lang="sw">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Redio ya MasjiOmar</title>
  <style>html,body{margin:0;padding:0}iframe{display:block;border:0}</style>
</head>
<body data-parent-origin="${parent}">
  <div data-type="newStreamPlayer" data-publicToken="${token}" data-theme="${theme}" data-color="${color}" data-channelId="${channel}" data-rendered="false" class="cstrEmbed"><a href="https://www.caster.fm">Shoutcast Hosting</a> <a href="https://www.caster.fm">Stream Hosting</a> <a href="https://www.caster.fm">Radio Server Hosting</a></div>
  <script src="https://cdn.cloud.caster.fm/widgets/embed.js"></script>
  <script src="/caster-layout.js"></script>
</body>
</html>`, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Content-Security-Policy': `default-src 'none'; script-src https://cdn.cloud.caster.fm/widgets/embed.js ${url.origin}/caster-layout.js; style-src 'unsafe-inline'; frame-src https://widgets.cloud.caster.fm; frame-ancestors ${parent}; base-uri 'none'; form-action 'none'`,
      'Cache-Control': 'no-store',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Content-Type-Options': 'nosniff'
    }
  });
}

export const config = { path: '/radio-player' };
