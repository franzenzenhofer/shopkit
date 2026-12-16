/** Bindings the recipes read from `env`. In your own Worker this is your `Env` interface. */
declare const env: {
  readonly FRANZPAY_SECRET_KEY: string;
  readonly FRANZPAY_WEBHOOK_SECRET: string;
  readonly OPENROUTER_API_KEY: string;
  readonly EMAIL: import("../../src/mail/index.ts").CloudflareEmailBinding;
};
