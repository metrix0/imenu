import { NextResponse } from "next/server";
import {
  trustCustomer,
  trustedPhone,
  customerCookie,
  structuredAddress,
  savedCheckoutProfile,
  validCheckoutOrigin,
} from "./checkoutCustomer";
const id = "30000000-0000-4000-8000-000000000001";
beforeEach(() => {
  process.env.CRON_SECRET = "isolated-checkout-test-secret";
});
test("autofill accepts only a signed phone for the same restaurant", () => {
  const response = trustCustomer(
    NextResponse.json({ ok: true }),
    id,
    "19999991234",
  );
  const cookie = response.cookies.get(customerCookie(id))!;
  const request = new Request("https://test.invalid", {
    headers: { cookie: `${cookie.name}=${cookie.value}` },
  });
  expect(trustedPhone(request, id)).toBe("5519999991234");
  expect(trustedPhone(request, "other-restaurant")).toBeNull();
  const [payload, signature] = cookie.value.split(".");
  const data = JSON.parse(Buffer.from(payload, "base64url").toString());
  data.phone = "5511111111111";
  const forged = new Request("https://test.invalid", {
    headers: {
      cookie: `${cookie.name}=${Buffer.from(JSON.stringify(data)).toString("base64url")}.${signature}`,
    },
  });
  expect(trustedPhone(forged, id)).toBeNull();
});
test("address input is limited to known checkout fields", () => {
  expect(
    structuredAddress({ rua: "Rua A", numero: "1", injected: "secret" }),
  ).not.toHaveProperty("injected");
  expect(structuredAddress({ formatted: "unstructured" })).toBeNull();
});

test("placing an order remembers only submitted data and does not verify the phone", () => {
  const response = trustCustomer(
    NextResponse.json({ ok: true }),
    id,
    "19999991234",
    { name: "Submitted name", address: null },
  );
  const cookie = response.cookies.get(customerCookie(id));
  const request = new Request("https://test.invalid", {
    headers: { cookie: `${cookie!.name}=${cookie!.value}` },
  });
  expect(trustedPhone(request, id)).toBeNull();
  expect(savedCheckoutProfile(request, id)?.snapshot?.name).toBe(
    "Submitted name",
  );
});

describe("checkout origin behind the reverse proxy", () => {
  const internal = "http://0.0.0.0:3000/api/checkout/session";
  const forwarded = (host: string, origin: string, protocol = "https", extra = {}) =>
    new Request(internal, { headers: { host, origin, "x-forwarded-proto": protocol, ...extra } });
  test.each(["www.imenuapp.com.br", "preview.imenuapp.com.br", "www.dominoslimeira.com.br", "restaurant.example"])("accepts the exact public origin for %s", host => {
    expect(validCheckoutOrigin(forwarded(host, `https://${host}`))).toBe(true);
  });
  test.each(["https://evil.example", "https://www.imenuapp.com.br.evil.example", "http://www.imenuapp.com.br", "https://www.imenuapp.com.br:444", "null", "https://preview.imenuapp.com.br", "http://0.0.0.0:3000"])("rejects different origin %s", origin => {
    expect(validCheckoutOrigin(forwarded("www.imenuapp.com.br", origin))).toBe(false);
  });
  test("ignores a spoofed forwarded host", () => {
    expect(validCheckoutOrigin(forwarded("www.imenuapp.com.br", "https://evil.example", "https", { "x-forwarded-host": "evil.example" }))).toBe(false);
  });
  test.each(["https,http", "javascript", "ftp"])("rejects invalid forwarded protocol %s", protocol => {
    expect(validCheckoutOrigin(forwarded("www.imenuapp.com.br", "https://www.imenuapp.com.br", protocol))).toBe(false);
  });
  test.each(["www.imenuapp.com.br,evil.example", "www.imenuapp.com.br@evil.example", "www.imenuapp.com.br/path", "www.imenuapp.com.br:invalid"])("rejects invalid host %s", host => {
    expect(validCheckoutOrigin(forwarded(host, "https://www.imenuapp.com.br"))).toBe(false);
  });
  test("preserves local development, direct requests and the missing-Origin contract", () => {
    expect(validCheckoutOrigin(new Request("http://localhost:3000/api/checkout/session", { headers: { origin: "http://localhost:3000" } }))).toBe(true);
    expect(validCheckoutOrigin(new Request("http://localhost:3000/api/checkout/session", { headers: { host: "localhost:3000", origin: "http://localhost:3001" } }))).toBe(false);
    expect(validCheckoutOrigin(new Request("https://www.imenuapp.com.br/api/checkout/session", { headers: { origin: "https://www.imenuapp.com.br" } }))).toBe(true);
    expect(validCheckoutOrigin(new Request(internal))).toBe(true);
  });
});
