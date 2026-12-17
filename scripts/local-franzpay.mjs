// Sends every FranzPay call of a Node process (and its children) to a FranzPay on this machine, so that tests do not
// create accounts on the live service. Start the local one first, then for example:
//   NODE_OPTIONS="--import $PWD/scripts/local-franzpay.mjs" npx vitest run --maxWorkers=4
// Another port: FRANZPAY_LOCAL=http://127.0.0.1:8800
const LIVE = "https://franzpay.franzai.com";
const LOCAL = process.env.FRANZPAY_LOCAL ?? "http://127.0.0.1:8799";
const realFetch = globalThis.fetch;

globalThis.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (!url.startsWith(`${LIVE}/`)) return realFetch(input, init);
  const local = LOCAL + url.slice(LIVE.length);
  return realFetch(input instanceof Request ? new Request(local, input) : local, init);
};
