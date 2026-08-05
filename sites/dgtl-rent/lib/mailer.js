"use strict";
/**
 * Outbound mail, provider-agnostic, no dependencies.
 *
 * Two transports, chosen by which env vars are present — nothing to pick in
 * code, so staging and production differ only by their .env:
 *
 *   RESEND_API_KEY        → Resend's HTTPS API
 *   SMTP_HOST (+ USER/PASS) → authenticated SMTP submission
 *   neither               → "none": the caller is told it is unconfigured
 *
 * Hand-rolled rather than nodemailer on purpose: this mirrors
 * apps/creator-intake/site/lib/mailer.php, which is the established pattern in
 * this repo, and keeps the site's dependency list at one package. Our sends are
 * single-recipient plain-text notifications — deliverability comes from
 * authenticated submission plus the sending domain's SPF/DKIM, not from the
 * client library.
 *
 * send() NEVER throws. A lead is already on disk by the time we are called
 * (see lib/leads.js); a mail failure must not turn into a 500 that tells the
 * visitor to try again and hands us the same lead twice.
 */
const net = require("net");
const tls = require("tls");
const https = require("https");

/** Which transport the current environment implies. */
function provider() {
  if (process.env.RESEND_API_KEY) return "resend";
  if (process.env.SMTP_HOST) return "smtp";
  return "none";
}

/** True when mail can actually leave the box. */
const configured = () => provider() !== "none";

/* -------------------------------------------------------------------------
 * RFC 5322 assembly
 * ---------------------------------------------------------------------- */

// Any non-ASCII in a header has to be encoded-word wrapped or the header is
// mangled in transit. Names and subjects here can carry accents.
function encodeWord(s) {
  return /^[\x20-\x7E]*$/.test(s)
    ? s
    : "=?UTF-8?B?" + Buffer.from(s, "utf8").toString("base64") + "?=";
}

// A bare CR or LF in a header value lets a caller inject extra headers or an
// early body. Everything reaching here is already validated, but header
// assembly is the wrong place to rely on that.
const oneLine = (s) => String(s).replace(/[\r\n]+/g, " ").trim();

function buildMessage({ from, fromName, to, replyTo, subject, text }) {
  const domain = from.slice(from.lastIndexOf("@") + 1);
  const headers = [
    "Date: " + new Date().toUTCString().replace("GMT", "+0000"),
    "From: " + encodeWord(oneLine(fromName)) + " <" + from + ">",
    "To: <" + to + ">",
    "Subject: " + encodeWord(oneLine(subject)),
    "Message-ID: <" + require("crypto").randomBytes(16).toString("hex") + "@" + domain + ">",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: 8bit",
  ];
  if (replyTo) headers.push("Reply-To: <" + oneLine(replyTo) + ">");
  return headers.join("\r\n") + "\r\n\r\n" + text;
}

/* -------------------------------------------------------------------------
 * Resend
 * ---------------------------------------------------------------------- */

