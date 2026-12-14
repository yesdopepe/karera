import { check, sleep } from "k6";
import http from "k6/http";

if (__ENV.KARERA_DISPOSABLE_LOAD !== "1") {
  throw new Error("Run bash evaluation/load/reproduce.sh against a disposable checkout.");
}

const origin = "http://127.0.0.1:39176";
const thresholds = {
  checks: ["rate==1"],
  http_req_failed: ["rate==0"],
  http_reqs: ["count==45"],
  iterations: ["count==15"],
};
for (const route of ["health", "ready", "account"]) {
  thresholds[`http_reqs{route:${route}}`] = ["count==15"];
  thresholds[`http_req_duration{route:${route}}`] = ["p(95)<500"];
}

export const options = {
  scenarios: {
    local: {
      executor: "per-vu-iterations",
      vus: 3,
      iterations: 5,
      maxDuration: "15s",
      gracefulStop: "0s",
    },
  },
  maxRedirects: 0,
  thresholds,
};

function get(path, route) {
  return http.get(origin + path, { tags: { route }, timeout: "2s", redirects: 0 });
}

export default function () {
  check(get("/api/health", "health"), {
    "Karera is healthy": (r) =>
      r.status === 200 && r.json("status") === "ok" && r.json("service") === "karera-web",
  });
  check(get("/api/ready", "ready"), {
    "database is ready": (r) =>
      r.status === 200 && r.json("status") === "ready" && r.json("database") === "ready",
  });
  check(get("/account", "account"), {
    "signed out redirects to sign-in": (r) =>
      r.status === 307 && r.headers.Location === "/sign-in",
  });
  sleep(1);
}
