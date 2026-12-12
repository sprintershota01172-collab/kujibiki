/** 環境変数（すべて任意）。未設定の機能は自動的に無効化される */
const env = import.meta.env;

export const config = {
  supabaseUrl: (env.VITE_SUPABASE_URL as string | undefined)?.trim() || '',
  supabaseAnonKey: (env.VITE_SUPABASE_ANON_KEY as string | undefined)?.trim() || '',
  aiProxyUrl: (env.VITE_AI_PROXY_URL as string | undefined)?.trim() || '',
  /** Google Places API (New) のブラウザ用キー（HTTPリファラー制限必須）。未設定なら無料の情報源だけで検索 */
  googleMapsKey: (env.VITE_GOOGLE_MAPS_API_KEY as string | undefined)?.trim() || '',
};

export const cloudEnabled = Boolean(config.supabaseUrl && config.supabaseAnonKey);

export const APP_VERSION = '1.0.0';
