/** Lưu gì ở cuộc trò chuyện nào. Mỗi cuộc chỉ ghi lại những chỗ khác với mặc định. */
export const CONTENT = ["messages", "image", "video", "voice", "file"] as const;
export type Content = (typeof CONTENT)[number];
export type Rule = { on: boolean } & Record<Content, boolean>;
export type Overrides = Record<string, Partial<Rule>>;

export const EVERYTHING: Rule = { on: true, messages: true, image: true, video: true, voice: true, file: true };

export const resolveRule = (base: Rule, own: Partial<Rule> | undefined): Rule => ({ ...base, ...own });
export const savesNothing = (r: Rule) => !r.on || !CONTENT.some((c) => r[c]);

/** Sửa luật của vài cuộc. Giống hệt mặc định thì xoá luật riêng, để sau này đổi mặc định cuộc đó đổi theo. */
export function changeRules(all: Overrides, base: Rule, keys: string[], change: Partial<Rule>): Overrides {
  const out = { ...all };
  for (const key of keys) {
    const next = { ...out[key], ...change };
    const own = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== base[k as keyof Rule]));
    if (Object.keys(own).length) out[key] = own; else delete out[key];
  }
  return out;
}
