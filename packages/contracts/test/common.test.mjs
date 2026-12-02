import assert from "node:assert/strict";
import test from "node:test";
import { httpUrlSchema } from "../src/common.ts";

test("accepts HTTPS and exact loopback HTTP", () => {
  for (const url of [
    "https://example.com/path",
    "http://localhost:3000/path",
    "http://127.0.0.1:3000",
    "http://[::1]:3000",
  ]) assert.equal(httpUrlSchema.safeParse(url).success, true, url);
});

test("rejects public HTTP, unsupported protocols, and embedded credentials", () => {
  for (const url of [
    "http://example.com/path",
    "http://localhost.example.test",
    "ftp://localhost/path",
    "https://demo:placeholder@example.com",
    "not-a-url",
  ]) assert.equal(httpUrlSchema.safeParse(url).success, false, url);
});
