const uploadPath = /^\/assets\/uploads\/[a-f0-9-]{36}\.(?:png|jpg|gif|webp|pdf|mp4)$/;

export function managedUploadPath(url, siteOrigin) {
  return url.origin === siteOrigin && uploadPath.test(url.pathname) ? url.pathname : null;
}

export function isPDFLink(field) {
  return field?.tag === 'a' && /\.pdf(?:[?#]|$)/i.test(field.value);
}

export async function resolvePreviewUploads(doc, siteOrigin, localAsset) {
  const cache = new Map();
  for (const node of doc.querySelectorAll('[src], [href], [poster], picture>source[srcset]')) {
    for (const attr of ['src', 'href', 'poster', 'srcset']) {
      const value = node.getAttribute(attr);
      if (!value || attr === 'srcset' && /[,\s]/.test(value) || !URL.canParse(value, siteOrigin)) continue;
      const url = new URL(value, siteOrigin);
      const path = managedUploadPath(url, siteOrigin);
      if (!path) continue;
      if (!cache.has(path)) cache.set(path, localAsset(path));
      const resolved = await cache.get(path);
      node.setAttribute(attr, resolved.startsWith('blob:') ? resolved + url.hash : url.href);
    }
  }
}
