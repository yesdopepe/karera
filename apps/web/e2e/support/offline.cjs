// Loaded into every program of the test product. A test that reads a real job board
// or company site would depend on what that site says today, so only this computer answers.
const dns = require("node:dns");
const { isIP } = require("node:net");
const { syncBuiltinESMExports } = require("node:module");

const local = (host) => !host || isIP(host) || host === "localhost" || host.endsWith(".localhost");
const refusal = (host) => Object.assign(new Error("Browser tests stay offline: " + host), { code: "ENOTFOUND", syscall: "getaddrinfo", hostname: host });

const { lookup } = dns;
dns.lookup = (host, ...rest) => local(host) ? lookup(host, ...rest) : void process.nextTick(rest.at(-1), refusal(host));
const lookupLater = dns.promises.lookup;
dns.promises.lookup = async (host, options) => {
  if (!local(host)) throw refusal(host);
  return lookupLater(host, options);
};
syncBuiltinESMExports();
