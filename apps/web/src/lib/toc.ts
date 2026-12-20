// Mục lục trang từ `headings` mà Astro `render()` trả về: giữ h2 và h3, h3 lồng dưới h2 đứng trước nó.
export interface Heading {
  depth: number;
  slug: string;
  text: string;
}
export interface TocItem {
  slug: string;
  text: string;
  children: TocItem[];
}

export function buildToc(headings: readonly Heading[]): TocItem[] {
  const out: TocItem[] = [];
  for (const h of headings) {
    if (h.depth === 2) out.push({ slug: h.slug, text: h.text, children: [] });
    else if (h.depth === 3) {
      const parent = out[out.length - 1];
      if (parent) parent.children.push({ slug: h.slug, text: h.text, children: [] });
      else out.push({ slug: h.slug, text: h.text, children: [] });
    }
  }
  return out;
}
