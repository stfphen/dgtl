"use strict";
/**
 * Lead capture — validate, persist, notify. In that order, deliberately.
 *
 * There is no database (by decision, 2026-08-05). The durable record is an
 * append-only JSONL file; the email is a NOTIFICATION of that record, not the
 * record itself. So the write happens first and a mail failure never loses a
 * lead — it only means nobody was told yet, and the file still has it.
 *
 * When no mail transport is configured the endpoint says so rather than
 * reporting success, matching how the booking button already refuses to claim
 * an enquiry was sent when BOOKING_EMAIL is unset.
 */
const fs = require("fs");
const path = require("path");
const mailer = require("./mailer");

const LEADS_FILE =
  process.env.LEADS_FILE || path.join(__dirname, "..", "data", "leads.jsonl");
const MAIL_TO = process.env.MAIL_TO || "stephen@dgtlgroup.io";

/* -------------------------------------------------------------------------
 * Validation
 * ---------------------------------------------------------------------- */

const LIMITS = { name: 120, email: 254, phone: 40, note: 2000 };

// Deliberately permissive. This gate exists to catch typos and junk, not to
// adjudicate RFC 5322 — an over-clever pattern rejects real addresses, and the
// real proof that an address works is that mail to it lands.
const EMAIL = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/;

// Phone is optional-friendly: digits, spaces and the usual punctuation, at
// least 7 digits so "n/a" and "-" do not pass as numbers.
const PHONE_OK = (v) => /^[0-9+()\-.\s]+$/.test(v) && (v.match(/\d/g) || []).length >= 7;

const clean = (v) => (typeof v === "string" ? v.replace(/[\r\n\t]+/g, " ").trim() : "");

/**
 * @returns {{ok: true, lead: object} | {ok: false, field: string, message: string}}
 */
function validate(input) {
  const name = clean(input.name);
  const email = clean(input.email).toLowerCase();
  const phone = clean(input.phone);
  const note = clean(input.note).slice(0, LIMITS.note);

  if (name.length < 2) return bad("name", "Please give us a name.");
  if (name.length > LIMITS.name) return bad("name", "That name is too long.");

  if (!email) return bad("email", "We need an email to reach you.");
  if (email.length > LIMITS.email || !EMAIL.test(email))
    return bad("email", "That email address does not look right.");

  if (!phone) return bad("phone", "We need a phone number.");
  if (phone.length > LIMITS.phone || !PHONE_OK(phone))
    return bad("phone", "That phone number does not look right.");

  return {
    ok: true,
    lead: {
      at: new Date().toISOString(),
      kind: input.kind === "booking" ? "booking" : "list",
      name,
      email,
      phone,
      note,
      detail: clean(input.detail).slice(0, 500),
      source: clean(input.source).slice(0, 200),
    },
  };
}

const bad = (field, message) => ({ ok: false, field, message });

/* -------------------------------------------------------------------------
 * Persistence
 * ---------------------------------------------------------------------- */

function persist(lead) {
  fs.mkdirSync(path.dirname(LEADS_FILE), { recursive: true });
  fs.appendFileSync(LEADS_FILE, JSON.stringify(lead) + "\n", "utf8");
}

/* -------------------------------------------------------------------------
 * Notification
 * ---------------------------------------------------------------------- */

function compose(lead) {
  const isBooking = lead.kind === "booking";
  const lines = [
    isBooking ? "Booking request from dgtl.rent" : "New contact-list signup from dgtl.rent",
    "",
    "Name:   " + lead.name,
    "Email:  " + lead.email,
    "Phone:  " + lead.phone,
  ];
  if (lead.detail) lines.push("Dates:  " + lead.detail);
  if (lead.note) lines.push("", "Note:", lead.note);
  lines.push("", "—", "Received " + lead.at, lead.source ? "From " + lead.source : "");
  return {
    subject: (isBooking ? "Booking request — " : "dgtl.rent — new signup: ") + lead.name,
    text: lines.filter((l) => l !== "").join("\n") + "\n",
  };
}

/**
 * The whole pipeline. Never throws for an expected condition — the caller maps
 * `status` onto an HTTP response.
 *
 * status: "sent"          persisted and emailed
 *         "recorded"      persisted; mail unconfigured or failed
 *         "invalid"       nothing persisted
 */
async function submit(input) {
  const v = validate(input);
  if (!v.ok) return { status: "invalid", field: v.field, message: v.message };

  try {
    persist(v.lead);
  } catch (e) {
    // The durable write is the one thing that must work. If the volume is
    // unwritable, say so loudly rather than emailing and pretending all is well.
    console.error("[leads] could not write", LEADS_FILE, "-", e.message);
    return { status: "error", message: "We could not record that. Please email " + MAIL_TO + "." };
  }

  const { subject, text } = compose(v.lead);
  const sent = await mailer.send({ to: MAIL_TO, subject, text, replyTo: v.lead.email });

  if (!sent.ok) {
    console.warn("[leads] recorded but not emailed:", sent.error);
    return { status: "recorded", lead: v.lead };
  }
  return { status: "sent", lead: v.lead };
}

module.exports = { submit, validate, compose, LEADS_FILE, MAIL_TO };
