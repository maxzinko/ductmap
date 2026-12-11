import { describe, expect, it } from "vitest";
import { isPrivate, parseHead } from "./site-info";

describe("parseHead", () => {
  it("reads name, description, theme colour and the biggest icon first", () => {
    const html = `<html><head>
      <title>Harbor – Invoicing for small teams</title>
      <meta name="description" content="Send invoices &amp; get paid.">
      <meta name="theme-color" content="#1A73E8">
      <link rel="icon" href="/favicon-32.png" sizes="32x32">
      <link rel="apple-touch-icon" href="/apple.png">
    </head><body><meta name="description" content="not this"></body></html>`;
    expect(parseHead(html)).toEqual({
      name: "Harbor",
      tagline: "Send invoices & get paid.",
      color: "#1a73e8",
      icons: ["/apple.png", "/favicon-32.png"],
    });
  });

  it("prefers og:site_name and ignores colours it can't use", () => {
    const html = `<head><meta property="og:site_name" content="Harbor"><title>Pricing | Harbor</title><meta name="theme-color" content="white"></head>`;
    expect(parseHead(html)).toMatchObject({ name: "Harbor", color: null, tagline: null, icons: [] });
  });
});

describe("isPrivate", () => {
  it("refuses private, loopback, metadata, mapped and odd forms", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.20.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "[::1]", "::", "::ffff:127.0.0.1", "::ffff:a9fe:a9fe", "64:ff9b::a9fe:a9fe", "fd00::1", "fe80::1", "not-an-ip"]) {
      expect(isPrivate(ip), ip).toBe(true);
    }
  });
  it("lets public addresses through", () => {
    for (const ip of ["93.184.215.14", "1.1.1.1", "2606:4700:4700::1111"]) expect(isPrivate(ip), ip).toBe(false);
  });
});
