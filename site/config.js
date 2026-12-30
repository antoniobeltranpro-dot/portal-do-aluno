// ============================================================
// CONFIGURAÇÃO DO PORTAL DO ALUNO — preencher antes de publicar
// ------------------------------------------------------------
// 1. SUPABASE_URL:      Supabase > Project Settings > API > Project URL
// 2. SUPABASE_ANON_KEY: Supabase > Project Settings > API > anon public
//    (a chave "anon" é pública por design; quem protege os dados é o RLS.
//     NUNCA coloque aqui a chave service_role.)
// 3. WORKER_URL:        URL do Worker publicado (sem barra no final),
//    ex.: https://portal-arquivos.antoniobeltranpro.workers.dev
// ============================================================
window.PORTAL_CONFIG = {
  SUPABASE_URL: "https://drgfuqethfzpgghmhfqc.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_ztj3Z617Rn8mImOgSUTzqg_XH6WttkQ",
  WORKER_URL: "https://portal-arquivos.antoniobeltranpro.workers.dev",
};