function sendResend(msg) {
  const body = JSON.stringify({
    from: msg.fromName ? `${msg.fromName} <${msg.from}>` : msg.from,
    to: [msg.to],
    subject: msg.subject,
    text: msg.text,
    ...(msg.replyTo ? { reply_to: msg.replyTo } : {}),
  });
  return new Promise((resolve) => {
    const req = https.request(
      {
        method: "POST",
        hostname: "api.resend.com",
        path: "/emails",
        headers: {
          Authorization: "Bearer " + process.env.RESEND_API_KEY,
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
        timeout: 15000,
      },
      (res) => {
        let out = "";
        res.on("data", (d) => (out += d));
        res.on("end", () =>
          resolve(
            res.statusCode >= 200 && res.statusCode < 300
              ? { ok: true }
              : { ok: false, error: `resend ${res.statusCode}: ${out.slice(0, 300)}` }
          )
        );
      }
    );
    req.on("timeout", () => req.destroy(new Error("timeout after 15s")));
    req.on("error", (e) => resolve({ ok: false, error: "resend: " + e.message }));
    req.end(body);
  });
}

/* -------------------------------------------------------------------------
 * SMTP
 * ---------------------------------------------------------------------- */

/**
 * Wraps a socket in read()/write() where read() resolves on a COMPLETE SMTP
 * reply. Replies are multi-line — EHLO answers with a run of "250-KEYWORD"
 * lines terminated by one "250 KEYWORD". Treating the first chunk as the reply
 * desynchronises the whole conversation, so completeness is judged by the
 * terminator, not by packet boundaries.
 */
function conversation(sock) {
  let buf = "";
  let waiter = null;
  let failure = null;
  sock.setEncoding("utf8");

  const settle = () => {
    if (!waiter) return;
    if (failure) {
      const w = waiter;
      waiter = null;
      return w.reject(failure);
    }
    const lines = buf.split("\r\n").filter(Boolean);
    if (!lines.length || !/^\d{3} /.test(lines[lines.length - 1])) return;
    buf = "";
    const w = waiter;
    waiter = null;
    w.resolve(lines);
  };

  sock.on("data", (d) => {
    buf += d;
    settle();
  });
  const die = (e) => {
    failure = e instanceof Error ? e : new Error(String(e));
    settle();
  };
  sock.on("error", die);
  sock.on("close", () => die(new Error("connection closed by server")));

  return {
    sock,
    read: () =>
      new Promise((resolve, reject) => {
        waiter = { resolve, reject };
        settle();
      }),
    send: (line) => sock.write(line + "\r\n"),
    raw: (s) => sock.write(s),
  };
}

async function expect(conv, codes, step) {
  const lines = await conv.read();
  const code = parseInt(lines[lines.length - 1], 10);
  if (!codes.includes(code)) {
    throw new Error(`${step}: expected ${codes.join("/")}, got ${lines.join(" | ").slice(0, 300)}`);
  }
  return lines;
}

function connect(opts) {
  return new Promise((resolve, reject) => {
    const sock = opts.secure
      ? tls.connect({ host: opts.host, port: opts.port, servername: opts.host }, () => resolve(sock))
      : net.connect({ host: opts.host, port: opts.port }, () => resolve(sock));
    sock.setTimeout(20000, () => sock.destroy(new Error("SMTP timeout after 20s")));
    sock.once("error", reject);
  });
}

async function sendSmtp(msg) {
  const host = process.env.SMTP_HOST;
  const port = parseInt(process.env.SMTP_PORT || "465", 10);
  const user = process.env.SMTP_USER;
  const pass = process.env.SMTP_PASS;
  // 465 is implicit TLS (the connection is encrypted from byte one); 587 and 25
  // start in the clear and are upgraded with STARTTLS. Getting this backwards
  // hangs rather than erroring, so it is derived from the port unless overridden.
  const implicit = process.env.SMTP_SECURE
    ? process.env.SMTP_SECURE === "true"
    : port === 465;

  let conv;
  try {
    conv = conversation(await connect({ host, port, secure: implicit }));
    await expect(conv, [220], "greeting");

    const ehlo = () => conv.send("EHLO " + (process.env.SMTP_EHLO || "dgtl.rent"));
    ehlo();
    let caps = await expect(conv, [250], "EHLO");

    if (!implicit) {
      if (!caps.some((l) => /STARTTLS/i.test(l))) {
        throw new Error(`server on port ${port} does not offer STARTTLS — refusing to send credentials in the clear`);
      }
      conv.send("STARTTLS");
      await expect(conv, [220], "STARTTLS");
      const plain = conv.sock;
      plain.removeAllListeners("data");
      plain.removeAllListeners("error");
      plain.removeAllListeners("close");
      conv = conversation(
        await new Promise((resolve, reject) => {
          const s = tls.connect({ socket: plain, servername: host }, () => resolve(s));
          s.once("error", reject);
        })
      );
      ehlo(); // EHLO must be repeated after the upgrade
      caps = await expect(conv, [250], "EHLO (post-STARTTLS)");
    }

    if (user) {
      conv.send("AUTH LOGIN");
      await expect(conv, [334], "AUTH LOGIN");
      conv.send(Buffer.from(user, "utf8").toString("base64"));
      await expect(conv, [334], "AUTH username");
      conv.send(Buffer.from(pass || "", "utf8").toString("base64"));
      await expect(conv, [235], "AUTH password");
    }

    conv.send(`MAIL FROM:<${msg.from}>`);
    await expect(conv, [250], "MAIL FROM");
    conv.send(`RCPT TO:<${msg.to}>`);
    await expect(conv, [250, 251], "RCPT TO");
    conv.send("DATA");
    await expect(conv, [354], "DATA");

    // Dot-stuffing: a line consisting of "." alone ends the message, so any
    // body line starting with "." must be doubled or the mail is truncated.
    const body = buildMessage(msg).replace(/\r?\n/g, "\r\n").replace(/^\./gm, "..");
    conv.raw(body + "\r\n.\r\n");
    await expect(conv, [250], "message body");

    conv.send("QUIT");
    conv.sock.end();
    return { ok: true };
  } catch (e) {
    try {
      conv && conv.sock.destroy();
    } catch (_) {}
    return { ok: false, error: "smtp: " + e.message };
  }
}

/* -------------------------------------------------------------------------
 * Public entry
 * ---------------------------------------------------------------------- */

/**
 * @returns {Promise<{ok: boolean, skipped?: boolean, error?: string}>}
 *          never rejects.
 */
async function send({ to, subject, text, replyTo }) {
  const how = provider();
  if (how === "none") return { ok: false, skipped: true, error: "no mail transport configured" };

  const from = process.env.MAIL_FROM || process.env.RESEND_FROM;
  if (!from) return { ok: false, skipped: true, error: "MAIL_FROM is not set" };

  const msg = {
    from,
    fromName: process.env.MAIL_FROM_NAME || "DGTL.rent",
    to,
    replyTo,
    subject,
    text,
  };
  try {
    return how === "resend" ? await sendResend(msg) : await sendSmtp(msg);
  } catch (e) {
    return { ok: false, error: String((e && e.message) || e) };
  }
}

module.exports = { send, provider, configured };
