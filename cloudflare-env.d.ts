declare namespace Cloudflare {
  interface Env {
    OPENROUTER_API_KEY?: string;
    COURSEMENTOR_MODEL?: string;
    COURSEMENTOR_ALLOW_EXTERNAL?: string;
    COURSEMENTOR_LOCAL_RAG_URL?: string;
    COURSEMENTOR_ADMIN_TOKEN?: string;
    DB?: D1Database;
    BUCKET?: R2Bucket;
  }
}
