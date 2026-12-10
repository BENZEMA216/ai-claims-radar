import rawAvatars from "./avatars.json";
import { withBasePath } from "./basePath";

export interface AvatarEntry {
  src: string;
  kind: "portrait" | "logo";
  source?: string;
}

const AVATAR_MAP: Record<string, AvatarEntry> = rawAvatars as Record<
  string,
  AvatarEntry
>;

export function getEntityAvatar(entityId: string): AvatarEntry | null {
  const entry = AVATAR_MAP[entityId];
  if (!entry || !entry.src) return null;
  return {
    ...entry,
    src: withBasePath(entry.src),
  };
}

/**
 * Backing plate color behind official lab marks so dark/transparent marks
 * remain high-contrast against the #0C0C0C matte charcoal canvas.
 */
const LOGO_PLATE_OVERRIDES: Record<string, string> = {
  // Wave 1 labs
  ent_openai: "#FFFFFF",
  ent_anthropic: "#141413",
  ent_google_deepmind: "#FFFFFF",
  ent_deepseek: "#FFFFFF",
  ent_qwen: "#FFFFFF",
  // Wave 2 labs
  ent_google_ai: "#FFFFFF",
  ent_meta_ai: "#FFFFFF",
  ent_nvidia: "#FFFFFF",
  ent_microsoft_ai: "#FFFFFF",
  ent_thinking_machines: "#FFFFFF",
  ent_tencent_hunyuan: "#FFFFFF",
  ent_xai: "#000000",
  ent_bytedance_seed: "#000000",
  ent_moonshot_kimi: "#0A0B0E",
  ent_zhipu: "#0D0D0F",
  ent_mistral: "#FF7000",
  ent_minimax: "#E11D6D",
  // Wave 3 labs (Tier-2)
  ent_aws_ml: "#FFFFFF",
  ent_apple_ml: "#FFFFFF",
  ent_cursor: "#F7F7F4",
  ent_huggingface: "#FFFFFF",
  ent_vercel: "#000000",
  ent_stepfun: "#000000",
  ent_xiaomi_mimo: "#000000",
  ent_baidu_ernie: "#FFFFFF",
};

export function getLogoPlateColor(entityId: string): string {
  return LOGO_PLATE_OVERRIDES[entityId] ?? "#FFFFFF";
}
