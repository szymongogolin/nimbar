// Each stored key may only be sent to the hosts of the service it belongs to.
const HOSTS = {
  stripe: ['api.stripe.com'], polar: ['api.polar.sh'], lemon: ['api.lemonsqueezy.com'], paddle: ['api.paddle.com'],
  gumroad: ['api.gumroad.com'], dodo: ['live.dodopayments.com'], shopify: [/\.myshopify\.com$/],
  deepseek: ['api.deepseek.com'], glm: ['api.z.ai', 'open.bigmodel.cn'], cursor: ['api.cursor.com', 'cursor.com'], grok: ['api.x.ai'],
  github: ['api.github.com'], linear: ['api.linear.app'], supabase: ['api.supabase.com'], resend: ['api.resend.com'],
  datafast: ['datafa.st'], plausible: ['plausible.io'], dub: ['api.dub.co'], gmail: ['mail.google.com'],
  youtube: ['www.googleapis.com'], searchconsole: ['www.googleapis.com', 'searchconsole.googleapis.com'],
  instagram: ['graph.instagram.com', 'graph.facebook.com'], x: ['api.x.com', 'api.twitter.com'], tiktok: ['open.tiktokapis.com'],
};

const allowed = (name, host) => (HOSTS[name] || []).some(h => (h instanceof RegExp ? h.test(host) : h === host));

// Replaces {{secret:name}} (raw) and {{secret64:name}} (base64, for Basic auth) when the target host is allowed.
function substitute(str, host, get) {
  if (typeof str !== 'string') return str;
  return str.replace(/\{\{secret(64)?:([\w.-]+)\}\}/g, (_, b64, name) => {
    if (!allowed(name, host)) throw new Error(`key "${name}" is not allowed for ${host}`);
    const v = get(name) ?? '';
    return b64 ? Buffer.from(v).toString('base64') : v;
  });
}

module.exports = { substitute, allowed, HOSTS };
